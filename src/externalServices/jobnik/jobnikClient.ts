import { basename, extname, posix } from 'node:path';
import { inject, singleton } from 'tsyringe';
import { StatusCodes } from 'http-status-codes';
import type { Logger } from '@map-colonies/js-logger';
import type { Registry } from 'prom-client';
import { JobnikSDK, type Job, type JobId, type StageId } from '@map-colonies/jobnik-sdk';
import {
  AppError,
  JOB_TYPES,
  STAGE_TYPES,
  STORAGE_PROVIDERS,
  type IngestionJobData,
  type JobData3D,
  type JobRecordMetadata,
  type JobType3D,
  type Jobs3D,
  type LogContext,
  type ProductShapefileRow,
  type Stages3D,
} from '@map-colonies/3d-shared';
import { SERVICES } from '@common/constants';
import type { ConfigType } from '@common/config';
import { ARCHIVE_EXTENSION, TILESET_FILENAME } from '../../extractor/constants';
import type { JobResponse, JobStatusResponse } from '../../record/models/recordManager';
import type { RelativePaths } from '../../validator/interfaces';
import type { StagePlan } from './interfaces';
import { JobNotAbortedError } from './errors';
import {
  ERROR_JOBNIK_CREATE_JOB,
  ERROR_JOBNIK_JOB_ABORTED,
  ERROR_JOBNIK_JOB_NOT_ABORTED,
  ERROR_JOBNIK_IN_FLIGHT_QUERY,
  ERROR_JOBNIK_JOB_NOT_FOUND,
  ERROR_JOBNIK_JOB_STATUS,
  IN_FLIGHT_JOB_STATUSES,
  JOBS_PAGE_SIZE,
  DEFAULT_TASK_MAX_ATTEMPTS,
  TASK_MAX_ATTEMPTS,
} from './constants';

@singleton()
export class JobnikClient {
  private readonly logContext: LogContext;
  private readonly sdk: JobnikSDK<Jobs3D, Stages3D>;

  public constructor(
    @inject(SERVICES.CONFIG) config: ConfigType,
    @inject(SERVICES.LOGGER) private readonly logger: Logger,
    @inject(SERVICES.METRICS) metricsRegistry: Registry
  ) {
    this.sdk = new JobnikSDK<Jobs3D, Stages3D>({ baseUrl: config.get('jobnik.url'), metricsRegistry });
    this.logContext = {
      fileName: __filename,
      class: JobnikClient.name,
    };
  }

  public async hasInFlightIngestionJob(product: ProductShapefileRow): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.hasInFlightIngestionJob.name };
    const apiClient = this.sdk.getApiClient();

    for (let page = 1; ; page++) {
      const { data, error } = await apiClient.GET('/v1/jobs', {
        // eslint-disable-next-line @typescript-eslint/naming-convention
        params: { query: { job_name: JOB_TYPES.ingestion, page, page_size: JOBS_PAGE_SIZE } },
      });
      if (error !== undefined) {
        this.logger.error({
          msg: ERROR_JOBNIK_IN_FLIGHT_QUERY,
          logContext,
          productId: product.productId,
          productName: product.productName,
          err: error,
        });
        throw new AppError('jobnik', StatusCodes.INTERNAL_SERVER_ERROR, ERROR_JOBNIK_IN_FLIGHT_QUERY, false);
      }

      const match = data.items.find((job) => {
        const jobData = job.data as JobData3D;
        return (
          IN_FLIGHT_JOB_STATUSES.includes(job.status) && (jobData.productId === product.productId || jobData.productName === product.productName)
        );
      });
      if (match !== undefined) {
        this.logger.info({
          msg: 'in-flight ingestion job found',
          logContext,
          productId: product.productId,
          productName: product.productName,
          jobId: match.id,
        });
        return true;
      }
      if (data.items.length < JOBS_PAGE_SIZE) {
        return false;
      }
    }
  }

  public async createIngestionJob(recordId: string, relativePaths: RelativePaths, metadata: JobRecordMetadata): Promise<JobResponse> {
    const logContext = { ...this.logContext, function: this.createIngestionJob.name };
    const jobIdentity: JobData3D = { recordId, productId: metadata.productId, productName: metadata.productName };
    const jobData: IngestionJobData = { ...jobIdentity, metadata };
    this.logger.info({ msg: 'creating ingestion job in Jobnik', logContext, ...jobIdentity, modelPath: relativePaths.modelPath });
    return this.createJob(JOB_TYPES.ingestion, jobData, this.planIngestionStages(recordId, relativePaths));
  }

  public async createDeleteJob(jobData: JobData3D): Promise<JobResponse> {
    const logContext = { ...this.logContext, function: this.createDeleteJob.name };
    this.logger.info({ msg: 'creating delete job in Jobnik', logContext, ...jobData });
    return this.createJob(JOB_TYPES.delete, jobData, this.planDeleteStages(jobData.recordId));
  }

  public async getJobStatus(jobId: string): Promise<JobStatusResponse> {
    const logContext = { ...this.logContext, function: this.getJobStatus.name };
    const { data, error, response } = await this.sdk.getApiClient().GET('/v1/jobs/{jobId}', { params: { path: { jobId: jobId as JobId } } });
    if (error !== undefined) {
      if (response.status === StatusCodes.NOT_FOUND.valueOf()) {
        this.logger.error({ msg: ERROR_JOBNIK_JOB_NOT_FOUND, logContext, jobId });
        throw new AppError('notFound', StatusCodes.NOT_FOUND, ERROR_JOBNIK_JOB_NOT_FOUND, true);
      }
      this.logger.error({ msg: ERROR_JOBNIK_JOB_STATUS, logContext, jobId, err: error });
      throw new AppError('jobnik', StatusCodes.INTERNAL_SERVER_ERROR, ERROR_JOBNIK_JOB_STATUS, false);
    }
    return { jobId: data.id, type: data.name, status: data.status, percentage: data.percentage };
  }

  private async createJob(type: JobType3D, jobData: JobData3D | IngestionJobData, plan: StagePlan[]): Promise<JobResponse> {
    const logContext = { ...this.logContext, function: this.createJob.name };
    const { recordId, productId, productName } = jobData;
    const jobIdentity: JobData3D = { recordId, productId, productName };
    const producer = this.sdk.getProducer();

    let job: Job;
    try {
      job = await producer.createJob({ name: type, data: jobData, userMetadata: {} });
    } catch (err) {
      this.logger.error({ msg: ERROR_JOBNIK_CREATE_JOB, logContext, type, ...jobIdentity, err });
      throw new AppError('jobnik', StatusCodes.INTERNAL_SERVER_ERROR, ERROR_JOBNIK_CREATE_JOB, false);
    }

    try {
      const stages = await this.createStages(job.id, plan);
      await this.createTasksFromLastStage(stages);
    } catch (err) {
      this.logger.error({ msg: ERROR_JOBNIK_CREATE_JOB, logContext, type, jobId: job.id, ...jobIdentity, err });
      if (!(await this.abortJob(job.id))) {
        throw new JobNotAbortedError(`${ERROR_JOBNIK_CREATE_JOB}, job ${job.id} ${ERROR_JOBNIK_JOB_NOT_ABORTED}`);
      }
      throw new AppError('jobnik', StatusCodes.INTERNAL_SERVER_ERROR, `${ERROR_JOBNIK_CREATE_JOB}, job ${job.id} ${ERROR_JOBNIK_JOB_ABORTED}`, false);
    }

    this.logger.info({ msg: 'job created', logContext, type, jobId: job.id, ...jobIdentity, stages: plan.map((stage) => stage.type) });
    return { jobId: job.id, status: job.status };
  }

  private async createStages(jobId: JobId, plan: StagePlan[]): Promise<{ stageId: StageId; stage: StagePlan }[]> {
    const producer = this.sdk.getProducer();
    const stages = [];
    for (const stage of plan) {
      const { id: stageId } = await producer.createStage(jobId, { type: stage.type, data: stage.data, userMetadata: {} });
      stages.push({ stageId, stage });
    }
    return stages;
  }

  private async createTasksFromLastStage(stages: { stageId: StageId; stage: StagePlan }[]): Promise<void> {
    const producer = this.sdk.getProducer();
    for (const { stageId, stage } of [...stages].reverse()) {
      if (stage.task === undefined) {
        continue;
      }
      const maxAttempts = TASK_MAX_ATTEMPTS[stage.type] ?? DEFAULT_TASK_MAX_ATTEMPTS;
      await producer.createTasks(stageId, stage.type, [{ data: stage.task, userMetadata: {}, maxAttempts }]);
    }
  }

  private planIngestionStages(recordId: string, relativePaths: RelativePaths): StagePlan[] {
    const { modelPath, metadataShapefilePath } = relativePaths;
    const is3tz = extname(modelPath).toLowerCase() === ARCHIVE_EXTENSION;
    const tempDir = recordId;
    const upload = { source: is3tz ? tempDir : posix.dirname(modelPath), dest: recordId };
    const tilesetPath = posix.join(recordId, is3tz ? TILESET_FILENAME : basename(modelPath));

    const plan: StagePlan[] = [{ type: STAGE_TYPES.validation, data: { metadataShapefilePath }, task: {} }];
    if (is3tz) {
      plan.push({ type: STAGE_TYPES.extract3tz, data: { source: modelPath, dest: tempDir }, task: {} });
    }
    plan.push({ type: STAGE_TYPES.createUploadTasks, data: upload, task: {} }, { type: STAGE_TYPES.uploadFiles, data: upload });
    if (is3tz) {
      plan.push({ type: STAGE_TYPES.deleteExtracted3tz, data: { storageProvider: STORAGE_PROVIDERS.FS, dir: tempDir }, task: {} });
    }
    plan.push(
      { type: STAGE_TYPES.insertParts, data: { metadataShapefilePath }, task: {} },
      { type: STAGE_TYPES.finalize, data: { tilesetPath }, task: {} }
    );
    return plan;
  }

  private planDeleteStages(recordId: string): StagePlan[] {
    return [
      { type: STAGE_TYPES.deleteFiles, data: { storageProvider: STORAGE_PROVIDERS.S3, dir: recordId }, task: {} },
      { type: STAGE_TYPES.deleteParts, data: {}, task: {} },
      { type: STAGE_TYPES.finalize, data: {}, task: {} },
    ];
  }

  private async abortJob(jobId: JobId): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.abortJob.name };
    try {
      const { error } = await this.sdk.getApiClient().PUT('/v1/jobs/{jobId}/status', {
        params: { path: { jobId } },
        body: { status: 'ABORTED' },
      });
      if (error === undefined) {
        return true;
      }
      this.logger.error({ msg: 'failed aborting the partially created job', logContext, jobId, err: error });
    } catch (err) {
      this.logger.error({ msg: 'failed aborting the partially created job', logContext, jobId, err });
    }
    return false;
  }
}

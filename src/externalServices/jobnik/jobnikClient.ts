import { basename, extname, posix } from 'node:path';
import { inject, singleton } from 'tsyringe';
import { StatusCodes } from 'http-status-codes';
import type { Logger } from '@map-colonies/js-logger';
import type { Registry } from 'prom-client';
import { JobnikSDK, type Job, type JobId } from '@map-colonies/jobnik-sdk';
import {
  AppError,
  JOB_TYPES,
  STAGE_TYPES,
  STORAGE_PROVIDERS,
  type JobData3D,
  type Jobs3D,
  type LogContext,
  type Stages3D,
} from '@map-colonies/3d-shared';
import { SERVICES } from '@common/constants';
import type { ConfigType } from '@common/config';
import { ARCHIVE_EXTENSION, TILESET_FILENAME } from '../../extractor/constants';
import type { JobResponse } from '../../record/models/recordManager';
import type { IngestionJobInput, ProductKey, StagePlan } from './interfaces';
import {
  ERROR_JOBNIK_CREATE_JOB,
  ERROR_JOBNIK_JOB_ABORTED,
  ERROR_JOBNIK_JOB_NOT_ABORTED,
  ERROR_JOBNIK_IN_FLIGHT_QUERY,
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

  public async hasInFlightIngestionJob(product: ProductKey): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.hasInFlightIngestionJob.name };
    const apiClient = this.sdk.getApiClient();

    for (let page = 1; ; page++) {
      const { data, error } = await apiClient.GET('/v1/jobs', {
        // eslint-disable-next-line @typescript-eslint/naming-convention
        params: { query: { job_name: JOB_TYPES.ingestion, page, page_size: JOBS_PAGE_SIZE } },
      });
      if (error !== undefined) {
        this.logger.error({ msg: ERROR_JOBNIK_IN_FLIGHT_QUERY, logContext, product, err: error });
        throw new AppError('jobnik', StatusCodes.INTERNAL_SERVER_ERROR, ERROR_JOBNIK_IN_FLIGHT_QUERY, false);
      }

      const match = data.items.find((job) => {
        const jobData = job.data as Partial<JobData3D>;
        return (
          IN_FLIGHT_JOB_STATUSES.includes(job.status) && (jobData.productId === product.productId || jobData.productName === product.productName)
        );
      });
      if (match !== undefined) {
        this.logger.info({ msg: 'in-flight ingestion job found', logContext, product, jobId: match.id });
        return true;
      }
      if (data.items.length < JOBS_PAGE_SIZE) {
        return false;
      }
    }
  }

  public async createIngestionJob(input: IngestionJobInput): Promise<JobResponse> {
    const logContext = { ...this.logContext, function: this.createIngestionJob.name };
    const plan = this.planIngestionStages(input);
    const producer = this.sdk.getProducer();
    const jobData: JobData3D = { recordId: input.recordId, productId: input.metadata.productId, productName: input.metadata.productName };

    let job: Job;
    try {
      job = await producer.createJob({ name: JOB_TYPES.ingestion, data: jobData, userMetadata: {} });
    } catch (err) {
      this.logger.error({ msg: ERROR_JOBNIK_CREATE_JOB, logContext, recordId: input.recordId, err });
      throw new AppError('jobnik', StatusCodes.INTERNAL_SERVER_ERROR, ERROR_JOBNIK_CREATE_JOB, false);
    }

    try {
      const created = [];
      for (const stage of plan) {
        created.push({ stage, id: (await producer.createStage(job.id, { type: stage.type, data: {}, userMetadata: {} })).id });
      }

      for (const { stage, id } of created.reverse()) {
        if (stage.task !== undefined) {
          await producer.createTasks(id, stage.type, [
            { data: stage.task, userMetadata: {}, maxAttempts: TASK_MAX_ATTEMPTS[stage.type] ?? DEFAULT_TASK_MAX_ATTEMPTS },
          ]);
        }
      }
    } catch (err) {
      this.logger.error({ msg: ERROR_JOBNIK_CREATE_JOB, logContext, jobId: job.id, recordId: input.recordId, err });
      const aborted = await this.abortJob(job.id);
      const outcome = aborted ? ERROR_JOBNIK_JOB_ABORTED : ERROR_JOBNIK_JOB_NOT_ABORTED;
      throw new AppError('jobnik', StatusCodes.INTERNAL_SERVER_ERROR, `${ERROR_JOBNIK_CREATE_JOB}, job ${job.id} ${outcome}`, false);
    }

    this.logger.info({ msg: 'ingestion job created', logContext, jobId: job.id, recordId: input.recordId, stages: plan.map((stage) => stage.type) });
    return { jobId: job.id, status: job.status };
  }

  private planIngestionStages(input: IngestionJobInput): StagePlan[] {
    const { recordId, metadataShapefilePath, modelPath, metadata } = input;
    const is3tz = extname(modelPath).toLowerCase() === ARCHIVE_EXTENSION;
    const tempDir = recordId;
    const sourceDir = is3tz ? tempDir : posix.dirname(modelPath);
    const tilesetFilename = is3tz ? TILESET_FILENAME : basename(modelPath);

    const plan: StagePlan[] = [{ type: STAGE_TYPES.validation, task: { recordId, metadataShapefilePath } }];
    if (is3tz) {
      plan.push({ type: STAGE_TYPES.extract3tz, task: { archivePath: modelPath, tempDir } });
    }
    plan.push({ type: STAGE_TYPES.createUploadTasks, task: { sourceDir, s3KeyPrefix: recordId } }, { type: STAGE_TYPES.uploadFiles });
    if (is3tz) {
      plan.push({ type: STAGE_TYPES.deleteExtracted3tz, task: { storageProvider: STORAGE_PROVIDERS.FS, paths: [tempDir] } });
    }
    plan.push(
      { type: STAGE_TYPES.insertParts, task: { recordId, metadataShapefilePath } },
      { type: STAGE_TYPES.finalize, task: { recordId, tilesetFilename, metadata } }
    );
    return plan;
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

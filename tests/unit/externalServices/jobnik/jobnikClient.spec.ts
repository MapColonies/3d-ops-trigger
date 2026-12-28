/* eslint-disable @typescript-eslint/naming-convention */
import { jsLogger } from '@map-colonies/js-logger';
import { Registry } from 'prom-client';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { StatusCodes } from 'http-status-codes';
import {
  AppError,
  STAGE_TYPES,
  deleteFilesStageSchema,
  emptyDataSchema,
  finalizeIngestionStageSchema,
  ingestionJobDataSchema,
  jobDataSchema,
  metadataShapefileStageSchema,
  sourceDestSchema,
  type JobRecordMetadata,
} from '@map-colonies/3d-shared';
import type { z } from 'zod';
import type { ConfigType } from '@src/common/config';
import { JobnikClient } from '@src/externalServices/jobnik/jobnikClient';
import type { RelativePaths } from '@src/validator/interfaces';
import { buildProductRow } from '@tests/helpers/metadata';
import {
  ERROR_JOBNIK_CREATE_JOB,
  ERROR_JOBNIK_IN_FLIGHT_QUERY,
  ERROR_JOBNIK_JOB_ABORTED,
  ERROR_JOBNIK_JOB_NOT_ABORTED,
  ERROR_JOBNIK_JOB_NOT_FOUND,
  ERROR_JOBNIK_JOB_STATUS,
  DEFAULT_TASK_MAX_ATTEMPTS,
} from '@src/externalServices/jobnik/constants';

const sdkMock = vi.hoisted(() => ({
  createJob: vi.fn(),
  createStage: vi.fn(),
  createTasks: vi.fn(),
  GET: vi.fn(),
  PUT: vi.fn(),
}));

vi.mock('@map-colonies/jobnik-sdk', () => ({
  JobnikSDK: vi.fn().mockImplementation(function () {
    return {
      getProducer: (): unknown => ({ createJob: sdkMock.createJob, createStage: sdkMock.createStage, createTasks: sdkMock.createTasks }),
      getApiClient: (): unknown => ({ GET: sdkMock.GET, PUT: sdkMock.PUT }),
    };
  }),
}));

const STAGE_SCHEMAS: Partial<Record<string, z.AnyZodObject>> = {
  [STAGE_TYPES.validation]: metadataShapefileStageSchema,
  [STAGE_TYPES.extract3tz]: sourceDestSchema,
  [STAGE_TYPES.createUploadTasks]: sourceDestSchema,
  [STAGE_TYPES.uploadFiles]: sourceDestSchema,
  [STAGE_TYPES.deleteExtracted3tz]: deleteFilesStageSchema,
  [STAGE_TYPES.insertParts]: metadataShapefileStageSchema,
  [STAGE_TYPES.finalize]: finalizeIngestionStageSchema,
};

const recordId = '0b2f7f8e-4c8e-4f7c-9a52-6a1f3c2d9e10';

const metadataShapefilePath = 'paris/shape/ShapeMetadata.shp';

const metadata: JobRecordMetadata = {
  productId: 'P_1',
  productName: 'paris',
  productType: '3DPhotoRealistic',
  classification: '4',
  srsId: '4326',
  srsName: 'WGS84GEO',
  producerName: 'ACME',
  productionSystem: 'sys',
  productionSystemVersion: '1',
  tilesVersion: '1.0',
  productionTimeUTC: '2025-07-10T00:00:00.000Z',
  imagingTimeBeginUTC: '2025-07-06T00:00:00.000Z',
  imagingTimeEndUTC: '2025-07-08T00:00:00.000Z',
  minResolutionMeter: 0.5,
  maxResolutionMeter: 1,
  maxAbsoluteAccuracyCEP90: 2.5,
  maxAbsoluteAccuracyLEP90: 3,
  sensors: ['UAV'],
  footprint: {
    type: 'Polygon',
    coordinates: [
      [
        [2.33, 48.85],
        [2.35, 48.85],
        [2.35, 48.87],
        [2.33, 48.85],
      ],
    ],
  },
  region: ['France'],
};

const pathsOf = (modelPath: string): RelativePaths => ({ modelPath, metadataShapefilePath });

const config = { get: vi.fn().mockReturnValue('http://jobnik') } as unknown as ConfigType;

const createdStageTypes = (): string[] => sdkMock.createStage.mock.calls.map((call) => (call[1] as { type: string }).type);
const taskCalls = (): { stageId: string; type: string; data: unknown }[] =>
  sdkMock.createTasks.mock.calls.map((call) => ({
    stageId: call[0] as string,
    type: call[1] as string,
    data: (call[2] as { data: unknown }[])[0]?.data,
  }));
const taskOf = (type: string): unknown => taskCalls().find((call) => call.type === type)?.data;
const stageCalls = (): { type: string; data: unknown }[] => sdkMock.createStage.mock.calls.map((call) => call[1] as { type: string; data: unknown });
const stageOf = (type: string): unknown => stageCalls().find((call) => call.type === type)?.data;
const taskMaxAttempts = (): Record<string, unknown> =>
  Object.fromEntries(sdkMock.createTasks.mock.calls.map((call) => [call[1] as string, (call[2] as { maxAttempts?: number }[])[0]?.maxAttempts]));

describe('JobnikClient', function () {
  const create = async (): Promise<JobnikClient> => new JobnikClient(config, await jsLogger({ enabled: false }), new Registry());

  beforeEach(function () {
    vi.clearAllMocks();
    sdkMock.createJob.mockResolvedValue({ id: 'job-1', status: 'PENDING' });
    sdkMock.createStage.mockImplementation(async (_jobId: string, stage: { type: string }) => Promise.resolve({ id: `stage-${stage.type}` }));
    sdkMock.createTasks.mockResolvedValue([]);
    sdkMock.PUT.mockResolvedValue({ error: undefined });
  });

  describe('createIngestionJob', function () {
    it('should create the five stages of a tileset folder in order', async function () {
      const client = await create();

      const result = await client.createIngestionJob(recordId, pathsOf('paris/data/tileset.json'), metadata);

      expect(result).toEqual({ jobId: 'job-1', status: 'PENDING' });
      expect(createdStageTypes()).toEqual([
        STAGE_TYPES.validation,
        STAGE_TYPES.createUploadTasks,
        STAGE_TYPES.uploadFiles,
        STAGE_TYPES.insertParts,
        STAGE_TYPES.finalize,
      ]);
    });

    it('should create the validation task with one attempt and every other task with the default attempts', async function () {
      const client = await create();

      await client.createIngestionJob(recordId, pathsOf('paris/data/model.3tz'), metadata);

      expect(taskMaxAttempts()).toEqual({
        [STAGE_TYPES.validation]: 1,
        [STAGE_TYPES.extract3tz]: DEFAULT_TASK_MAX_ATTEMPTS,
        [STAGE_TYPES.createUploadTasks]: DEFAULT_TASK_MAX_ATTEMPTS,
        [STAGE_TYPES.deleteExtracted3tz]: DEFAULT_TASK_MAX_ATTEMPTS,
        [STAGE_TYPES.insertParts]: DEFAULT_TASK_MAX_ATTEMPTS,
        [STAGE_TYPES.finalize]: DEFAULT_TASK_MAX_ATTEMPTS,
      });
    });

    it('should create the job with the product identity and the record metadata', async function () {
      const client = await create();

      await client.createIngestionJob(recordId, pathsOf('paris/data/tileset.json'), metadata);

      const job = sdkMock.createJob.mock.calls[0]?.[0] as { name: string; data: unknown };

      expect(job.name).toBe('3D-Ingestion');
      expect(ingestionJobDataSchema.parse(job.data)).toEqual({ recordId, productId: 'P_1', productName: 'paris', metadata });
    });

    it('should create every stage before any task, and the tasks from the last stage to the first', async function () {
      const client = await create();

      await client.createIngestionJob(recordId, pathsOf('paris/data/model.3tz'), metadata);

      const lastStageCall = Math.max(...sdkMock.createStage.mock.invocationCallOrder);
      const firstTaskCall = Math.min(...sdkMock.createTasks.mock.invocationCallOrder);

      expect(lastStageCall).toBeLessThan(firstTaskCall);
      expect(taskCalls().map((call) => call.type)).toEqual([
        STAGE_TYPES.finalize,
        STAGE_TYPES.insertParts,
        STAGE_TYPES.deleteExtracted3tz,
        STAGE_TYPES.createUploadTasks,
        STAGE_TYPES.extract3tz,
        STAGE_TYPES.validation,
      ]);
      expect(taskCalls().every((call) => call.stageId === `stage-${call.type}`)).toBe(true);
    });

    it('should create the seven stages of a 3tz in order', async function () {
      const client = await create();

      await client.createIngestionJob(recordId, pathsOf('paris/data/model.3tz'), metadata);

      expect(createdStageTypes()).toEqual([
        STAGE_TYPES.validation,
        STAGE_TYPES.extract3tz,
        STAGE_TYPES.createUploadTasks,
        STAGE_TYPES.uploadFiles,
        STAGE_TYPES.deleteExtracted3tz,
        STAGE_TYPES.insertParts,
        STAGE_TYPES.finalize,
      ]);
    });

    it.each(['paris/data/tileset.json', 'paris/data/model.3tz'])(
      'should create stage data that matches the shared stage schema of every stage, with no extra fields, for %s',
      async function (modelPath) {
        const client = await create();

        await client.createIngestionJob(recordId, pathsOf(modelPath), metadata);

        const results = stageCalls().map(({ type, data }) => ({ type, valid: STAGE_SCHEMAS[type]?.strict().safeParse(data).success }));

        expect(results.filter((result) => result.valid !== true)).toEqual([]);
      }
    );

    it('should create every task with empty data, since the input is in the stage and the record id in the job', async function () {
      const client = await create();

      await client.createIngestionJob(recordId, pathsOf('paris/data/model.3tz'), metadata);

      expect(taskCalls().filter(({ data }) => !emptyDataSchema.safeParse(data).success)).toEqual([]);
    });

    it('should upload the folder of a tileset and keep its file name', async function () {
      const client = await create();

      await client.createIngestionJob(recordId, pathsOf('paris/data/nested/root.json'), metadata);

      expect(stageOf(STAGE_TYPES.createUploadTasks)).toEqual({ source: 'paris/data/nested', dest: recordId });
      expect(stageOf(STAGE_TYPES.uploadFiles)).toEqual({ source: 'paris/data/nested', dest: recordId });
      expect(stageOf(STAGE_TYPES.finalize)).toEqual({ tilesetPath: `${recordId}/root.json` });
    });

    it('should give validation and insert-parts the ShapeMetadata path', async function () {
      const client = await create();
      await client.createIngestionJob(recordId, pathsOf('paris/data/tileset.json'), metadata);

      expect(stageOf(STAGE_TYPES.validation)).toEqual({ metadataShapefilePath });
      expect(stageOf(STAGE_TYPES.insertParts)).toEqual({ metadataShapefilePath });
    });

    it('should extract a 3tz into a temp folder named by the record id, upload it and delete it', async function () {
      const client = await create();

      await client.createIngestionJob(recordId, pathsOf('paris/data/model.3tz'), metadata);

      expect(stageOf(STAGE_TYPES.extract3tz)).toEqual({ source: 'paris/data/model.3tz', dest: recordId });
      expect(stageOf(STAGE_TYPES.createUploadTasks)).toEqual({ source: recordId, dest: recordId });
      expect(stageOf(STAGE_TYPES.deleteExtracted3tz)).toEqual({ storageProvider: 'FS', dir: recordId });
      expect(stageOf(STAGE_TYPES.finalize)).toEqual({ tilesetPath: `${recordId}/tileset.json` });
    });

    it.each(['paris/data/model.3tz', 'paris/data/nested/model.3tz', 'paris/data/MODEL.3TZ'])(
      'should give finalize the tileset.json path, not the archive path, for %s',
      async function (modelPath) {
        const client = await create();

        await client.createIngestionJob(recordId, pathsOf(modelPath), metadata);

        expect(stageOf(STAGE_TYPES.finalize)).toEqual({ tilesetPath: `${recordId}/tileset.json` });
      }
    );

    it('should not create a task for the upload-files stage', async function () {
      const client = await create();

      await client.createIngestionJob(recordId, pathsOf('paris/data/tileset.json'), metadata);

      expect(taskOf(STAGE_TYPES.uploadFiles)).toBeUndefined();
    });

    it('should abort the job and throw 500 when creating a task fails', async function () {
      sdkMock.createTasks.mockRejectedValueOnce(new Error('jobnik down'));
      const client = await create();

      const error = await client.createIngestionJob(recordId, pathsOf('paris/data/tileset.json'), metadata).catch((err: unknown) => err);

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({
        status: StatusCodes.INTERNAL_SERVER_ERROR,
        message: `${ERROR_JOBNIK_CREATE_JOB}, job job-1 ${ERROR_JOBNIK_JOB_ABORTED}`,
      });
      expect(sdkMock.PUT).toHaveBeenCalledWith('/v1/jobs/{jobId}/status', { params: { path: { jobId: 'job-1' } }, body: { status: 'ABORTED' } });
    });

    it('should still throw the creation error when the abort fails too', async function () {
      sdkMock.createStage.mockRejectedValueOnce(new Error('jobnik down'));
      sdkMock.PUT.mockRejectedValueOnce(new Error('abort failed'));
      const client = await create();

      await expect(client.createIngestionJob(recordId, pathsOf('paris/data/tileset.json'), metadata)).rejects.toThrow(
        `${ERROR_JOBNIK_CREATE_JOB}, job job-1 ${ERROR_JOBNIK_JOB_NOT_ABORTED}`
      );
    });

    it('should name the job that must be aborted by hand when Jobnik refuses the abort', async function () {
      sdkMock.createStage.mockRejectedValueOnce(new Error('jobnik down'));
      sdkMock.PUT.mockResolvedValueOnce({ error: { message: 'invalid status transition' } });
      const client = await create();

      await expect(client.createIngestionJob(recordId, pathsOf('paris/data/tileset.json'), metadata)).rejects.toThrow(
        `${ERROR_JOBNIK_CREATE_JOB}, job job-1 ${ERROR_JOBNIK_JOB_NOT_ABORTED}`
      );
    });

    it('should not abort when the job itself could not be created', async function () {
      sdkMock.createJob.mockRejectedValueOnce(new Error('jobnik down'));
      const client = await create();

      await expect(client.createIngestionJob(recordId, pathsOf('paris/data/tileset.json'), metadata)).rejects.toThrow(ERROR_JOBNIK_CREATE_JOB);
      expect(sdkMock.createStage).not.toHaveBeenCalled();
      expect(sdkMock.PUT).not.toHaveBeenCalled();
    });
  });

  describe('hasInFlightIngestionJob', function () {
    const product = buildProductRow();
    const job = (status: string, data: Record<string, unknown>): Record<string, unknown> => ({ id: `job-${status}`, status, data });

    it.each(['CREATED', 'PENDING', 'IN_PROGRESS', 'PAUSED'])('should find a %s job of the same product id', async function (status) {
      sdkMock.GET.mockResolvedValue({ data: { items: [job(status, { productId: product.productId, productName: 'other' })] } });
      const client = await create();

      await expect(client.hasInFlightIngestionJob(product)).resolves.toBe(true);
    });

    it('should find a running job of the same product name', async function () {
      sdkMock.GET.mockResolvedValue({ data: { items: [job('IN_PROGRESS', { productId: 'other', productName: product.productName })] } });
      const client = await create();

      await expect(client.hasInFlightIngestionJob(product)).resolves.toBe(true);
    });

    it.each(['COMPLETED', 'FAILED', 'ABORTED'])('should ignore a %s job of the same product', async function (status) {
      sdkMock.GET.mockResolvedValue({ data: { items: [job(status, product)] } });
      const client = await create();

      await expect(client.hasInFlightIngestionJob(product)).resolves.toBe(false);
    });

    it('should look through the next pages', async function () {
      const fullPage = Array.from({ length: 100 }, (_, index) => job('IN_PROGRESS', { productId: `p-${index + 2}`, productName: `n-${index}` }));
      sdkMock.GET.mockResolvedValueOnce({ data: { items: fullPage } }).mockResolvedValueOnce({ data: { items: [job('PENDING', product)] } });
      const client = await create();

      await expect(client.hasInFlightIngestionJob(product)).resolves.toBe(true);
      expect(sdkMock.GET).toHaveBeenCalledTimes(2);
      expect(sdkMock.GET).toHaveBeenLastCalledWith('/v1/jobs', { params: { query: { job_name: '3D-Ingestion', page: 2, page_size: 100 } } });
    });

    it('should throw 500 when Jobnik cannot be queried', async function () {
      sdkMock.GET.mockResolvedValue({ error: { message: 'boom' } });
      const client = await create();

      await expect(client.hasInFlightIngestionJob(product)).rejects.toThrow(ERROR_JOBNIK_IN_FLIGHT_QUERY);
    });
  });

  describe('createDeleteJob', function () {
    const jobData = { recordId, productId: 'P_1', productName: 'paris' };

    it('should create the 3D-Delete job with its three stages in order', async function () {
      const client = await create();

      const result = await client.createDeleteJob(jobData);

      expect(result).toEqual({ jobId: 'job-1', status: 'PENDING' });
      expect(sdkMock.createJob).toHaveBeenCalledWith({ name: '3D-Delete', data: jobData, userMetadata: {} });
      expect(jobDataSchema.safeParse(jobData).success).toBe(true);
      expect(createdStageTypes()).toEqual([STAGE_TYPES.deleteFiles, STAGE_TYPES.deleteParts, STAGE_TYPES.finalize]);
    });

    it('should give only delete-files stage data, and every task empty data, from the last stage to the first', async function () {
      const client = await create();

      await client.createDeleteJob(jobData);

      expect(deleteFilesStageSchema.parse(stageOf(STAGE_TYPES.deleteFiles))).toEqual({ storageProvider: 'S3', dir: recordId });
      expect(emptyDataSchema.parse(stageOf(STAGE_TYPES.deleteParts))).toEqual({});
      expect(emptyDataSchema.parse(stageOf(STAGE_TYPES.finalize))).toEqual({});
      expect(taskCalls().map((call) => call.type)).toEqual([STAGE_TYPES.finalize, STAGE_TYPES.deleteParts, STAGE_TYPES.deleteFiles]);
      expect(taskCalls().filter(({ data }) => !emptyDataSchema.safeParse(data).success)).toEqual([]);
    });

    it('should abort the job and throw 500 when creating a task fails', async function () {
      sdkMock.createTasks.mockRejectedValueOnce(new Error('jobnik down'));
      const client = await create();

      await expect(client.createDeleteJob(jobData)).rejects.toThrow(`${ERROR_JOBNIK_CREATE_JOB}, job job-1 ${ERROR_JOBNIK_JOB_ABORTED}`);
      expect(sdkMock.PUT).toHaveBeenCalledOnce();
    });
  });

  describe('getJobStatus', function () {
    it('should return the job type, status and percentage', async function () {
      sdkMock.GET.mockResolvedValue({ data: { id: 'job-1', name: '3D-Delete', status: 'IN_PROGRESS', percentage: 40 }, response: { status: 200 } });
      const client = await create();

      await expect(client.getJobStatus('job-1')).resolves.toEqual({ jobId: 'job-1', type: '3D-Delete', status: 'IN_PROGRESS', percentage: 40 });
      expect(sdkMock.GET).toHaveBeenCalledWith('/v1/jobs/{jobId}', { params: { path: { jobId: 'job-1' } } });
    });

    it('should throw 404 when Jobnik does not know the job', async function () {
      sdkMock.GET.mockResolvedValue({ error: { message: 'not found' }, response: { status: StatusCodes.NOT_FOUND } });
      const client = await create();

      await expect(client.getJobStatus('job-2')).rejects.toMatchObject({ status: StatusCodes.NOT_FOUND, message: ERROR_JOBNIK_JOB_NOT_FOUND });
    });

    it('should throw 500 when Jobnik fails', async function () {
      sdkMock.GET.mockResolvedValue({ error: { message: 'boom' }, response: { status: StatusCodes.INTERNAL_SERVER_ERROR } });
      const client = await create();

      await expect(client.getJobStatus('job-1')).rejects.toMatchObject({
        status: StatusCodes.INTERNAL_SERVER_ERROR,
        message: ERROR_JOBNIK_JOB_STATUS,
      });
    });
  });
});

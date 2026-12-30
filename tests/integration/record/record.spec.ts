import { chmod, cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { jsLogger } from '@map-colonies/js-logger';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import nock from 'nock';
import { trace } from '@opentelemetry/api';
import httpStatusCodes from 'http-status-codes';
import { createRequestSender, type RequestSender } from '@map-colonies/openapi-supertest';
import { ingestionJobDataSchema } from '@map-colonies/3d-shared';
import type { paths, operations } from '@openapi';
import { getApp } from '@src/app';
import { SERVICES } from '@common/constants';
import { getConfig, initConfig, type LookupTablesConfig } from '@src/common/config';
import type { IngestionPayload } from '@src/record/models/recordManager';
import { ERROR_PRODUCT_SINGLE_FEATURE } from '@src/extractor/constants';
import {
  ERROR_CPG_NOT_UTF8,
  ERROR_PATH_OUTSIDE_BASE,
  ERROR_PRJ_NOT_WGS84,
  ERROR_SHAPEFILE_FORMAT,
  ERROR_SHAPEFILE_NOT_IN_SHAPE,
} from '@src/validator/filesValidator';
import { ERROR_JOB_IN_FLIGHT } from '@src/validator/validationManager';
import { startFakeJobnik, type FakeJobnik } from '@tests/helpers/fakeJobnik';

const ingestionPayload: IngestionPayload = {
  modelPath: '\\\\domtest\\models\\paris\\data\\tileset.json',
  productShapefilePath: '\\\\domtest\\models\\paris\\shape\\Product.shp',
  metadataShapefilePath: '\\\\domtest\\models\\paris\\shape\\ShapeMetadata.shp',
  productType: '3DPhotoRealistic',
  classification: '4',
  region: ['France'],
};

let lookupTables: LookupTablesConfig;
let catalogUrl: string;
let jobnik: FakeJobnik;

const mockLookupTables = (): void => {
  nock(lookupTables.url)
    .persist()
    .get(`/${lookupTables.subUrl}/classification`)
    .reply(httpStatusCodes.OK, [{ value: '4', translationCode: 'unclassified' }])
    .get(`/${lookupTables.subUrl}/countries`)
    .reply(httpStatusCodes.OK, [{ value: 'France', translationCode: 'france' }]);
};

const mockCatalogFind = (records: unknown[] = []): void => {
  nock(catalogUrl).persist().post('/metadata/find').reply(httpStatusCodes.OK, records);
};

describe('record', function () {
  let requestSender: RequestSender<paths, operations>;

  beforeAll(async function () {
    jobnik = await startFakeJobnik();
    process.env.JOBNIK_URL = jobnik.url;
    await initConfig(true);
    lookupTables = getConfig().get('externalServices.lookupTables');
    catalogUrl = getConfig().get('externalServices.catalogUrl');
    const externalHosts = [new URL(lookupTables.url).host, new URL(catalogUrl).host];
    nock.disableNetConnect();
    nock.enableNetConnect((host) => !externalHosts.includes(host));

    const [app] = await getApp({
      override: [
        { token: SERVICES.LOGGER, provider: { useValue: await jsLogger({ enabled: false }) } },
        { token: SERVICES.TRACER, provider: { useValue: trace.getTracer('testTracer') } },
      ],
      useChild: true,
    });
    requestSender = await createRequestSender<paths, operations>('bundledApi.yaml', app);
  });

  afterEach(function () {
    nock.cleanAll();
    jobnik.reset();
  });

  afterAll(async function () {
    delete process.env.JOBNIK_URL;
    await jobnik.close();
  });

  describe('POST /record', function () {
    describe('Happy Path 🙂', function () {
      it('should return 201 and create the Jobnik ingestion job for a tileset.json model', async function () {
        mockLookupTables();
        mockCatalogFind();

        const response = await requestSender.createRecord({ requestBody: ingestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.CREATED);
        expect(response.body).toEqual({ jobId: 'job-1', status: 'PENDING' });

        const { calls } = jobnik;

        expect(calls.job?.name).toBe('3D-Ingestion');
        expect(calls.stages).toEqual(['validation', 'create-upload-tasks', 'upload-files', 'insert-parts', 'finalize']);
        expect(calls.tasks.map((task) => task.stageId)).toEqual(['stage-5', 'stage-4', 'stage-2', 'stage-1']);

        const recordId = calls.job?.data.recordId as string;
        const [validation, createUploadTasks, uploadFiles, insertParts, finalize] = calls.stageData;

        expect(validation).toEqual({ metadataShapefilePath: 'paris/shape/ShapeMetadata.shp' });
        expect(createUploadTasks).toEqual({ source: 'paris/data', dest: recordId });
        expect(uploadFiles).toEqual(createUploadTasks);
        expect(insertParts).toEqual({ metadataShapefilePath: 'paris/shape/ShapeMetadata.shp' });
        expect(finalize).toEqual({ tilesetPath: `${recordId}/tileset.json` });
        expect(calls.job?.data.metadata).toMatchObject({ region: ['France'], tilesVersion: '1.0' });
        expect(ingestionJobDataSchema.safeParse(calls.job?.data).error).toBeUndefined();
        expect(calls.tasks.map((task) => task.data)).toEqual([{}, {}, {}, {}]);
      });

      it('should return 201 and add the extraction stages for a .3tz model', async function () {
        mockLookupTables();
        mockCatalogFind();

        const response = await requestSender.createRecord({
          requestBody: { ...ingestionPayload, modelPath: '\\\\domtest\\models\\paris\\data\\model.3tz' },
        });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.CREATED);
        expect(jobnik.calls.stages).toEqual([
          'validation',
          'extract-3tz',
          'create-upload-tasks',
          'upload-files',
          'delete-extracted-3tz',
          'insert-parts',
          'finalize',
        ]);

        const recordId = jobnik.calls.job?.data.recordId as string;

        expect(jobnik.calls.stageData).toEqual([
          { metadataShapefilePath: 'paris/shape/ShapeMetadata.shp' },
          { source: 'paris/data/model.3tz', dest: recordId },
          { source: recordId, dest: recordId },
          { source: recordId, dest: recordId },
          { storageProvider: 'FS', dir: recordId },
          { metadataShapefilePath: 'paris/shape/ShapeMetadata.shp' },
          { tilesetPath: `${recordId}/tileset.json` },
        ]);
      });
    });

    describe('Bad Path 😡', function () {
      it.each(['modelPath', 'productShapefilePath', 'metadataShapefilePath', 'productType', 'classification', 'region'] as const)(
        'should return 400 when the required field %s is missing',
        async function (field) {
          const requestBody: Partial<IngestionPayload> = { ...ingestionPayload };
          delete requestBody[field];

          const response = await requestSender.createRecord({ requestBody: requestBody as IngestionPayload });

          expect(response).toSatisfyApiSpec();
          expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
          expect(response.body).toHaveProperty('message', expect.stringContaining(field));
        }
      );

      it.each([
        ["modelPath can't be empty", { modelPath: '' }, 'modelPath'],
        ["productShapefilePath can't be empty", { productShapefilePath: '' }, 'productShapefilePath'],
        ["metadataShapefilePath can't be empty", { metadataShapefilePath: '' }, 'metadataShapefilePath'],
        ['classification is empty', { classification: '' }, 'classification'],
        ['region is empty', { region: [] }, 'region'],
        ["a region value can't be empty", { region: ['France', ''] }, 'region/1'],
        ['the classification value is not in the lookup table', { classification: '6' }, 'classification'],
        ['invalid region value', { region: ['invalid-region'] }, 'region'],
        ['region values must be unique', { region: ['France', 'France'] }, 'region'],
        ['invalid productType value', { productType: 'NOT_A_3D_TYPE' }, 'productType'],
        ['the request sends productName, which comes from Product.shp', { productName: 'paris' }, 'must NOT have additional properties'],
        ['invalid classification value', { classification: '4-a' }, 'classification'],
      ])('should return 400 when %s', async function (_case, override, field) {
        mockLookupTables();

        const response = await requestSender.createRecord({ requestBody: { ...ingestionPayload, ...override } as IngestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', expect.stringContaining(field));
      });

      it.each([
        ['an unknown field', { unknownField: 'x' }],
        ['productId', { productId: 'paris-1' }],
      ])('should return 400 when %s is sent', async function (_case, extraField) {
        const response = await requestSender.createRecord({ requestBody: { ...ingestionPayload, ...extraField } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', 'request/body must NOT have additional properties');
      });

      it('should return 400 when the body is empty', async function () {
        const response = await requestSender.createRecord({ requestBody: {} as IngestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 400 when a model file does not exist', async function () {
        const response = await requestSender.createRecord({
          requestBody: { ...ingestionPayload, modelPath: '\\\\domtest\\models\\paris\\data\\missing.json' },
        });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', 'missing files: paris/data/missing.json');
      });

      it('should return 400 when a path is not under the base path', async function () {
        const response = await requestSender.createRecord({
          requestBody: { ...ingestionPayload, modelPath: '\\\\other\\share\\paris\\data\\tileset.json' },
        });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', expect.stringContaining("isn't in the agreed folder"));
      });

      it('should return 400 when the product already exists in the catalog', async function () {
        mockLookupTables();
        mockCatalogFind([{ id: 'existing', productId: 'PRS', productName: 'paris' }]);

        const response = await requestSender.createRecord({ requestBody: ingestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', 'product id is not unique!');
      });

      it('should return 400 when an ingestion job for the product is already running', async function () {
        mockLookupTables();
        mockCatalogFind();
        jobnik.reset([{ id: 'job-0', status: 'IN_PROGRESS', data: { productId: 'other', productName: 'paris' } }]);

        const response = await requestSender.createRecord({ requestBody: ingestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', ERROR_JOB_IN_FLIGHT);
        expect(jobnik.calls.job).toBeUndefined();
      });
    });

    describe('Sad Path 😥', function () {
      it('should return 500 when the lookup-tables service is down', async function () {
        nock(lookupTables.url).get(`/${lookupTables.subUrl}/classification`).reply(httpStatusCodes.SERVICE_UNAVAILABLE);

        const response = await requestSender.createRecord({ requestBody: ingestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
      });

      it('should return 500 and abort the job when Jobnik refuses the tasks', async function () {
        mockLookupTables();
        mockCatalogFind();
        jobnik.reset([], { failTasks: true });

        const response = await requestSender.createRecord({ requestBody: ingestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
        expect(jobnik.calls.job).toBeDefined();
        expect(jobnik.calls.status).toBe('ABORTED');
      });

      it('should return 500 when the catalog service is down', async function () {
        mockLookupTables();
        nock(catalogUrl).post('/metadata/find').reply(httpStatusCodes.SERVICE_UNAVAILABLE);

        const response = await requestSender.createRecord({ requestBody: ingestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
      });
    });
  });

  describe('GET /record/product', function () {
    let modelFolder: string;
    let productShapefilePath: string;

    beforeEach(async function () {
      const pvPath = getConfig().get('paths.pvPath');
      modelFolder = await mkdtemp(join(pvPath, 'product-'));
      await cp(join(pvPath, 'paris/shape'), join(modelFolder, 'shape'), { recursive: true });
      productShapefilePath = `\\\\domtest\\models\\${basename(modelFolder)}\\shape\\Product.shp`;
    });

    afterEach(async function () {
      await rm(modelFolder, { recursive: true, force: true });
    });

    describe('Happy Path 🙂', function () {
      it('should return 200 and the product data without creating a job', async function () {
        const response = await requestSender.getProduct({ queryParams: { productShapefilePath } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(response.body).toEqual({
          footprint: {
            type: 'Polygon',
            coordinates: [
              [
                [2.33, 48.85],
                [2.33, 48.87],
                [2.35, 48.87],
                [2.35, 48.85],
                [2.33, 48.85],
              ],
            ],
          },
          productId: 'PRS',
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'IGNFR',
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
          maxRelativeAccuracyCEP90: 1,
          maxRelativeAccuracyLEP90: 1.5,
          sensors: ['OTHER'],
        });
        expect(jobnik.calls.job).toBeUndefined();
      });
    });

    describe('Bad Path 😡', function () {
      it.each([
        ['missing', {}, "request/query must have required property 'productShapefilePath'"],
        ['empty', { productShapefilePath: '' }, "Empty value found for query parameter 'productShapefilePath'"],
      ])('should return 400 when productShapefilePath is %s', async function (_case, queryParams, message) {
        const response = await requestSender.getProduct({ queryParams: queryParams as { productShapefilePath: string } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', message);
      });

      it.each([
        ['is outside the base path', '\\\\other\\share\\paris\\shape\\Product.shp', `productShapefilePath: ${ERROR_PATH_OUTSIDE_BASE}`],
        ['is not a .shp file', '\\\\domtest\\models\\paris\\shape\\Product.dbf', ERROR_SHAPEFILE_FORMAT],
        ['is not in the shape folder', '\\\\domtest\\models\\paris\\data\\Product.shp', ERROR_SHAPEFILE_NOT_IN_SHAPE],
        [
          'does not exist',
          '\\\\domtest\\models\\paris\\shape\\None.shp',
          'missing files: paris/shape/None.shp, paris/shape/None.shx, paris/shape/None.dbf, paris/shape/None.prj, paris/shape/None.cpg',
        ],
        [
          'holds more than one feature',
          '\\\\domtest\\models\\paris\\shape\\ShapeMetadata.shp',
          `Product shapefile is not valid: ${ERROR_PRODUCT_SINGLE_FEATURE}`,
        ],
      ])('should return 400 when the file %s', async function (_case, path, message) {
        const response = await requestSender.getProduct({ queryParams: { productShapefilePath: path } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', message);
      });

      it.each([
        ['Product.prj', 'PROJCS["WGS_1984_UTM_Zone_36N"]', `Product.prj: ${ERROR_PRJ_NOT_WGS84}`],
        ['Product.cpg', 'ISO-8859-1', `Product.cpg: ${ERROR_CPG_NOT_UTF8}`],
        ['Product.shp', 'not a shapefile', 'Failed to read product shapefile: Product.shp shapefile is corrupted or unreadable'],
      ])('should return 400 when the content of %s is not valid', async function (file, content, message) {
        await writeFile(join(modelFolder, 'shape', file), content);

        const response = await requestSender.getProduct({ queryParams: { productShapefilePath } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', message);
      });
    });

    describe('Sad Path 😥', function () {
      it.skipIf(process.getuid?.() === 0)('should return 500 when the folder cannot be accessed', async function () {
        const shapeFolder = join(modelFolder, 'shape');
        await chmod(shapeFolder, 0o000);

        try {
          const response = await requestSender.getProduct({ queryParams: { productShapefilePath } });

          expect(response).toSatisfyApiSpec();
          expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
        } finally {
          await chmod(shapeFolder, 0o755);
        }
      });
    });
  });

  describe('DELETE /record/{id}', function () {
    describe('Happy Path 🙂', function () {
      it('should return 200 and a job response', async function () {
        const response = await requestSender.deleteRecord({ pathParams: { id: 'rec-1' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);

        expect(response.body).toMatchObject({ status: 'PENDING' });
      });
    });
  });

  describe('PATCH /record/{id}', function () {
    describe('Happy Path 🙂', function () {
      it('should return 200 and an ack for a metadata update', async function () {
        const response = await requestSender.updateRecord({ pathParams: { id: 'rec-1' }, requestBody: { description: 'updated' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(response.body.message).toBeTypeOf('string');
      });
    });

    describe('Bad Path 😡', function () {
      it('should return 400 when the body is not an object', async function () {
        const response = await requestSender.updateRecord({
          pathParams: { id: 'rec-1' },
          requestBody: ['description'] as unknown as Record<string, never>,
        });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });
    });
  });

  describe('PATCH /record/status/{id}', function () {
    describe('Happy Path 🙂', function () {
      it('should return 200 and an ack for a valid status change', async function () {
        const response = await requestSender.updateRecordStatus({ pathParams: { id: 'rec-1' }, requestBody: { status: 'PUBLISHED' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
      });
    });

    describe('Bad Path 😡', function () {
      it('should return 400 for an invalid status value', async function () {
        const response = await requestSender.updateRecordStatus({
          pathParams: { id: 'rec-1' },
          // @ts-expect-error intentionally invalid status enum value
          requestBody: { status: 'NOT_A_STATUS' },
        });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 400 when the status is missing', async function () {
        const response = await requestSender.updateRecordStatus({
          pathParams: { id: 'rec-1' },
          requestBody: {} as { status: 'PUBLISHED' },
        });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', expect.stringContaining('status'));
      });
    });
  });
});

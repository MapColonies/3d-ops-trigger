import { jsLogger } from '@map-colonies/js-logger';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import nock from 'nock';
import { trace } from '@opentelemetry/api';
import httpStatusCodes from 'http-status-codes';
import { createRequestSender, type RequestSender } from '@map-colonies/openapi-supertest';
import { ingestionJobDataSchema } from '@map-colonies/3d-shared';
import type { paths, operations } from '@openapi';
import { getApp } from '@src/app';
import { SERVICES } from '@common/constants';
import { getConfig, initConfig, type LookupTablesConfig } from '@src/common/config';
import type { IngestionPayload, ValidationPayload } from '@src/record/models/recordManager';
import { ERROR_JOB_IN_FLIGHT, ERROR_METADATA_PRODUCT_ID_UNIQUE, ERROR_METADATA_PRODUCT_NAME_UNIQUE } from '@src/validator/validationManager';
import { ERROR_DELETE_STATUS, ERROR_RECORD_BEING_DELETED, ERROR_RECORD_EXTRACTABLE, ERROR_RECORD_NOT_FOUND } from '@src/validator/constants';
import { startFakeJobnik, type FakeJobnik } from '@tests/helpers/fakeJobnik';

const pathsPayload: ValidationPayload = {
  modelPath: '\\\\domtest\\models\\paris\\data\\tileset.json',
  productShapefilePath: '\\\\domtest\\models\\paris\\shape\\Product.shp',
  metadataShapefilePath: '\\\\domtest\\models\\paris\\shape\\ShapeMetadata.shp',
};

const ingestionPayload: IngestionPayload = {
  ...pathsPayload,
  productType: '3DPhotoRealistic',
  classification: '4',
  region: ['France'],
};

let lookupTables: LookupTablesConfig;
let catalogUrl: string;
let extractableUrl: string;
const recordId = '0b2f7f8e-4c8e-4f7c-9a52-6a1f3c2d9e10';
const invalidRecordIds = [
  'not-a-uuid',
  encodeURIComponent(`${recordId}?x=1`),
  encodeURIComponent(`${recordId}#x`),
  encodeURIComponent(`${recordId}/../${recordId}`),
];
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

const mockCatalogRecord = (overrides: Record<string, unknown> = {}): void => {
  nock(catalogUrl)
    .get(`/metadata/${recordId}`)
    .reply(httpStatusCodes.OK, {
      id: recordId,
      productId: 'PRS',
      productName: 'paris',
      productType: '3DPhotoRealistic',
      productStatus: 'UNPUBLISHED',
      ...overrides,
    });
};

const mockCatalogStatus = (): string[] => {
  const statuses: string[] = [];
  nock(catalogUrl)
    .persist()
    .patch(`/metadata/status/${recordId}`, (body: { productStatus: string }) => {
      statuses.push(body.productStatus);
      return true;
    })
    .reply(httpStatusCodes.OK, {});
  return statuses;
};

const mockExtractable = (status: number): void => {
  nock(extractableUrl).get('/records/paris').reply(status, {});
};

describe('record', function () {
  let requestSender: RequestSender<paths, operations>;

  beforeAll(async function () {
    jobnik = await startFakeJobnik();
    process.env.JOBNIK_URL = jobnik.url;
    await initConfig(true);
    lookupTables = getConfig().get('externalServices.lookupTables');
    catalogUrl = getConfig().get('externalServices.catalogUrl');
    extractableUrl = getConfig().get('externalServices.extractableUrl');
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
    requestSender = await createRequestSender<paths, operations>('openapi3.yaml', app);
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

  describe('POST /record/validate', function () {
    describe('Happy Path 🙂', function () {
      it('should return 200 and valid without creating a job', async function () {
        mockLookupTables();
        mockCatalogFind();

        const response = await requestSender.validateRecord({ requestBody: ingestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(response.body).toEqual({ isValid: true });
        expect(jobnik.calls.job).toBeUndefined();
      });

      it('should return 200 and valid when only the paths are sent, without calling lookup-tables', async function () {
        mockCatalogFind();

        const response = await requestSender.validateRecord({ requestBody: pathsPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(response.body).toEqual({ isValid: true });
        expect(jobnik.calls.job).toBeUndefined();
      });

      it('should return 200 and the reason when a sent classification is not in lookup-tables', async function () {
        mockLookupTables();
        mockCatalogFind();

        const response = await requestSender.validateRecord({ requestBody: { ...pathsPayload, classification: '99' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(response.body).toEqual({ isValid: false, message: 'classification is not a valid value. Optional values: 4' });
      });

      it('should return 200 and the reason when the product already exists', async function () {
        mockLookupTables();
        mockCatalogFind([{ id: 'existing', productId: 'PRS', productName: 'paris' }]);

        const response = await requestSender.validateRecord({ requestBody: ingestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(response.body).toEqual({ isValid: false, message: ERROR_METADATA_PRODUCT_ID_UNIQUE });
      });

      it('should return 200 and the reason when the product is already being ingested', async function () {
        mockLookupTables();
        mockCatalogFind();
        jobnik.reset([{ id: 'job-0', status: 'IN_PROGRESS', data: { productId: 'PRS', productName: 'paris' } }]);

        const response = await requestSender.validateRecord({ requestBody: ingestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(response.body).toEqual({ isValid: false, message: ERROR_JOB_IN_FLIGHT });
      });
    });

    describe('Bad Path 😡', function () {
      it.each(['modelPath', 'productShapefilePath', 'metadataShapefilePath'])('should return 400 when %s is missing', async function (field) {
        const response = await requestSender.validateRecord({ requestBody: { ...pathsPayload, [field]: undefined } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 400 for an unknown field', async function () {
        const requestBody = { ...pathsPayload, unknownField: 'value' };

        const response = await requestSender.validateRecord({ requestBody });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });
    });

    describe('Sad Path 😥', function () {
      it('should return 500 when the catalog service is down', async function () {
        mockLookupTables();
        nock(catalogUrl).persist().post('/metadata/find').reply(httpStatusCodes.SERVICE_UNAVAILABLE);

        const response = await requestSender.validateRecord({ requestBody: ingestionPayload });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
      });
    });
  });

  describe('GET /record/canDelete/{id}', function () {
    describe('Happy Path 🙂', function () {
      it('should return 200 and valid for an UNPUBLISHED record', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.NOT_FOUND);

        const response = await requestSender.canDeleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(response.body).toEqual({ isValid: true });
      });

      it('should return 200 and the reason for a PUBLISHED record', async function () {
        mockCatalogRecord({ productStatus: 'PUBLISHED' });

        const response = await requestSender.canDeleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.body).toEqual({ isValid: false, message: ERROR_DELETE_STATUS });
      });

      it('should return 200 and the reason for a missing record', async function () {
        nock(catalogUrl).get(`/metadata/${recordId}`).reply(httpStatusCodes.NOT_FOUND, { message: 'not found' });

        const response = await requestSender.canDeleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.body).toEqual({ isValid: false, message: ERROR_RECORD_NOT_FOUND });
      });

      it('should return 200 and the reason for a record managed by extractable-management', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.OK);

        const response = await requestSender.canDeleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.body).toEqual({ isValid: false, message: ERROR_RECORD_EXTRACTABLE });
      });
    });

    describe('Bad Path 😡', function () {
      it.each(invalidRecordIds)('should return 400 for the record id %s', async function (id) {
        const response = await requestSender.canDeleteRecord({ pathParams: { id } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });
    });

    describe('Sad Path 😥', function () {
      it('should return 500 when the catalog is down', async function () {
        nock(catalogUrl).get(`/metadata/${recordId}`).reply(httpStatusCodes.SERVICE_UNAVAILABLE);

        const response = await requestSender.canDeleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
      });
    });
  });

  describe('DELETE /record/{id}', function () {
    describe('Happy Path 🙂', function () {
      it('should return 200, set the record to BEING_DELETED and create the 3D-Delete job', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.NOT_FOUND);
        const statuses = mockCatalogStatus();

        const response = await requestSender.deleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(response.body).toEqual({ jobId: 'job-1', status: 'PENDING' });
        expect(statuses).toEqual(['BEING_DELETED']);
        expect(jobnik.calls.job).toMatchObject({ name: '3D-Delete', data: { recordId, productId: 'PRS', productName: 'paris' } });
        expect(jobnik.calls.stages).toEqual(['delete-files', 'delete-parts', 'finalize']);
        expect(jobnik.calls.stageData).toEqual([{ storageProvider: 'S3', dir: recordId }, {}, {}]);
        expect(jobnik.calls.tasks.map((task) => task.data)).toEqual([{}, {}, {}]);
      });
    });

    describe('Bad Path 😡', function () {
      it.each(invalidRecordIds)('should return 400 for the record id %s', async function (id) {
        const response = await requestSender.deleteRecord({ pathParams: { id } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 404 when the record does not exist', async function () {
        nock(catalogUrl).get(`/metadata/${recordId}`).reply(httpStatusCodes.NOT_FOUND, { message: 'not found' });

        const response = await requestSender.deleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.NOT_FOUND);
      });

      it('should return 400 for a record that is already being deleted', async function () {
        mockCatalogRecord({ productStatus: 'BEING_DELETED' });

        const response = await requestSender.deleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', ERROR_DELETE_STATUS);
        expect(jobnik.calls.job).toBeUndefined();
      });

      it('should return 409 for a record managed by extractable-management', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.OK);

        const response = await requestSender.deleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.CONFLICT);
        expect(response.body).toHaveProperty('message', ERROR_RECORD_EXTRACTABLE);
        expect(jobnik.calls.job).toBeUndefined();
      });
    });

    describe('Sad Path 😥', function () {
      it('should return 500 and revert the record when the answer of the status change is lost', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.NOT_FOUND);
        nock(catalogUrl).patch(`/metadata/status/${recordId}`, { productStatus: 'BEING_DELETED' }).replyWithError('socket hang up');
        const statuses = mockCatalogStatus();

        const response = await requestSender.deleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
        expect(statuses).toEqual(['UNPUBLISHED']);
        expect(jobnik.calls.job).toBeUndefined();
      });

      it('should return 500 and keep the record BEING_DELETED when sending the delete-files task fails', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.NOT_FOUND);
        const statuses = mockCatalogStatus();
        jobnik.reset([], { failTasksOfStage: 'delete-files' });

        const response = await requestSender.deleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
        expect(jobnik.calls.status).toBe('ABORTED');
        expect(statuses).toEqual(['BEING_DELETED']);
      });

      it('should return 500 and revert the record to UNPUBLISHED when Jobnik refuses the tasks', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.NOT_FOUND);
        const statuses = mockCatalogStatus();
        jobnik.reset([], { failTasks: true });

        const response = await requestSender.deleteRecord({ pathParams: { id: recordId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
        expect(jobnik.calls.status).toBe('ABORTED');
        expect(statuses).toEqual(['BEING_DELETED', 'UNPUBLISHED']);
      });
    });
  });

  describe('PATCH /record/{id}', function () {
    describe('Happy Path 🙂', function () {
      it('should return 200 and update the record in the catalog', async function () {
        mockLookupTables();
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.NOT_FOUND);
        mockCatalogFind([{ id: recordId, productName: 'paris-2' }]);
        let sent: unknown;
        nock(catalogUrl)
          .patch(`/metadata/${recordId}`, (body: unknown) => {
            sent = body;
            return true;
          })
          .reply(httpStatusCodes.OK, {});

        const response = await requestSender.updateRecord({
          pathParams: { id: recordId },
          requestBody: { productName: 'paris-2', classification: '4', region: ['France'] },
        });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(sent).toEqual({ productName: 'paris-2', classification: '4', region: ['France'] });
      });
    });

    describe('Bad Path 😡', function () {
      it.each(invalidRecordIds)('should return 400 for the record id %s', async function (id) {
        const response = await requestSender.updateRecord({ pathParams: { id }, requestBody: { description: 'x' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 400 for a field that cannot be updated', async function () {
        const response = await requestSender.updateRecord({
          pathParams: { id: recordId },
          requestBody: { productId: 'other' } as unknown as { description: string },
        });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 400 for an empty update', async function () {
        const response = await requestSender.updateRecord({ pathParams: { id: recordId }, requestBody: {} });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 400 when another record has the product name', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.NOT_FOUND);
        mockCatalogFind([{ id: 'other-record', productName: 'paris-2' }]);

        const response = await requestSender.updateRecord({ pathParams: { id: recordId }, requestBody: { productName: 'paris-2' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', ERROR_METADATA_PRODUCT_NAME_UNIQUE);
      });

      it('should return 400 when a running ingestion job has the product name', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.NOT_FOUND);
        mockCatalogFind();
        jobnik.reset([{ id: 'job-0', status: 'IN_PROGRESS', data: { productId: 'OTHER', productName: 'paris-2' } }]);

        const response = await requestSender.updateRecord({ pathParams: { id: recordId }, requestBody: { productName: 'paris-2' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', ERROR_JOB_IN_FLIGHT);
      });

      it('should return 400 for a record that is being deleted', async function () {
        mockCatalogRecord({ productStatus: 'BEING_DELETED' });

        const response = await requestSender.updateRecord({ pathParams: { id: recordId }, requestBody: { description: 'x' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', ERROR_RECORD_BEING_DELETED);
      });

      it('should return 404 when the record does not exist', async function () {
        nock(catalogUrl).get(`/metadata/${recordId}`).reply(httpStatusCodes.NOT_FOUND, { message: 'not found' });

        const response = await requestSender.updateRecord({ pathParams: { id: recordId }, requestBody: { description: 'x' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.NOT_FOUND);
      });

      it('should return 409 for a record managed by extractable-management', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.OK);

        const response = await requestSender.updateRecord({ pathParams: { id: recordId }, requestBody: { description: 'x' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.CONFLICT);
        expect(response.body).toHaveProperty('message', ERROR_RECORD_EXTRACTABLE);
      });
    });

    describe('Sad Path 😥', function () {
      it('should return 500 when the catalog fails to update the record', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.NOT_FOUND);
        nock(catalogUrl).patch(`/metadata/${recordId}`).reply(httpStatusCodes.SERVICE_UNAVAILABLE);

        const response = await requestSender.updateRecord({ pathParams: { id: recordId }, requestBody: { description: 'x' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
      });

      it('should return 500 when extractable-management is down', async function () {
        mockCatalogRecord();
        nock(extractableUrl).get('/records/paris').reply(httpStatusCodes.SERVICE_UNAVAILABLE);

        const response = await requestSender.updateRecord({ pathParams: { id: recordId }, requestBody: { description: 'x' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
      });
    });
  });

  describe('PATCH /record/status/{id}', function () {
    describe('Happy Path 🙂', function () {
      it('should return 200 and change the status in the catalog', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.NOT_FOUND);
        const statuses = mockCatalogStatus();

        const response = await requestSender.updateRecordStatus({ pathParams: { id: recordId }, requestBody: { status: 'PUBLISHED' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(statuses).toEqual(['PUBLISHED']);
      });
    });

    describe('Bad Path 😡', function () {
      it.each(invalidRecordIds)('should return 400 for the record id %s', async function (id) {
        const response = await requestSender.updateRecordStatus({ pathParams: { id }, requestBody: { status: 'PUBLISHED' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 400 for an invalid status value', async function () {
        const response = await requestSender.updateRecordStatus({
          pathParams: { id: recordId },
          // @ts-expect-error intentionally invalid status enum value
          requestBody: { status: 'NOT_A_STATUS' },
        });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 400 when the status is missing', async function () {
        const response = await requestSender.updateRecordStatus({
          pathParams: { id: recordId },
          requestBody: {} as { status: 'PUBLISHED' },
        });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
        expect(response.body).toHaveProperty('message', expect.stringContaining('status'));
      });

      it('should return 400 for a record that is being deleted', async function () {
        mockCatalogRecord({ productStatus: 'BEING_DELETED' });

        const response = await requestSender.updateRecordStatus({ pathParams: { id: recordId }, requestBody: { status: 'PUBLISHED' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 409 for a record managed by extractable-management', async function () {
        mockCatalogRecord();
        mockExtractable(httpStatusCodes.OK);

        const response = await requestSender.updateRecordStatus({ pathParams: { id: recordId }, requestBody: { status: 'PUBLISHED' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.CONFLICT);
      });
    });
  });
});

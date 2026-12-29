import { jsLogger } from '@map-colonies/js-logger';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { trace } from '@opentelemetry/api';
import httpStatusCodes from 'http-status-codes';
import { createRequestSender, type RequestSender } from '@map-colonies/openapi-supertest';
import type { paths, operations } from '@openapi';
import { getApp } from '@src/app';
import { SERVICES } from '@common/constants';
import { initConfig } from '@src/common/config';
import { ERROR_JOBNIK_JOB_NOT_FOUND, ERROR_JOBNIK_JOB_STATUS } from '@src/externalServices/jobnik/constants';
import { startFakeJobnik, type FakeJobnik } from '@tests/helpers/fakeJobnik';

const jobId = '7c1f4c0e-3a52-4f0b-9d5b-2f1f6b8f3a11';

describe('jobs', function () {
  let requestSender: RequestSender<paths, operations>;
  let jobnik: FakeJobnik;

  beforeAll(async function () {
    jobnik = await startFakeJobnik();
    process.env.JOBNIK_URL = jobnik.url;
    await initConfig(true);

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
    jobnik.reset();
  });

  afterAll(async function () {
    delete process.env.JOBNIK_URL;
    await jobnik.close();
  });

  describe('GET /jobs/{jobId}', function () {
    describe('Happy Path 🙂', function () {
      it.each(['3D-Ingestion', '3D-Delete'])('should return 200 and the status of a %s job', async function (name) {
        jobnik.reset([{ id: jobId, name, status: 'IN_PROGRESS', percentage: 40 }]);

        const response = await requestSender.getJobStatus({ pathParams: { jobId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.OK);
        expect(response.body).toEqual({ jobId, type: name, status: 'IN_PROGRESS', percentage: 40 });
      });
    });

    describe('Bad Path 😡', function () {
      it('should return 400 when the job id is not a uuid', async function () {
        const response = await requestSender.getJobStatus({ pathParams: { jobId: 'not-a-uuid' } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.BAD_REQUEST);
      });

      it('should return 404 when Jobnik does not know the job', async function () {
        const response = await requestSender.getJobStatus({ pathParams: { jobId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.NOT_FOUND);
        expect(response.body).toHaveProperty('message', ERROR_JOBNIK_JOB_NOT_FOUND);
      });

      it('should return 404 for a job that is not a 3D job', async function () {
        jobnik.reset([{ id: jobId, name: 'Ingestion_New', status: 'IN_PROGRESS', percentage: 40 }]);

        const response = await requestSender.getJobStatus({ pathParams: { jobId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.NOT_FOUND);
        expect(response.body).toHaveProperty('message', ERROR_JOBNIK_JOB_NOT_FOUND);
      });
    });

    describe('Sad Path 😥', function () {
      it.each([
        { name: 'Jobnik fails', options: { failJobStatus: true } },
        { name: 'the connection to Jobnik is lost', options: { dropJobStatus: true } },
      ])('should return 500 when $name', async function ({ options }) {
        jobnik.reset([{ id: jobId, name: '3D-Ingestion', status: 'IN_PROGRESS', percentage: 40 }], options);

        const response = await requestSender.getJobStatus({ pathParams: { jobId } });

        expect(response).toSatisfyApiSpec();
        expect(response.status).toBe(httpStatusCodes.INTERNAL_SERVER_ERROR);
        expect(response.body).toHaveProperty('message', ERROR_JOBNIK_JOB_STATUS);
      });
    });
  });
});

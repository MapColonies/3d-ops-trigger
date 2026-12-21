import type { NextFunction, Request, Response } from 'express';
import { jsLogger } from '@map-colonies/js-logger';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { JobController } from '@src/job/controllers/jobController';
import type { JobnikClient } from '@src/externalServices/jobnik/jobnikClient';

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;

describe('JobController', function () {
  let controller: JobController;
  let jobnikClient: { getJobStatus: ReturnType<typeof vi.fn> };
  let res: Response;
  let next: NextFunction;

  const request = { params: { jobId: 'job-1' } } as unknown as Request;

  beforeEach(async function () {
    jobnikClient = { getJobStatus: vi.fn().mockResolvedValue({ jobId: 'job-1', type: '3D-Delete', status: 'PENDING', percentage: 0 }) };
    res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis() } as unknown as Response;
    next = vi.fn();
    controller = new JobController(await jsLogger({ enabled: false }), jobnikClient as unknown as JobnikClient);
  });

  it('should respond with the job status', async function () {
    await (controller.getJobStatus as unknown as Handler)(request, res, next);

    expect(jobnikClient.getJobStatus).toHaveBeenCalledWith('job-1');
    expect(res.json).toHaveBeenCalledWith({ jobId: 'job-1', type: '3D-Delete', status: 'PENDING', percentage: 0 });
    expect(next).not.toHaveBeenCalled();
  });

  it('should pass Jobnik errors to next', async function () {
    const error = new Error('boom');
    jobnikClient.getJobStatus.mockRejectedValue(error);

    await (controller.getJobStatus as unknown as Handler)(request, res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});

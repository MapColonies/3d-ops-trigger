import type { Job } from '@map-colonies/jobnik-sdk';
import { STAGE_TYPES, type StageType3D } from '@map-colonies/3d-shared';

export const IN_FLIGHT_JOB_STATUSES: readonly Job['status'][] = ['CREATED', 'PENDING', 'IN_PROGRESS', 'PAUSED'];
export const JOBS_PAGE_SIZE = 100;
export const DEFAULT_TASK_MAX_ATTEMPTS = 3;
export const TASK_MAX_ATTEMPTS: Partial<Record<StageType3D, number>> = { [STAGE_TYPES.validation]: 1 };
export const ERROR_JOBNIK_CREATE_JOB = 'failed creating the ingestion job in Jobnik';
export const ERROR_JOBNIK_JOB_ABORTED = 'was aborted';
export const ERROR_JOBNIK_JOB_NOT_ABORTED = 'could not be aborted, abort it in Jobnik before ingesting this product again';
export const ERROR_JOBNIK_IN_FLIGHT_QUERY = 'failed querying Jobnik for in-flight jobs';
export const ERROR_JOBNIK_JOB_NOT_FOUND = 'the 3D job does not exist in Jobnik';
export const ERROR_JOBNIK_JOB_STATUS = 'failed getting the job status from Jobnik';

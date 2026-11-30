import type { Job } from '@map-colonies/jobnik-sdk';

export const IN_FLIGHT_JOB_STATUSES: readonly Job['status'][] = ['CREATED', 'PENDING', 'IN_PROGRESS', 'PAUSED'];
export const JOBS_PAGE_SIZE = 100;
export const TASK_MAX_ATTEMPTS = 3;
export const ERROR_JOBNIK_CREATE_JOB = 'failed creating the ingestion job in Jobnik';
export const ERROR_JOBNIK_IN_FLIGHT_QUERY = 'failed querying Jobnik for in-flight jobs';

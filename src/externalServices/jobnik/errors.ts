import { StatusCodes } from 'http-status-codes';
import { AppError } from '@map-colonies/3d-shared';

export class JobNotAbortedError extends AppError {
  public constructor(message: string) {
    super('jobnik', StatusCodes.INTERNAL_SERVER_ERROR, message, false);
  }
}

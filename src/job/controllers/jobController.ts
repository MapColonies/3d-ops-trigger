import type { Logger } from '@map-colonies/js-logger';
import { StatusCodes } from 'http-status-codes';
import { injectable, inject } from 'tsyringe';
import type { LogContext } from '@map-colonies/3d-shared';
import type { TypedRequestHandlers } from '@openapi';
import { SERVICES } from '@common/constants';
import { JobnikClient } from '../../externalServices/jobnik/jobnikClient';

@injectable()
export class JobController {
  private readonly logContext: LogContext;

  public constructor(
    @inject(SERVICES.LOGGER) private readonly logger: Logger,
    @inject(JobnikClient) private readonly jobnikClient: JobnikClient
  ) {
    this.logContext = {
      fileName: __filename,
      class: JobController.name,
    };
  }

  public getJobStatus: TypedRequestHandlers['getJobStatus'] = async (req, res, next) => {
    const logContext = { ...this.logContext, function: this.getJobStatus.name };
    const { jobId } = req.params;
    try {
      const status = await this.jobnikClient.getJobStatus(jobId);
      return res.status(StatusCodes.OK).json(status);
    } catch (err) {
      this.logger.error({ msg: 'failed to get the job status', logContext, err, jobId });
      return next(err);
    }
  };
}

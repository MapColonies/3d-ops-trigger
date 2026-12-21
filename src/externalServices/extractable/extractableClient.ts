import axios from 'axios';
import { inject, injectable } from 'tsyringe';
import type { Logger } from '@map-colonies/js-logger';
import { StatusCodes } from 'http-status-codes';
import { AppError, type LogContext } from '@map-colonies/3d-shared';
import { SERVICES } from '@common/constants';
import type { ConfigType } from '@common/config';

@injectable()
export class ExtractableClient {
  private readonly logContext: LogContext;
  private readonly extractableUrl: string;

  public constructor(
    @inject(SERVICES.CONFIG) config: ConfigType,
    @inject(SERVICES.LOGGER) private readonly logger: Logger
  ) {
    this.extractableUrl = config.get('externalServices.extractableUrl');
    this.logContext = {
      fileName: __filename,
      class: ExtractableClient.name,
    };
  }

  public async isRecordExtractable(productName: string): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.isRecordExtractable.name };
    this.logger.debug({ msg: 'checking the record in extractable-management', logContext, productName });
    try {
      const response = await axios.get(`${this.extractableUrl}/records/${encodeURIComponent(productName)}`, {
        validateStatus: (status) => status === StatusCodes.OK.valueOf() || status === StatusCodes.NOT_FOUND.valueOf(),
      });
      return response.status === StatusCodes.OK.valueOf();
    } catch (err) {
      this.logger.error({ msg: 'Something went wrong in extractable-management when checking a record', logContext, err, productName });
      throw new AppError('extractable', StatusCodes.INTERNAL_SERVER_ERROR, 'Problem with extractable-management isRecordExtractable', true);
    }
  }
}

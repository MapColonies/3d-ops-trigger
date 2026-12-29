import axios from 'axios';
import { inject, injectable } from 'tsyringe';
import type { Logger } from '@map-colonies/js-logger';
import { StatusCodes } from 'http-status-codes';
import { AppError, type CatalogRecordResponse, type LogContext } from '@map-colonies/3d-shared';
import { SERVICES } from '@common/constants';
import type { ConfigType } from '@common/config';
import type { RecordUpdate } from '../../validator/schemas';
import type { FindRecordsPayload, ProductStatus } from './interfaces';

@injectable()
export class CatalogClient {
  private readonly logContext: LogContext;
  private readonly catalogUrl: string;

  public constructor(
    @inject(SERVICES.CONFIG) private readonly config: ConfigType,
    @inject(SERVICES.LOGGER) private readonly logger: Logger
  ) {
    this.catalogUrl = this.config.get('externalServices.catalogUrl');
    this.logContext = {
      fileName: __filename,
      class: CatalogClient.name,
    };
  }

  public async findRecords(payload: FindRecordsPayload): Promise<CatalogRecordResponse[]> {
    const logContext = { ...this.logContext, function: this.findRecords.name };
    this.logger.debug({ msg: `Searching in catalog ${this.catalogUrl}/metadata/find`, logContext, payload });
    try {
      const response = await axios.post<CatalogRecordResponse[]>(`${this.catalogUrl}/metadata/find`, payload);
      if (response.status !== StatusCodes.OK.valueOf()) {
        this.logger.error({ msg: `Catalog returned unexpected status: ${response.status}`, logContext, payload });
        throw new AppError('catalog', StatusCodes.INTERNAL_SERVER_ERROR, 'Problem with catalog during findRecords', true);
      }

      const records = response.data;
      if (!Array.isArray(records)) {
        this.logger.error({ msg: 'Catalog returned a non-array response', logContext, payload });
        throw new AppError('catalog', StatusCodes.INTERNAL_SERVER_ERROR, 'Problem with catalog during findRecords', true);
      }

      this.logger.debug({ msg: `Found ${records.length} record(s) in catalog`, logContext });
      return records;
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }

      this.logger.error({ msg: 'Something went wrong in catalog when trying to find records', logContext, err, payload });
      throw new AppError('catalog', StatusCodes.INTERNAL_SERVER_ERROR, 'Problem with catalog find', true);
    }
  }

  public async getRecord(recordId: string): Promise<CatalogRecordResponse | undefined> {
    const logContext = { ...this.logContext, function: this.getRecord.name };
    this.logger.debug({ msg: 'getting a record from the catalog', logContext, recordId });
    try {
      const response = await axios.get<CatalogRecordResponse>(`${this.catalogUrl}/metadata/${recordId}`, {
        validateStatus: (status) => status === StatusCodes.OK.valueOf() || status === StatusCodes.NOT_FOUND.valueOf(),
      });
      return response.status === StatusCodes.NOT_FOUND.valueOf() ? undefined : response.data;
    } catch (err) {
      this.logger.error({ msg: 'Something went wrong in catalog when getting a record', logContext, err, recordId });
      throw new AppError('catalog', StatusCodes.INTERNAL_SERVER_ERROR, 'Problem with catalog getRecord', true);
    }
  }

  public async updateRecord(recordId: string, update: RecordUpdate): Promise<void> {
    const logContext = { ...this.logContext, function: this.updateRecord.name };
    this.logger.debug({ msg: 'updating a record in the catalog', logContext, recordId, update });
    try {
      await axios.patch(`${this.catalogUrl}/metadata/${recordId}`, update);
    } catch (err) {
      this.logger.error({ msg: 'Something went wrong in catalog when updating a record', logContext, err, recordId, update });
      throw new AppError('catalog', StatusCodes.INTERNAL_SERVER_ERROR, 'Problem with catalog updateRecord', true);
    }
  }

  public async changeStatus(recordId: string, productStatus: ProductStatus): Promise<void> {
    const logContext = { ...this.logContext, function: this.changeStatus.name };
    this.logger.debug({ msg: 'changing a record status in the catalog', logContext, recordId, productStatus });
    try {
      await axios.patch(`${this.catalogUrl}/metadata/status/${recordId}`, { productStatus });
    } catch (err) {
      this.logger.error({ msg: 'Something went wrong in catalog when changing a record status', logContext, err, recordId, productStatus });
      throw new AppError('catalog', StatusCodes.INTERNAL_SERVER_ERROR, 'Problem with catalog changeStatus', true);
    }
  }
}

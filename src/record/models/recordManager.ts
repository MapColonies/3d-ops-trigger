import { randomUUID } from 'node:crypto';
import type { Logger } from '@map-colonies/js-logger';
import { inject, injectable } from 'tsyringe';
import { StatusCodes } from 'http-status-codes';
import { AppError, payloadFields, pickFields, productShapefileFields } from '@map-colonies/3d-shared';
import type { Ingestion3DPayload, JobRecordMetadata, LogContext, ProductShapefileRow } from '@map-colonies/3d-shared';
import type { components } from '@openapi';
import { SERVICES } from '@common/constants';
import { ValidationManager } from '../../validator/validationManager';
import { FilesValidator } from '../../validator/filesValidator';
import { TilesetValidator } from '../../validator/tilesetValidator';
import { ProductReader } from '../../extractor/productReader';
import { TilesetReader } from '../../extractor/tilesetReader';
import { JobnikClient } from '../../externalServices/jobnik/jobnikClient';
import type { ParsedValidationPayload } from '../../validator/schemas';
import type { PreparedIngestion } from '../interfaces';

export type IngestionPayload = components['schemas']['ingestionPayload'];
export type ValidationPayload = components['schemas']['validationPayload'];
export type UpdatePayload = components['schemas']['updatePayload'];
export type StatusPayload = components['schemas']['statusPayload'];
export type JobResponse = components['schemas']['jobResponse'];
export type AckResponse = components['schemas']['ackResponse'];
export type ValidationResponse = components['schemas']['validationResponse'];

@injectable()
export class RecordManager {
  private readonly logContext: LogContext;

  public constructor(
    @inject(SERVICES.LOGGER) private readonly logger: Logger,
    @inject(ValidationManager) private readonly validator: ValidationManager,
    @inject(FilesValidator) private readonly filesValidator: FilesValidator,
    @inject(ProductReader) private readonly productReader: ProductReader,
    @inject(TilesetReader) private readonly tilesetReader: TilesetReader,
    @inject(TilesetValidator) private readonly tilesetValidator: TilesetValidator,
    @inject(JobnikClient) private readonly jobnikClient: JobnikClient
  ) {
    this.logContext = {
      fileName: __filename,
      class: RecordManager.name,
    };
  }

  public async createIngestion(payload: IngestionPayload): Promise<JobResponse> {
    const logContext = { ...this.logContext, function: this.createIngestion.name };
    const recordId = randomUUID();
    this.logger.info({ msg: 'creating ingestion job', logContext, payload, recordId });

    const ingestionPayload = this.validator.parseIngestionPayload(payload);
    const { relativePaths, productData } = await this.prepareIngestion(ingestionPayload);

    return this.jobnikClient.createIngestionJob(recordId, relativePaths, this.toJobRecordMetadata(ingestionPayload, productData));
  }

  public async checkIngestion(payload: ValidationPayload): Promise<ValidationResponse> {
    const logContext = { ...this.logContext, function: this.checkIngestion.name };
    this.logger.info({ msg: 'checking ingestion request', logContext, payload });

    try {
      await this.prepareIngestion(this.validator.parseValidationPayload(payload));
    } catch (err) {
      if (err instanceof AppError && err.status < StatusCodes.INTERNAL_SERVER_ERROR.valueOf()) {
        this.logger.info({ msg: 'ingestion request is not valid', logContext, payload, reason: err.message });
        return { isValid: false, message: err.message };
      }
      throw err;
    }

    this.logger.info({ msg: 'ingestion request is valid', logContext, payload });
    return { isValid: true };
  }

  public deleteRecord(id: string): JobResponse {
    const logContext = { ...this.logContext, function: this.deleteRecord.name };
    this.logger.info({ msg: 'creating delete job', logContext, recordId: id });
    return { jobId: 'stub-delete-job-id', status: 'PENDING' };
  }

  public updateMetadata(id: string, update: UpdatePayload): AckResponse {
    const logContext = { ...this.logContext, function: this.updateMetadata.name };
    this.logger.info({ msg: 'updating record metadata', logContext, recordId: id, fields: Object.keys(update) });
    return { message: `metadata update accepted for record ${id}` };
  }

  public updateStatus(id: string, payload: StatusPayload): AckResponse {
    const logContext = { ...this.logContext, function: this.updateStatus.name };
    this.logger.info({ msg: 'updating record status', logContext, recordId: id, status: payload.status });
    return { message: `status ${payload.status} accepted for record ${id}` };
  }

  private async prepareIngestion(payload: ParsedValidationPayload): Promise<PreparedIngestion> {
    const files = this.filesValidator.resolveIngestionFiles(payload);
    await this.filesValidator.validateIngestionFiles(files);
    await this.tilesetValidator.validate(files.modelPath);
    const tileset = await this.tilesetReader.readTileset(files.modelPath);
    const modelPolygon = this.tilesetReader.calculateModelPolygon(tileset, files.modelPath);

    const productData = await this.productReader.read(files.product.shp);
    this.tilesetValidator.validateProductTilesVersion(productData.tilesVersion, tileset, files.modelPath);
    this.validator.validateFootprint(productData.footprint, modelPolygon);
    await this.validator.validateAgainstServices(payload, productData);

    return { relativePaths: files.relativePaths, productData };
  }

  private toJobRecordMetadata(ingestionPayload: Ingestion3DPayload, productData: ProductShapefileRow): JobRecordMetadata {
    return {
      ...pickFields(ingestionPayload, payloadFields),
      ...pickFields(productData, productShapefileFields),
    };
  }
}

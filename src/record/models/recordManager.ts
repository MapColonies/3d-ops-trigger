import { randomUUID } from 'node:crypto';
import type { Logger } from '@map-colonies/js-logger';
import { inject, injectable } from 'tsyringe';
import { StatusCodes } from 'http-status-codes';
import { AppError, payloadFields, pickFields, productShapefileFields, productStatusSchema } from '@map-colonies/3d-shared';
import type { CatalogRecordResponse, Ingestion3DPayload, JobRecordMetadata, LogContext, ProductShapefileRow } from '@map-colonies/3d-shared';
import type { components } from '@openapi';
import { SERVICES } from '@common/constants';
import { ValidationManager } from '../../validator/validationManager';
import { FilesValidator } from '../../validator/filesValidator';
import { TilesetValidator } from '../../validator/tilesetValidator';
import { RecordValidator } from '../../validator/recordValidator';
import { ProductReader } from '../../extractor/productReader';
import { TilesetReader } from '../../extractor/tilesetReader';
import { JobnikClient } from '../../externalServices/jobnik/jobnikClient';
import { CatalogClient } from '../../externalServices/catalog/catalogClient';
import { JobMayHaveStartedError } from '../../externalServices/jobnik/errors';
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
    @inject(JobnikClient) private readonly jobnikClient: JobnikClient,
    @inject(RecordValidator) private readonly recordValidator: RecordValidator,
    @inject(CatalogClient) private readonly catalogClient: CatalogClient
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
      const rejection = this.toRejectedResponse(err);
      this.logger.info({ msg: 'ingestion request is not valid', logContext, payload, reason: rejection.message });
      return rejection;
    }

    this.logger.info({ msg: 'ingestion request is valid', logContext, payload });
    return { isValid: true };
  }

  public async checkDeletion(recordId: string): Promise<ValidationResponse> {
    const logContext = { ...this.logContext, function: this.checkDeletion.name };
    this.logger.info({ msg: 'checking whether the record can be deleted', logContext, recordId });

    try {
      await this.resolveDeletableRecord(recordId);
    } catch (err) {
      const rejection = this.toRejectedResponse(err);
      this.logger.info({ msg: 'the record cannot be deleted', logContext, recordId, reason: rejection.message });
      return rejection;
    }

    this.logger.info({ msg: 'the record can be deleted', logContext, recordId });
    return { isValid: true };
  }

  public async deleteRecord(recordId: string): Promise<JobResponse> {
    const logContext = { ...this.logContext, function: this.deleteRecord.name };
    this.logger.info({ msg: 'creating delete job', logContext, recordId });

    const record = await this.resolveDeletableRecord(recordId);

    const jobData = { recordId: record.id, productId: record.productId, productName: record.productName };
    try {
      await this.catalogClient.changeStatus(record.id, productStatusSchema.enum.BEING_DELETED);
      return await this.jobnikClient.createDeleteJob(jobData);
    } catch (err) {
      if (err instanceof JobMayHaveStartedError) {
        this.logger.error({ msg: 'the delete job may have started, the record stays BEING_DELETED', logContext, ...jobData, err });
        throw err;
      }
      this.logger.error({ msg: 'failed starting the deletion, reverting the record status', logContext, ...jobData, err });
      await this.revertBeingDeleted(record.id);
      throw err;
    }
  }

  public async updateMetadata(recordId: string, update: UpdatePayload): Promise<AckResponse> {
    const logContext = { ...this.logContext, function: this.updateMetadata.name };
    this.logger.info({ msg: 'updating record metadata', logContext, recordId, update });

    const recordUpdate = this.recordValidator.parseRecordUpdate(update);
    const record = await this.recordValidator.resolveRecord(recordId);
    this.recordValidator.validateNotBeingDeleted(record);
    await this.recordValidator.validateNotExtractable(record);
    await this.recordValidator.validateRecordUpdate(record, recordUpdate);

    await this.catalogClient.updateRecord(recordId, recordUpdate);
    this.logger.info({ msg: 'record metadata updated', logContext, recordId, fields: Object.keys(recordUpdate) });
    return { message: `metadata updated for record ${recordId}` };
  }

  public async updateStatus(recordId: string, payload: StatusPayload): Promise<AckResponse> {
    const logContext = { ...this.logContext, function: this.updateStatus.name };
    this.logger.info({ msg: 'updating record status', logContext, recordId, status: payload.status });

    const record = await this.recordValidator.resolveRecord(recordId);
    this.recordValidator.validateNotBeingDeleted(record);
    await this.recordValidator.validateNotExtractable(record);

    await this.catalogClient.changeStatus(recordId, productStatusSchema.enum[payload.status]);
    this.logger.info({ msg: 'record status updated', logContext, recordId, status: payload.status });
    return { message: `status ${payload.status} set for record ${recordId}` };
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

  private async resolveDeletableRecord(recordId: string): Promise<CatalogRecordResponse> {
    const record = await this.recordValidator.resolveRecord(recordId);
    this.recordValidator.validateDeletable(record);
    await this.recordValidator.validateNotExtractable(record);
    return record;
  }

  private toRejectedResponse(err: unknown): ValidationResponse {
    if (err instanceof AppError && err.status < StatusCodes.INTERNAL_SERVER_ERROR.valueOf()) {
      return { isValid: false, message: err.message };
    }
    throw err;
  }

  private async revertBeingDeleted(recordId: string): Promise<void> {
    const logContext = { ...this.logContext, function: this.revertBeingDeleted.name };
    try {
      await this.catalogClient.changeStatus(recordId, productStatusSchema.enum.UNPUBLISHED);
    } catch (err) {
      this.logger.error({ msg: 'failed reverting the record status, it stays BEING_DELETED', logContext, recordId, err });
    }
  }

  private toJobRecordMetadata(ingestionPayload: Ingestion3DPayload, productData: ProductShapefileRow): JobRecordMetadata {
    return {
      ...pickFields(ingestionPayload, payloadFields),
      ...pickFields(productData, productShapefileFields),
    };
  }
}

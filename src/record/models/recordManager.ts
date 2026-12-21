import { randomUUID } from 'node:crypto';
import type { Logger } from '@map-colonies/js-logger';
import { inject, injectable } from 'tsyringe';
import { StatusCodes } from 'http-status-codes';
import { AppError, payloadFields, pickFields, productShapefileFields, productStatusSchema } from '@map-colonies/3d-shared';
import type { Ingestion3DPayload, JobRecordMetadata, LogContext, ProductShapefileRow } from '@map-colonies/3d-shared';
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
import { JobNotAbortedError } from '../../externalServices/jobnik/errors';
import type { IngestionFiles } from '../../validator/interfaces';

interface ValidatedIngestion {
  ingestionPayload: Ingestion3DPayload;
  files: IngestionFiles;
  productData: ProductShapefileRow;
}

export type IngestionPayload = components['schemas']['ingestionPayload'];
export type UpdatePayload = components['schemas']['updatePayload'];
export type StatusPayload = components['schemas']['statusPayload'];
export type JobResponse = components['schemas']['jobResponse'];
export type AckResponse = components['schemas']['ackResponse'];
export type ValidationResponse = components['schemas']['validationResponse'];
export type JobStatusResponse = components['schemas']['jobStatusResponse'];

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

    const { ingestionPayload, files, productData } = await this.validateIngestion(payload);
    const metadata = this.toJobRecordMetadata(ingestionPayload, productData);

    return this.jobnikClient.createIngestionJob(recordId, files.relativePaths, metadata);
  }

  public async validateRecord(payload: IngestionPayload): Promise<ValidationResponse> {
    const logContext = { ...this.logContext, function: this.validateRecord.name };
    this.logger.info({ msg: 'validating ingestion request', logContext, payload });
    return this.toValidationResponse(async () => this.validateIngestion(payload));
  }

  public async canDeleteRecord(recordId: string): Promise<ValidationResponse> {
    const logContext = { ...this.logContext, function: this.canDeleteRecord.name };
    this.logger.info({ msg: 'checking whether the record can be deleted', logContext, recordId });
    return this.toValidationResponse(async () => this.recordValidator.validateDeletable(await this.recordValidator.resolveRecord(recordId)));
  }

  public async deleteRecord(recordId: string): Promise<JobResponse> {
    const logContext = { ...this.logContext, function: this.deleteRecord.name };
    this.logger.info({ msg: 'creating delete job', logContext, recordId });

    const record = await this.recordValidator.resolveRecord(recordId);
    this.recordValidator.validateDeletable(record);

    const jobData = { recordId, productId: record.productId, productName: record.productName };
    await this.catalogClient.changeStatus(recordId, productStatusSchema.enum.BEING_DELETED);
    try {
      return await this.jobnikClient.createDeleteJob(jobData);
    } catch (err) {
      if (err instanceof JobNotAbortedError) {
        this.logger.error({ msg: 'the delete job could not be aborted, the record stays BEING_DELETED', logContext, ...jobData, err });
        throw err;
      }
      this.logger.error({ msg: 'failed creating the delete job, reverting the record status', logContext, ...jobData, err });
      await this.revertBeingDeleted(recordId);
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

  private async validateIngestion(payload: IngestionPayload): Promise<ValidatedIngestion> {
    const ingestionPayload = this.validator.parseIngestionPayload(payload);
    const files = this.filesValidator.resolveIngestionFiles(ingestionPayload);
    await this.filesValidator.validateIngestionFiles(files);
    await this.tilesetValidator.validate(files.modelPath);
    const tileset = await this.tilesetReader.readTileset(files.modelPath);
    const modelPolygon = this.tilesetReader.calculateModelPolygon(tileset, files.modelPath);

    const productData = await this.productReader.read(files.product.shp);
    this.tilesetValidator.validateProductTilesVersion(productData.tilesVersion, tileset, files.modelPath);
    this.validator.validateFootprint(productData.footprint, modelPolygon);
    await this.validator.validateAgainstServices(ingestionPayload, productData);

    return { ingestionPayload, files, productData };
  }

  private async toValidationResponse(validate: () => Promise<unknown>): Promise<ValidationResponse> {
    try {
      await validate();
      return { isValid: true };
    } catch (err) {
      if (err instanceof AppError && err.status < StatusCodes.INTERNAL_SERVER_ERROR.valueOf()) {
        return { isValid: false, message: err.message };
      }
      throw err;
    }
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

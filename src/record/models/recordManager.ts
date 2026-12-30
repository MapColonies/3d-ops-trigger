import { randomUUID } from 'node:crypto';
import type { Logger } from '@map-colonies/js-logger';
import { inject, injectable } from 'tsyringe';
import { payloadFields, pickFields, productShapefileFields } from '@map-colonies/3d-shared';
import type { Ingestion3DPayload, JobRecordMetadata, LogContext, ProductShapefileRow } from '@map-colonies/3d-shared';
import type { components } from '@openapi';
import { SERVICES } from '@common/constants';
import { ValidationManager } from '../../validator/validationManager';
import { FilesValidator } from '../../validator/filesValidator';
import { TilesetValidator } from '../../validator/tilesetValidator';
import { ProductReader } from '../../extractor/productReader';
import { TilesetReader } from '../../extractor/tilesetReader';
import { JobnikClient } from '../../externalServices/jobnik/jobnikClient';

export type IngestionPayload = components['schemas']['ingestionPayload'];
export type UpdatePayload = components['schemas']['updatePayload'];
export type StatusPayload = components['schemas']['statusPayload'];
export type ProductResponse = components['schemas']['productResponse'];
export type JobResponse = components['schemas']['jobResponse'];
export type AckResponse = components['schemas']['ackResponse'];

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
    const files = this.filesValidator.resolveIngestionFiles(ingestionPayload);
    await this.filesValidator.validateIngestionFiles(files);
    await this.tilesetValidator.validate(files.modelPath);
    const tileset = await this.tilesetReader.readTileset(files.modelPath);
    const modelPolygon = this.tilesetReader.calculateModelPolygon(tileset, files.modelPath);

    const productData = await this.productReader.read(files.product.shp);
    this.tilesetValidator.validateProductTilesVersion(productData.tilesVersion, tileset, files.modelPath);
    this.validator.validateFootprint(productData.footprint, modelPolygon);
    await this.validator.validateAgainstServices(ingestionPayload, productData);

    const metadata = this.toJobRecordMetadata(ingestionPayload, productData);

    return this.jobnikClient.createIngestionJob(recordId, files.relativePaths, metadata);
  }

  public async getProduct(productShapefilePath: string): Promise<ProductResponse> {
    const logContext = { ...this.logContext, function: this.getProduct.name };
    this.logger.info({ msg: 'reading product data', logContext, productShapefilePath });

    const files = this.filesValidator.resolveProductFiles(productShapefilePath);
    await this.filesValidator.validateProductFiles(files);
    const product = await this.productReader.read(files.shp);

    this.logger.info({
      msg: 'product data was read',
      logContext,
      productShapefilePath,
      productId: product.productId,
      productName: product.productName,
    });
    return product;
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

  private toJobRecordMetadata(ingestionPayload: Ingestion3DPayload, productData: ProductShapefileRow): JobRecordMetadata {
    return {
      ...pickFields(ingestionPayload, payloadFields),
      ...pickFields(productData, productShapefileFields),
    };
  }
}

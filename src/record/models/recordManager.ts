import { randomUUID } from 'node:crypto';
import type { Logger } from '@map-colonies/js-logger';
import { inject, injectable } from 'tsyringe';
import type { LogContext } from '@map-colonies/3d-shared';
import type { components } from '@openapi';
import { SERVICES } from '@common/constants';
import { ValidationManager } from '../../validator/validationManager';
import { FilesValidator } from '../../validator/filesValidator';
import { TilesetValidator } from '../../validator/tilesetValidator';
import { MetadataExtractor } from '../../extractor/metadataExtractor';
import { ProductReader } from '../../extractor/productReader';
import { TilesetReader } from '../../extractor/tilesetReader';
import { JobnikClient } from '../../externalServices/jobnik/jobnikClient';
import { toRecordMetadata, toRegion } from './recordMetadata';

export type IngestionPayload = components['schemas']['ingestionPayload'];
export type UpdatePayload = components['schemas']['updatePayload'];
export type StatusPayload = components['schemas']['statusPayload'];
export type JobResponse = components['schemas']['jobResponse'];
export type AckResponse = components['schemas']['ackResponse'];

@injectable()
export class RecordManager {
  private readonly logContext: LogContext;

  public constructor(
    @inject(SERVICES.LOGGER) private readonly logger: Logger,
    @inject(ValidationManager) private readonly validator: ValidationManager,
    @inject(FilesValidator) private readonly filesValidator: FilesValidator,
    @inject(MetadataExtractor) private readonly metadataExtractor: MetadataExtractor,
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
    this.logger.info({ msg: 'creating ingestion job', logContext, modelPath: payload.modelPath });
    this.validator.validateModelFormatEnabled(payload.modelPath);
    const files = await this.filesValidator.validateIngestionFiles(payload);
    await this.tilesetValidator.validate(files.modelPath);
    const tileset = await this.tilesetReader.readTileset(files.modelPath);
    this.tilesetValidator.validateAssetVersion(tileset, files.modelPath);

    const modelPolygon = this.tilesetReader.calculateModelPolygon(tileset, files.modelPath);

    const [footprint, metadata] = await Promise.all([this.productReader.read(files.product.shp), this.metadataExtractor.extract(files)]);

    this.validator.validateFootprint(footprint, modelPolygon);
    await this.validator.validateIngestion(payload, metadata);

    return this.jobnikClient.createIngestionJob({
      recordId: randomUUID(),
      productId: metadata.productId,
      productName: metadata.productName,
      modelPath: files.relativePaths.modelPath,
      metadataShapefilePath: files.relativePaths.metadataShapefilePath,
      metadata: toRecordMetadata(metadata, payload),
      footprint,
      region: toRegion(metadata, payload),
    });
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
}

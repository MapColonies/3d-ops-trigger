import type { Logger } from '@map-colonies/js-logger';
import { StatusCodes } from 'http-status-codes';
import { inject, injectable } from 'tsyringe';
import { z } from 'zod';
import {
  AppError,
  Layer3DProductTypes,
  classificationSchema,
  descriptionSchema,
  keywordsSchema,
  productNameSchema,
  productStatusSchema,
  productSubTypeSchema,
  regionSchema,
  type CatalogRecordResponse,
  type LogContext,
} from '@map-colonies/3d-shared';
import { SERVICES } from '@common/constants';
import type { ConfigType } from '@common/config';
import { CatalogClient } from '../externalServices/catalog/catalogClient';
import { ExtractableClient } from '../externalServices/extractable/extractableClient';
import type { RecordUpdate } from '../externalServices/catalog/interfaces';
import { ValidationManager } from './validationManager';
import {
  ERROR_DELETE_PRODUCT_TYPE,
  ERROR_DELETE_STATUS,
  ERROR_RECORD_BEING_DELETED,
  ERROR_RECORD_EXTRACTABLE,
  ERROR_RECORD_NOT_FOUND,
  ERROR_UPDATE_EMPTY,
  ERROR_UPDATE_PRODUCT_NAME_UNIQUE,
} from './constants';

const recordUpdateSchema = z
  .object({
    productName: productNameSchema,
    productSubType: productSubTypeSchema,
    description: descriptionSchema,
    keywords: keywordsSchema,
    classification: classificationSchema,
    region: regionSchema,
  })
  .partial()
  .strict();

const UNDELETABLE_PRODUCT_TYPE: string = Layer3DProductTypes.QUANTIZED_MESH_DTM_BEST;

@injectable()
export class RecordValidator {
  private readonly logContext: LogContext;
  private readonly extractableEnabled: boolean;

  public constructor(
    @inject(SERVICES.CONFIG) config: ConfigType,
    @inject(SERVICES.LOGGER) private readonly logger: Logger,
    @inject(CatalogClient) private readonly catalogClient: CatalogClient,
    @inject(ExtractableClient) private readonly extractableClient: ExtractableClient,
    @inject(ValidationManager) private readonly validationManager: ValidationManager
  ) {
    this.extractableEnabled = config.get('externalServices.extractableEnabled');
    this.logContext = {
      fileName: __filename,
      class: RecordValidator.name,
    };
  }

  public async resolveRecord(recordId: string): Promise<CatalogRecordResponse> {
    const logContext = { ...this.logContext, function: this.resolveRecord.name };
    const record = await this.catalogClient.getRecord(recordId);
    if (record === undefined) {
      this.logger.error({ msg: ERROR_RECORD_NOT_FOUND, logContext, recordId });
      throw new AppError('notFound', StatusCodes.NOT_FOUND, ERROR_RECORD_NOT_FOUND, true);
    }
    return record;
  }

  public parseRecordUpdate(update: Record<string, unknown>): RecordUpdate {
    const logContext = { ...this.logContext, function: this.parseRecordUpdate.name };
    const parsed = recordUpdateSchema.safeParse(update);
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
      this.logger.error({ msg: 'record update schema validation failed', logContext, issues: message });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, message, true);
    }
    if (Object.keys(parsed.data).length === 0) {
      this.logger.error({ msg: ERROR_UPDATE_EMPTY, logContext });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, ERROR_UPDATE_EMPTY, true);
    }
    return parsed.data;
  }

  public validateNotBeingDeleted(record: CatalogRecordResponse): boolean {
    const logContext = { ...this.logContext, function: this.validateNotBeingDeleted.name };
    if (record.productStatus === productStatusSchema.enum.BEING_DELETED) {
      this.logger.error({ msg: ERROR_RECORD_BEING_DELETED, logContext, recordId: record.id });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, ERROR_RECORD_BEING_DELETED, true);
    }
    return true;
  }

  public async validateNotExtractable(record: CatalogRecordResponse): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.validateNotExtractable.name };
    if (!this.extractableEnabled) {
      this.logger.debug({ msg: 'extractable-management check is disabled', logContext, recordId: record.id });
      return true;
    }
    if (await this.extractableClient.isRecordExtractable(record.productName)) {
      this.logger.error({ msg: ERROR_RECORD_EXTRACTABLE, logContext, recordId: record.id, productName: record.productName });
      throw new AppError('conflict', StatusCodes.CONFLICT, ERROR_RECORD_EXTRACTABLE, true);
    }
    return true;
  }

  public async validateRecordUpdate(record: CatalogRecordResponse, update: RecordUpdate): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.validateRecordUpdate.name };
    this.logger.info({ msg: 'validating the record update', logContext, recordId: record.id, fields: Object.keys(update) });

    const results = await Promise.allSettled([
      update.classification === undefined ? true : this.validationManager.validateClassification(update.classification),
      update.region === undefined ? true : this.validationManager.validateRegion(update.region),
      update.productName === undefined ? true : this.validateProductNameUnique(update.productName, record.id),
    ]);
    const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failure) {
      throw failure.reason as Error;
    }
    return true;
  }

  public validateDeletable(record: CatalogRecordResponse): boolean {
    const logContext = { ...this.logContext, function: this.validateDeletable.name };
    if (record.productType === UNDELETABLE_PRODUCT_TYPE) {
      this.logger.error({ msg: ERROR_DELETE_PRODUCT_TYPE, logContext, recordId: record.id, productType: record.productType });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, ERROR_DELETE_PRODUCT_TYPE, true);
    }
    if (record.productStatus !== productStatusSchema.enum.UNPUBLISHED) {
      this.logger.error({ msg: ERROR_DELETE_STATUS, logContext, recordId: record.id, productStatus: record.productStatus });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, ERROR_DELETE_STATUS, true);
    }
    return true;
  }

  private async validateProductNameUnique(productName: string, recordId: string): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.validateProductNameUnique.name };
    const records = await this.catalogClient.findRecords({ productName });
    const others = records.filter((existing) => existing.id !== recordId);
    if (others.length > 0) {
      this.logger.error({
        msg: ERROR_UPDATE_PRODUCT_NAME_UNIQUE,
        logContext,
        recordId,
        productName,
        existingRecordIds: others.map((existing) => existing.id),
      });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, ERROR_UPDATE_PRODUCT_NAME_UNIQUE, true);
    }
    return true;
  }
}

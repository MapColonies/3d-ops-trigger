import type { Logger } from '@map-colonies/js-logger';
import { StatusCodes } from 'http-status-codes';
import { inject, injectable } from 'tsyringe';
import { ingestion3DPayloadSchema, AppError, type Ingestion3DPayload, type LogContext, type ProductShapefileRow } from '@map-colonies/3d-shared';
import type { ZodError, ZodType, ZodTypeDef } from 'zod';
import { area, feature, featureCollection, intersect, union } from '@turf/turf';
import type { MultiPolygon, Polygon } from 'geojson';
import { SERVICES } from '@common/constants';
import type { ConfigType } from '@common/config';
import { ERROR_FOOTPRINT_COVERAGE_FAILED, ERROR_FOOTPRINT_FAR_FROM_MODEL } from '../extractor/constants';
import { LookupTablesClient } from '../externalServices/lookupTables/lookupTablesClient';
import { CatalogClient } from '../externalServices/catalog/catalogClient';
import { JobnikClient } from '../externalServices/jobnik/jobnikClient';
import type { ProductIdentity } from '../externalServices/jobnik/interfaces';
import { validationPayloadSchema, type ParsedValidationPayload } from './schemas';

const FULL_COVERAGE_PERCENT = 100;
const COVERAGE_DECIMALS = 2;

export const ERROR_METADATA_PRODUCT_NAME_UNIQUE = 'product name is not unique!';
export const ERROR_METADATA_PRODUCT_ID_UNIQUE = 'product id is not unique!';
export const ERROR_JOB_IN_FLIGHT = 'an ingestion job for this product is already in progress';

@injectable()
export class ValidationManager {
  private readonly logContext: LogContext;
  private readonly intersectionPercentageLimit: number;

  public constructor(
    @inject(SERVICES.CONFIG) config: ConfigType,
    @inject(SERVICES.LOGGER) private readonly logger: Logger,
    @inject(LookupTablesClient) private readonly lookupTablesClient: LookupTablesClient,
    @inject(CatalogClient) private readonly catalogClient: CatalogClient,
    @inject(JobnikClient) private readonly jobnikClient: JobnikClient
  ) {
    this.intersectionPercentageLimit = config.get('validation.intersectionPercentageLimit');
    this.logContext = {
      fileName: __filename,
      class: ValidationManager.name,
    };
  }

  public parseIngestionPayload(payload: Record<string, unknown>): Ingestion3DPayload {
    return this.parsePayload(ingestion3DPayloadSchema, payload);
  }

  public parseValidationPayload(payload: Record<string, unknown>): ParsedValidationPayload {
    return this.parsePayload(validationPayloadSchema, payload);
  }

  public async validateAgainstServices(payload: ParsedValidationPayload, product: ProductShapefileRow): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.validateAgainstServices.name };
    this.logger.info({ msg: 'validating the ingestion against lookup-tables, catalog and Jobnik', logContext });

    const validations: Promise<unknown>[] = [];
    if (payload.classification !== undefined) {
      validations.push(this.validateClassification(payload.classification));
    }
    if (payload.region !== undefined) {
      validations.push(this.validateRegion(payload.region));
    }
    validations.push(
      this.validateProductIdUnique(product.productId),
      this.validateProductNameUnique(product.productName),
      this.validateNoInFlightJob(product)
    );

    const results = await Promise.allSettled(validations);
    const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failure) {
      throw failure.reason as Error;
    }
    return true;
  }

  public validateFootprint(footprint: Polygon | MultiPolygon, modelPolygon: Polygon): boolean {
    const logContext = { ...this.logContext, function: this.validateFootprint.name };
    const coverage = this.calculateCoverage(footprint, modelPolygon);
    this.logger.debug({
      msg: 'footprint coverage of the model',
      logContext,
      coverage,
      intersectionPercentageLimit: this.intersectionPercentageLimit,
    });

    if (coverage === null) {
      this.logger.error({ msg: ERROR_FOOTPRINT_FAR_FROM_MODEL, logContext, footprint, modelPolygon });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, ERROR_FOOTPRINT_FAR_FROM_MODEL, true);
    }
    if (coverage < this.intersectionPercentageLimit) {
      const message = `footprint coverage of the model is ${coverage}%, the minimum required coverage is ${this.intersectionPercentageLimit}%`;
      this.logger.error({
        msg: message,
        logContext,
        coverage,
        intersectionPercentageLimit: this.intersectionPercentageLimit,
        footprint,
        modelPolygon,
      });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, message, true);
    }
    return true;
  }

  public async validateClassification(classification: string): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.validateClassification.name };
    const classifications = await this.lookupTablesClient.getClassifications();
    this.logger.debug({ msg: 'classification validation', logContext, classifications });

    if (!classifications.includes(classification)) {
      this.logger.error({ msg: 'classification is not in lookup table', logContext, classification, classifications });
      throw new AppError(
        'badRequest',
        StatusCodes.BAD_REQUEST,
        `classification is not a valid value. Optional values: ${classifications.join()}`,
        true
      );
    }
    return true;
  }

  public async validateRegion(region: string[]): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.validateRegion.name };
    const countries = await this.lookupTablesClient.getCountries();
    const invalidRegions = region.filter((value) => !countries.includes(value));
    this.logger.debug({ msg: 'region validation', logContext, region, invalidRegions });

    if (invalidRegions.length > 0) {
      this.logger.error({ msg: 'region values are not in countries lookup table', logContext, invalidRegions, countries });
      throw new AppError(
        'badRequest',
        StatusCodes.BAD_REQUEST,
        `region contains invalid values: ${invalidRegions.join()}. Optional values: ${countries.join()}`,
        true
      );
    }
    return true;
  }

  public async validateNoInFlightJob(product: ProductIdentity): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.validateNoInFlightJob.name };
    if (await this.jobnikClient.hasInFlightIngestionJob(product)) {
      this.logger.error({ msg: ERROR_JOB_IN_FLIGHT, logContext, productId: product.productId, productName: product.productName });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, ERROR_JOB_IN_FLIGHT, true);
    }
    return true;
  }

  private parsePayload<Payload>(schema: ZodType<Payload, ZodTypeDef, unknown>, payload: Record<string, unknown>): Payload {
    const logContext = { ...this.logContext, function: this.parsePayload.name };
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      const message = this.formatIssues(parsed.error);
      this.logger.error({ msg: 'metadata schema validation failed', logContext, issues: message });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, message, true);
    }
    return parsed.data;
  }

  private calculateCoverage(footprint: Polygon | MultiPolygon, modelPolygon: Polygon): number | null {
    const logContext = { ...this.logContext, function: this.calculateCoverage.name };
    try {
      const shapes = featureCollection([feature(footprint), feature(modelPolygon)]);
      if (intersect(shapes) === null) {
        return null;
      }

      const combined = union(shapes);
      const combinedArea = combined === null ? 0 : area(combined);
      const coverage = combinedArea === 0 ? 0 : (FULL_COVERAGE_PERCENT * area(footprint)) / combinedArea;

      return Number(coverage.toFixed(COVERAGE_DECIMALS));
    } catch (err) {
      this.logger.error({ msg: ERROR_FOOTPRINT_COVERAGE_FAILED, logContext, err });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, ERROR_FOOTPRINT_COVERAGE_FAILED, true);
    }
  }

  private formatIssues(error: ZodError): string {
    return error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
  }

  private async validateProductIdUnique(productId: string): Promise<void> {
    const logContext = { ...this.logContext, function: this.validateProductIdUnique.name };
    const records = await this.catalogClient.findRecords({ productId });
    this.logger.debug({ msg: 'product id uniqueness validation', logContext, productId, matches: records.length });

    if (records.length > 0) {
      this.logger.error({
        msg: 'product id already exists in catalog',
        logContext,
        productId,
        existingRecordIds: records.map((record) => record.id),
      });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, ERROR_METADATA_PRODUCT_ID_UNIQUE, true);
    }
  }

  private async validateProductNameUnique(productName: string): Promise<void> {
    const logContext = { ...this.logContext, function: this.validateProductNameUnique.name };
    const records = await this.catalogClient.findRecords({ productName });
    this.logger.debug({ msg: 'product name uniqueness validation', logContext, productName, matches: records.length });

    if (records.length > 0) {
      this.logger.error({
        msg: 'product name already exists in catalog',
        logContext,
        productName,
        existingRecordIds: records.map((record) => record.id),
      });
      throw new AppError('badRequest', StatusCodes.BAD_REQUEST, ERROR_METADATA_PRODUCT_NAME_UNIQUE, true);
    }
  }
}

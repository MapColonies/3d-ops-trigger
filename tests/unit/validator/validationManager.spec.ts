import { jsLogger } from '@map-colonies/js-logger';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { StatusCodes } from 'http-status-codes';
import { AppError, type Ingestion3DPayload, type ProductShapefileRow } from '@map-colonies/3d-shared';
import { bboxPolygon } from '@turf/turf';
import type { FindRecordsPayload } from '@src/externalServices/catalog/interfaces';
import {
  ValidationManager,
  ERROR_JOB_IN_FLIGHT,
  ERROR_METADATA_PRODUCT_ID_UNIQUE,
  ERROR_METADATA_PRODUCT_NAME_UNIQUE,
} from '@src/validator/validationManager';
import type { LookupTablesClient } from '@src/externalServices/lookupTables/lookupTablesClient';
import type { CatalogClient } from '@src/externalServices/catalog/catalogClient';
import type { JobnikClient } from '@src/externalServices/jobnik/jobnikClient';
import type { ConfigType } from '@src/common/config';
import { ERROR_FOOTPRINT_COVERAGE_FAILED, ERROR_FOOTPRINT_FAR_FROM_MODEL } from '@src/extractor/constants';
import { buildValidPayload, buildProductRow } from '@tests/helpers/metadata';

const lookupStub = {
  getClassifications: vi.fn().mockResolvedValue(['4']),
  getCountries: vi.fn().mockResolvedValue(['France', 'USA']),
} as unknown as LookupTablesClient;

const product = buildProductRow();
const INTERSECTION_PERCENTAGE_LIMIT = 10;
const config = { get: vi.fn(() => INTERSECTION_PERCENTAGE_LIMIT) } as unknown as ConfigType;
const modelPolygon = bboxPolygon([2.33, 48.85, 2.35, 48.87]).geometry;

describe('ValidationManager', function () {
  let validator: ValidationManager;
  let catalogStub: CatalogClient;
  let findRecords: ReturnType<typeof vi.fn<(payload: FindRecordsPayload) => Promise<unknown[]>>>;
  let hasInFlightIngestionJob: ReturnType<typeof vi.fn>;

  const create = async (): Promise<ValidationManager> =>
    new ValidationManager(config, await jsLogger({ enabled: false }), lookupStub, catalogStub, {
      hasInFlightIngestionJob,
    } as unknown as JobnikClient);

  beforeEach(async function () {
    findRecords = vi.fn<(payload: FindRecordsPayload) => Promise<unknown[]>>().mockResolvedValue([]);
    hasInFlightIngestionJob = vi.fn().mockResolvedValue(false);
    catalogStub = { findRecords } as unknown as CatalogClient;
    validator = await create();
  });

  async function parseAndValidate(payload: Record<string, unknown>, identity: ProductShapefileRow): Promise<Ingestion3DPayload> {
    const ingestionPayload = validator.parseIngestionPayload(payload);
    await validator.validateAgainstServices(ingestionPayload, identity);
    return ingestionPayload;
  }

  it('should return true when the request and the product are valid', async function () {
    await expect(validator.validateAgainstServices(validator.parseIngestionPayload(buildValidPayload()), product)).resolves.toBe(true);
  });

  it('should throw 409 when an ingestion job for the product is already in progress', async function () {
    hasInFlightIngestionJob.mockResolvedValue(true);

    await expect(parseAndValidate(buildValidPayload(), product)).rejects.toMatchObject({
      status: StatusCodes.CONFLICT,
      message: ERROR_JOB_IN_FLIGHT,
    });
    expect(hasInFlightIngestionJob).toHaveBeenCalledWith(product);
  });

  it('should pass fully valid form fields and a unique product', async function () {
    await expect(parseAndValidate(buildValidPayload(), product)).resolves.toMatchObject({ classification: '4', region: ['France'] });
  });

  describe('parseValidationPayload', function () {
    const { modelPath, productShapefilePath, metadataShapefilePath } = buildValidPayload();
    const pathsOnly = { modelPath, productShapefilePath, metadataShapefilePath };

    it('should accept only the paths and check only the product against the services', async function () {
      const payload = validator.parseValidationPayload(pathsOnly);

      await expect(validator.validateAgainstServices(payload, product)).resolves.toBe(true);
      expect(payload).toEqual(pathsOnly);
      expect(findRecords).toHaveBeenCalledWith({ productId: product.productId });
      expect(findRecords).toHaveBeenCalledWith({ productName: product.productName });
      expect(hasInFlightIngestionJob).toHaveBeenCalledWith(product);
    });

    it.each(['modelPath', 'productShapefilePath', 'metadataShapefilePath'])('should throw 400 when %s is missing', function (field) {
      expect(() => validator.parseValidationPayload({ ...pathsOnly, [field]: undefined })).toThrow(`${field}: Required`);
    });

    it.each([
      { field: 'classification', value: '99', message: 'classification is not a valid value. Optional values: 4' },
      { field: 'region', value: ['Atlantis'], message: 'region contains invalid values: Atlantis. Optional values: France,USA' },
    ])('should still check $field when it is sent', async function ({ field, value, message }) {
      const payload = validator.parseValidationPayload({ ...pathsOnly, [field]: value });

      await expect(validator.validateAgainstServices(payload, product)).rejects.toThrow(message);
    });
  });

  it('should throw 400 when a required form field is missing', async function () {
    const metadata = buildValidPayload();
    delete metadata.classification;

    await expect(parseAndValidate(metadata, product)).rejects.toThrow(AppError);
  });

  it('should throw 400 for an invalid productType', async function () {
    const metadata = { ...buildValidPayload(), productType: 'NOT_A_3D_TYPE' };

    let thrown: unknown;
    try {
      await parseAndValidate(metadata, product);
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(AppError);
    expect((thrown as AppError).status).toBe(StatusCodes.BAD_REQUEST);
  });

  it('should throw 400 when the classification is not in the lookup table', async function () {
    const metadata = { ...buildValidPayload(), classification: 'not-a-real-classification' };

    await expect(parseAndValidate(metadata, product)).rejects.toThrow(AppError);
  });

  it('should throw 400 listing the regions that are not in the countries lookup table', async function () {
    const metadata = { ...buildValidPayload(), region: ['France', 'Atlantis', 'Mordor'] };

    await expect(parseAndValidate(metadata, product)).rejects.toThrow('region contains invalid values: Atlantis,Mordor');
  });

  it('should throw 409 when the product id already exists in the catalog', async function () {
    findRecords.mockImplementation(async (payload) =>
      Promise.resolve(payload.productId !== undefined ? [{ id: 'existing', productId: product.productId }] : [])
    );

    await expect(parseAndValidate(buildValidPayload(), product)).rejects.toMatchObject({
      status: StatusCodes.CONFLICT,
      message: ERROR_METADATA_PRODUCT_ID_UNIQUE,
    });
  });

  it('should throw 409 when the product name already exists in the catalog', async function () {
    findRecords.mockImplementation(async (payload) =>
      Promise.resolve(payload.productName !== undefined ? [{ id: 'existing', productName: 'paris' }] : [])
    );

    await expect(parseAndValidate(buildValidPayload(), product)).rejects.toMatchObject({
      status: StatusCodes.CONFLICT,
      message: ERROR_METADATA_PRODUCT_NAME_UNIQUE,
    });
  });

  it('should check the product id and name of the Product shapefile and parse the request', async function () {
    const request = await parseAndValidate({ ...buildValidPayload(), region: [' France '] }, product);

    expect(request.region).toEqual(['France']);
    expect(findRecords).toHaveBeenCalledWith({ productName: product.productName });
    expect(hasInFlightIngestionJob).toHaveBeenCalledWith(product);
  });

  it('should query the catalog by product id and by product name', async function () {
    await parseAndValidate(buildValidPayload(), product);

    expect(findRecords).toHaveBeenCalledWith({ productId: product.productId });
    expect(findRecords).toHaveBeenCalledWith({ productName: 'paris' });
  });

  describe('validateFootprint', function () {
    it.each([
      ['equal to the model', [2.33, 48.85, 2.35, 48.87]],
      ['covering a part of the model', [2.33, 48.85, 2.34, 48.87]],
      ['bigger than the model', [2.32, 48.84, 2.36, 48.88]],
    ])('should accept a footprint %s', function (_case, box) {
      expect(validator.validateFootprint(bboxPolygon(box as [number, number, number, number]).geometry, modelPolygon)).toBe(true);
    });

    it('should accept a multipolygon footprint', function () {
      const footprint = { type: 'MultiPolygon' as const, coordinates: [bboxPolygon([2.33, 48.85, 2.35, 48.87]).geometry.coordinates] };

      expect(() => validator.validateFootprint(footprint, modelPolygon)).not.toThrow();
    });

    it('should throw 400 when the footprint does not intersect the model', function () {
      const footprint = bboxPolygon([10, 10, 10.01, 10.01]).geometry;

      expect(() => validator.validateFootprint(footprint, modelPolygon)).toThrow(ERROR_FOOTPRINT_FAR_FROM_MODEL);
    });

    it('should throw 400 when the footprint coverage of the model is below the limit', function () {
      const footprint = bboxPolygon([2.33, 48.85, 2.332, 48.852]).geometry;

      expect(() => validator.validateFootprint(footprint, modelPolygon)).toThrow(
        `footprint coverage of the model is 1%, the minimum required coverage is ${INTERSECTION_PERCENTAGE_LIMIT}%`
      );
    });

    it('should throw 400 when the coverage cannot be calculated', function () {
      const footprint = {
        type: 'Polygon' as const,
        coordinates: [
          [
            [Number.NaN, 48.85],
            [2.34, 48.86],
            [2.34, 48.85],
            [Number.NaN, 48.85],
          ],
        ],
      };

      expect(() => validator.validateFootprint(footprint, modelPolygon)).toThrow(ERROR_FOOTPRINT_COVERAGE_FAILED);
    });
  });
});

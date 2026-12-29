import { jsLogger } from '@map-colonies/js-logger';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { StatusCodes } from 'http-status-codes';
import type { CatalogRecordResponse } from '@map-colonies/3d-shared';
import { RecordValidator } from '@src/validator/recordValidator';
import type { ConfigType } from '@src/common/config';
import type { ExtractableClient } from '@src/externalServices/extractable/extractableClient';
import type { CatalogClient } from '@src/externalServices/catalog/catalogClient';
import { ERROR_METADATA_PRODUCT_NAME_UNIQUE, type ValidationManager } from '@src/validator/validationManager';
import {
  ERROR_DELETE_PRODUCT_TYPE,
  ERROR_DELETE_STATUS,
  ERROR_RECORD_BEING_DELETED,
  ERROR_RECORD_EXTRACTABLE,
  ERROR_RECORD_NOT_FOUND,
  ERROR_UPDATE_EMPTY,
} from '@src/validator/constants';

const buildRecord = (overrides: Partial<CatalogRecordResponse> = {}): CatalogRecordResponse =>
  ({
    id: 'rec-1',
    productId: 'P_1',
    productName: 'paris',
    productStatus: 'UNPUBLISHED',
    productType: '3DPhotoRealistic',
    ...overrides,
  }) as CatalogRecordResponse;

describe('RecordValidator', function () {
  let validator: RecordValidator;
  let catalogClient: { getRecord: ReturnType<typeof vi.fn>; findRecords: ReturnType<typeof vi.fn> };
  let extractableClient: { isRecordExtractable: ReturnType<typeof vi.fn> };
  let validationManager: {
    validateClassification: ReturnType<typeof vi.fn>;
    validateRegion: ReturnType<typeof vi.fn>;
    validateNoInFlightJob: ReturnType<typeof vi.fn>;
  };

  const create = async (extractableEnabled = true): Promise<RecordValidator> =>
    new RecordValidator(
      { get: vi.fn().mockReturnValue(extractableEnabled) } as unknown as ConfigType,
      await jsLogger({ enabled: false }),
      catalogClient as unknown as CatalogClient,
      extractableClient as unknown as ExtractableClient,
      validationManager as unknown as ValidationManager
    );

  beforeEach(async function () {
    catalogClient = { getRecord: vi.fn().mockResolvedValue(buildRecord()), findRecords: vi.fn().mockResolvedValue([]) };
    extractableClient = { isRecordExtractable: vi.fn().mockResolvedValue(false) };
    validationManager = {
      validateClassification: vi.fn().mockResolvedValue(true),
      validateRegion: vi.fn().mockResolvedValue(true),
      validateNoInFlightJob: vi.fn().mockResolvedValue(true),
    };
    validator = await create();
  });

  describe('resolveRecord', function () {
    it('should return the catalog record', async function () {
      await expect(validator.resolveRecord('rec-1')).resolves.toEqual(buildRecord());
    });

    it('should throw 404 when the record does not exist', async function () {
      catalogClient.getRecord.mockResolvedValue(undefined);

      await expect(validator.resolveRecord('rec-1')).rejects.toMatchObject({ status: StatusCodes.NOT_FOUND, message: ERROR_RECORD_NOT_FOUND });
    });
  });

  describe('parseRecordUpdate', function () {
    it('should return the update fields', function () {
      expect(validator.parseRecordUpdate({ productName: 'paris-2', region: ['France'] })).toEqual({ productName: 'paris-2', region: ['France'] });
    });

    it('should throw 400 for a field that cannot be updated', function () {
      expect(() => validator.parseRecordUpdate({ productId: 'other' })).toThrow(expect.objectContaining({ status: StatusCodes.BAD_REQUEST }));
    });

    it('should throw 400 for an empty update', function () {
      expect(() => validator.parseRecordUpdate({})).toThrow(ERROR_UPDATE_EMPTY);
    });
  });

  describe('validateNotBeingDeleted', function () {
    it('should accept a record that is not being deleted', function () {
      expect(validator.validateNotBeingDeleted(buildRecord({ productStatus: 'PUBLISHED' } as Partial<CatalogRecordResponse>))).toBe(true);
    });

    it('should throw 400 for a record that is being deleted', function () {
      expect(() => validator.validateNotBeingDeleted(buildRecord({ productStatus: 'BEING_DELETED' } as Partial<CatalogRecordResponse>))).toThrow(
        ERROR_RECORD_BEING_DELETED
      );
    });
  });

  describe('validateNotExtractable', function () {
    it('should accept a record that extractable-management does not hold', async function () {
      await expect(validator.validateNotExtractable(buildRecord())).resolves.toBe(true);
      expect(extractableClient.isRecordExtractable).toHaveBeenCalledWith('paris');
    });

    it('should throw 409 for a record that extractable-management holds', async function () {
      extractableClient.isRecordExtractable.mockResolvedValue(true);

      await expect(validator.validateNotExtractable(buildRecord())).rejects.toMatchObject({
        status: StatusCodes.CONFLICT,
        message: ERROR_RECORD_EXTRACTABLE,
      });
    });

    it('should skip the check when extractable-management is disabled', async function () {
      extractableClient.isRecordExtractable.mockResolvedValue(true);
      const disabled = await create(false);

      await expect(disabled.validateNotExtractable(buildRecord())).resolves.toBe(true);
      expect(extractableClient.isRecordExtractable).not.toHaveBeenCalled();
    });
  });

  describe('validateRecordUpdate', function () {
    it('should check only the fields in the update', async function () {
      await expect(validator.validateRecordUpdate(buildRecord(), { description: 'x' })).resolves.toBe(true);
      expect(validationManager.validateClassification).not.toHaveBeenCalled();
      expect(validationManager.validateRegion).not.toHaveBeenCalled();
      expect(catalogClient.findRecords).not.toHaveBeenCalled();
      expect(validationManager.validateNoInFlightJob).not.toHaveBeenCalled();
    });

    it('should check the classification and the region against the lookup tables', async function () {
      await validator.validateRecordUpdate(buildRecord(), { classification: '4', region: ['France'] });

      expect(validationManager.validateClassification).toHaveBeenCalledWith('4');
      expect(validationManager.validateRegion).toHaveBeenCalledWith(['France']);
    });

    it('should accept the record keeping its own product name', async function () {
      catalogClient.findRecords.mockResolvedValue([buildRecord()]);

      await expect(validator.validateRecordUpdate(buildRecord(), { productName: 'paris' })).resolves.toBe(true);
    });

    it('should throw 409 when another record has the product name', async function () {
      catalogClient.findRecords.mockResolvedValue([buildRecord({ id: 'rec-2' })]);

      await expect(validator.validateRecordUpdate(buildRecord(), { productName: 'paris' })).rejects.toMatchObject({
        status: StatusCodes.CONFLICT,
        message: ERROR_METADATA_PRODUCT_NAME_UNIQUE,
      });
    });

    it('should throw when a running ingestion job has the new product name', async function () {
      validationManager.validateNoInFlightJob.mockRejectedValue(new Error('job in progress'));

      await expect(validator.validateRecordUpdate(buildRecord(), { productName: 'paris-2' })).rejects.toThrow('job in progress');
      expect(validationManager.validateNoInFlightJob).toHaveBeenCalledWith({ productId: 'P_1', productName: 'paris-2' });
    });

    it('should throw the lookup-table error', async function () {
      validationManager.validateRegion.mockRejectedValue(new Error('invalid region'));

      await expect(validator.validateRecordUpdate(buildRecord(), { region: ['Mars'] })).rejects.toThrow('invalid region');
    });
  });

  describe('validateDeletable', function () {
    it('should accept an UNPUBLISHED record', function () {
      expect(validator.validateDeletable(buildRecord())).toBe(true);
    });

    it.each(['PUBLISHED', 'BEING_DELETED'])('should throw 400 for a %s record', function (productStatus) {
      expect(() => validator.validateDeletable(buildRecord({ productStatus } as Partial<CatalogRecordResponse>))).toThrow(ERROR_DELETE_STATUS);
    });

    it('should throw 400 for a QuantizedMeshDTMBest record', function () {
      expect(() => validator.validateDeletable(buildRecord({ productType: 'QuantizedMeshDTMBest' }))).toThrow(ERROR_DELETE_PRODUCT_TYPE);
    });
  });
});

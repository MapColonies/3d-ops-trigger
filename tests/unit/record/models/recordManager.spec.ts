import { jsLogger } from '@map-colonies/js-logger';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AppError } from '@map-colonies/3d-shared';
import { StatusCodes } from 'http-status-codes';
import { RecordManager, type IngestionPayload, type ValidationPayload } from '@src/record/models/recordManager';
import type { ValidationManager } from '@src/validator/validationManager';
import type { FilesValidator } from '@src/validator/filesValidator';
import type { ProductReader } from '@src/extractor/productReader';
import type { TilesetReader } from '@src/extractor/tilesetReader';
import type { TilesetValidator } from '@src/validator/tilesetValidator';
import type { JobnikClient } from '@src/externalServices/jobnik/jobnikClient';
import type { RecordValidator } from '@src/validator/recordValidator';
import { JobMayHaveStartedError } from '@src/externalServices/jobnik/errors';
import type { CatalogClient } from '@src/externalServices/catalog/catalogClient';

describe('RecordManager', function () {
  let manager: RecordManager;
  let validator: {
    parseIngestionPayload: ReturnType<typeof vi.fn>;
    parseValidationPayload: ReturnType<typeof vi.fn>;
    validateAgainstServices: ReturnType<typeof vi.fn>;
    validateFootprint: ReturnType<typeof vi.fn>;
  };
  let jobnikClient: { createIngestionJob: ReturnType<typeof vi.fn>; createDeleteJob: ReturnType<typeof vi.fn> };
  let recordValidator: {
    resolveRecord: ReturnType<typeof vi.fn>;
    parseRecordUpdate: ReturnType<typeof vi.fn>;
    validateNotBeingDeleted: ReturnType<typeof vi.fn>;
    validateNotExtractable: ReturnType<typeof vi.fn>;
    validateRecordUpdate: ReturnType<typeof vi.fn>;
    validateDeletable: ReturnType<typeof vi.fn>;
  };
  let catalogClient: { updateRecord: ReturnType<typeof vi.fn>; changeStatus: ReturnType<typeof vi.fn> };
  let filesValidator: { resolveIngestionFiles: ReturnType<typeof vi.fn>; validateIngestionFiles: ReturnType<typeof vi.fn> };
  let productReader: { read: ReturnType<typeof vi.fn> };
  let tilesetReader: { readTileset: ReturnType<typeof vi.fn>; calculateModelPolygon: ReturnType<typeof vi.fn> };
  let tilesetValidator: {
    validate: ReturnType<typeof vi.fn>;
    validateProductTilesVersion: ReturnType<typeof vi.fn>;
  };

  const files = {
    modelPath: '/models/paris/data/tileset.json',
    product: { shp: '/models/paris/shape/Product.shp' },
    metadata: {},
    relativePaths: { modelPath: 'paris/data/tileset.json', metadataShapefilePath: 'paris/shape/ShapeMetadata.shp' },
  };
  const product = {
    productId: 'p-1',
    productName: 'paris',
    srsId: '4326',
    srsName: 'WGS84GEO',
    producerName: 'ACME',
    tilesVersion: '1.1',
    imagingTimeBeginUTC: '2025-07-06T00:00:00.000Z',
    imagingTimeEndUTC: '2025-07-08T00:00:00.000Z',
  };
  const jobResponse = { jobId: 'job-1', status: 'PENDING' };
  const footprint = { type: 'Polygon', coordinates: [[[2.33, 48.85]]] };
  const modelPolygon = { type: 'Polygon', coordinates: [[[2.34, 48.86]]] };
  const tileset = { asset: { version: '1.0' } };
  const record = { id: 'rec-1', productId: 'p-1', productName: 'paris', productStatus: 'UNPUBLISHED', productType: '3DPhotoRealistic' };

  beforeEach(async function () {
    validator = {
      parseIngestionPayload: vi.fn((payload: unknown) => payload),
      parseValidationPayload: vi.fn((payload: unknown) => payload),
      validateAgainstServices: vi.fn().mockResolvedValue(true),
      validateFootprint: vi.fn().mockReturnValue(true),
    };
    jobnikClient = { createIngestionJob: vi.fn().mockResolvedValue(jobResponse), createDeleteJob: vi.fn().mockResolvedValue(jobResponse) };
    recordValidator = {
      resolveRecord: vi.fn().mockResolvedValue(record),
      parseRecordUpdate: vi.fn((update: unknown) => update),
      validateNotBeingDeleted: vi.fn().mockReturnValue(true),
      validateNotExtractable: vi.fn().mockResolvedValue(true),
      validateRecordUpdate: vi.fn().mockResolvedValue(true),
      validateDeletable: vi.fn().mockReturnValue(true),
    };
    catalogClient = { updateRecord: vi.fn().mockResolvedValue(undefined), changeStatus: vi.fn().mockResolvedValue(undefined) };
    filesValidator = { resolveIngestionFiles: vi.fn().mockReturnValue(files), validateIngestionFiles: vi.fn().mockResolvedValue(true) };
    productReader = { read: vi.fn().mockResolvedValue({ ...product, footprint }) };
    tilesetReader = { readTileset: vi.fn().mockResolvedValue(tileset), calculateModelPolygon: vi.fn().mockReturnValue(modelPolygon) };
    tilesetValidator = {
      validate: vi.fn().mockResolvedValue(true),
      validateProductTilesVersion: vi.fn().mockReturnValue(true),
    };
    manager = new RecordManager(
      await jsLogger({ enabled: false }),
      validator as unknown as ValidationManager,
      filesValidator as unknown as FilesValidator,
      productReader as unknown as ProductReader,
      tilesetReader as unknown as TilesetReader,
      tilesetValidator as unknown as TilesetValidator,
      jobnikClient as unknown as JobnikClient,
      recordValidator as unknown as RecordValidator,
      catalogClient as unknown as CatalogClient
    );
  });

  describe('createIngestion', function () {
    it('should create the ingestion job and return its id and status', async function () {
      const payload: IngestionPayload = {
        modelPath: 'paris/data/tileset.json',
        productShapefilePath: 'paris/shape/Product.shp',
        metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
        productType: '3DPhotoRealistic',
        classification: '4',
        region: ['France'],
        keywords: 'paris',
      };

      const result = await manager.createIngestion(payload);

      expect(result).toEqual(jobResponse);
      expect(jobnikClient.createIngestionJob).toHaveBeenCalledWith(
        expect.stringMatching(/^[0-9a-f-]{36}$/),
        files.relativePaths,
        expect.objectContaining({
          productId: 'p-1',
          productType: '3DPhotoRealistic',
          classification: '4',
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'ACME',
          keywords: 'paris',
          imagingTimeBeginUTC: '2025-07-06T00:00:00.000Z',
          imagingTimeEndUTC: '2025-07-08T00:00:00.000Z',
          footprint,
          tilesVersion: '1.1',
          region: ['France'],
        })
      );
      expect(filesValidator.resolveIngestionFiles).toHaveBeenCalledWith(payload);
      expect(filesValidator.validateIngestionFiles).toHaveBeenCalledWith(files);
      expect(productReader.read).toHaveBeenCalledWith(files.product.shp);
      expect(tilesetValidator.validate).toHaveBeenCalledWith(files.modelPath);
      expect(tilesetReader.readTileset).toHaveBeenCalledExactlyOnceWith(files.modelPath);
      expect(tilesetValidator.validateProductTilesVersion).toHaveBeenCalledWith('1.1', tileset, files.modelPath);
      expect(tilesetReader.calculateModelPolygon).toHaveBeenCalledWith(tileset, files.modelPath);
      expect(validator.validateFootprint).toHaveBeenCalledWith(footprint, modelPolygon);
      expect(validator.parseIngestionPayload).toHaveBeenCalledWith(payload);
      expect(validator.validateAgainstServices).toHaveBeenCalledWith(payload, { ...product, footprint });
    });

    it('should build the job record from the request as the parser returns it', async function () {
      const payload: IngestionPayload = {
        modelPath: 'paris/data/tileset.json',
        productShapefilePath: 'paris/shape/Product.shp',
        metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
        productType: '3DPhotoRealistic',
        classification: '4',
        region: ['France'],
      };
      validator.parseIngestionPayload.mockReturnValue({ ...payload, keywords: 'parsed' });

      await manager.createIngestion(payload);

      expect(jobnikClient.createIngestionJob).toHaveBeenCalledWith(
        expect.any(String),
        files.relativePaths,
        expect.objectContaining({ keywords: 'parsed' })
      );
    });

    it('should reject when the product shapefile is invalid', async function () {
      productReader.read.mockRejectedValue(new Error('invalid product'));

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          region: ['France'],
        })
      ).rejects.toThrow('invalid product');
      expect(validator.validateAgainstServices).not.toHaveBeenCalled();
    });

    it('should reject when the tileset is invalid before reading the product', async function () {
      tilesetReader.calculateModelPolygon.mockImplementation(() => {
        throw new Error('invalid tileset');
      });

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          region: ['France'],
        })
      ).rejects.toThrow('invalid tileset');
      expect(productReader.read).not.toHaveBeenCalled();
      expect(validator.validateFootprint).not.toHaveBeenCalled();
      expect(validator.validateAgainstServices).not.toHaveBeenCalled();
    });

    it('should reject when the footprint does not cover the model', async function () {
      validator.validateFootprint.mockImplementation(() => {
        throw new Error('low coverage');
      });

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          region: ['France'],
        })
      ).rejects.toThrow('low coverage');
      expect(validator.validateAgainstServices).not.toHaveBeenCalled();
    });

    it('should not create a job when the ingestion validation fails', async function () {
      validator.validateAgainstServices.mockRejectedValue(new Error('product id is not unique!'));

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          region: ['France'],
        })
      ).rejects.toThrow('product id is not unique!');
      expect(jobnikClient.createIngestionJob).not.toHaveBeenCalled();
    });

    it('should not read the tileset or the product when the files are invalid', async function () {
      filesValidator.validateIngestionFiles.mockRejectedValue(new Error('missing files'));

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          region: ['France'],
        })
      ).rejects.toThrow('missing files');
      expect(productReader.read).not.toHaveBeenCalled();
      expect(tilesetValidator.validate).not.toHaveBeenCalled();
      expect(tilesetReader.readTileset).not.toHaveBeenCalled();
    });

    it('should not read the model when the tileset validation fails', async function () {
      tilesetValidator.validate.mockRejectedValue(new Error('tileset validation failed'));

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          region: ['France'],
        })
      ).rejects.toThrow('tileset validation failed');
      expect(productReader.read).not.toHaveBeenCalled();
      expect(tilesetReader.readTileset).not.toHaveBeenCalled();
    });

    it('should not validate against the services when the Product tilesVer is not the tileset asset.version', async function () {
      tilesetValidator.validateProductTilesVersion.mockImplementation(() => {
        throw new Error('tiles version mismatch');
      });

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          region: ['France'],
        })
      ).rejects.toThrow('tiles version mismatch');
      expect(tilesetValidator.validateProductTilesVersion).toHaveBeenCalledWith('1.1', tileset, files.modelPath);
      expect(validator.validateAgainstServices).not.toHaveBeenCalled();
      expect(jobnikClient.createIngestionJob).not.toHaveBeenCalled();
    });
  });

  describe('checkIngestion', function () {
    const payload: ValidationPayload = {
      modelPath: 'paris/data/tileset.json',
      productShapefilePath: 'paris/shape/Product.shp',
      metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
    };

    it('should run the ingestion checks and return valid without creating a job', async function () {
      await expect(manager.checkIngestion(payload)).resolves.toEqual({ isValid: true });
      expect(validator.parseValidationPayload).toHaveBeenCalledWith(payload);
      expect(validator.parseIngestionPayload).not.toHaveBeenCalled();
      expect(filesValidator.validateIngestionFiles).toHaveBeenCalledWith(files);
      expect(tilesetValidator.validate).toHaveBeenCalledWith(files.modelPath);
      expect(tilesetValidator.validateProductTilesVersion).toHaveBeenCalledWith('1.1', tileset, files.modelPath);
      expect(validator.validateFootprint).toHaveBeenCalledWith(footprint, modelPolygon);
      expect(validator.validateAgainstServices).toHaveBeenCalledWith(payload, { ...product, footprint });
      expect(jobnikClient.createIngestionJob).not.toHaveBeenCalled();
    });

    it('should return the reason when a check rejects the request', async function () {
      validator.validateFootprint.mockImplementation(() => {
        throw new AppError('badRequest', StatusCodes.BAD_REQUEST, 'low coverage', true);
      });

      await expect(manager.checkIngestion(payload)).resolves.toEqual({ isValid: false, message: 'low coverage' });
    });

    it.each([
      ['a service fails', new AppError('catalog', StatusCodes.INTERNAL_SERVER_ERROR, 'catalog down', true)],
      ['the error is unexpected', new Error('boom')],
    ])('should throw when %s', async function (_, error) {
      validator.validateAgainstServices.mockRejectedValue(error);

      await expect(manager.checkIngestion(payload)).rejects.toThrow(error);
    });
  });

  describe('checkDeletion', function () {
    it('should return valid for a deletable record', async function () {
      await expect(manager.checkDeletion('rec-1')).resolves.toEqual({ isValid: true });
      expect(recordValidator.validateDeletable).toHaveBeenCalledWith(record);
      expect(recordValidator.validateNotExtractable).toHaveBeenCalledWith(record);
    });

    it('should return the reason when the record cannot be deleted', async function () {
      recordValidator.validateDeletable.mockImplementation(() => {
        throw new AppError('badRequest', StatusCodes.BAD_REQUEST, 'only an UNPUBLISHED record can be deleted', true);
      });

      await expect(manager.checkDeletion('rec-1')).resolves.toEqual({ isValid: false, message: 'only an UNPUBLISHED record can be deleted' });
    });

    it('should return the reason when extractable-management holds the record', async function () {
      recordValidator.validateNotExtractable.mockRejectedValue(new AppError('conflict', StatusCodes.CONFLICT, 'extractable', true));

      await expect(manager.checkDeletion('rec-1')).resolves.toEqual({ isValid: false, message: 'extractable' });
    });

    it('should throw when the catalog fails', async function () {
      recordValidator.resolveRecord.mockRejectedValue(new AppError('catalog', StatusCodes.INTERNAL_SERVER_ERROR, 'catalog down', true));

      await expect(manager.checkDeletion('rec-1')).rejects.toThrow('catalog down');
    });

    it('should return the reason when the record does not exist', async function () {
      recordValidator.resolveRecord.mockRejectedValue(new AppError('notFound', StatusCodes.NOT_FOUND, 'missing', true));

      await expect(manager.checkDeletion('rec-1')).resolves.toEqual({ isValid: false, message: 'missing' });
    });
  });

  describe('deleteRecord', function () {
    it('should set the record to BEING_DELETED and create the delete job', async function () {
      await expect(manager.deleteRecord('rec-1')).resolves.toEqual(jobResponse);
      expect(catalogClient.changeStatus).toHaveBeenCalledExactlyOnceWith('rec-1', 'BEING_DELETED');
      expect(jobnikClient.createDeleteJob).toHaveBeenCalledWith({ recordId: 'rec-1', productId: 'p-1', productName: 'paris' });
      expect(catalogClient.changeStatus.mock.invocationCallOrder[0]).toBeLessThan(jobnikClient.createDeleteJob.mock.invocationCallOrder[0] ?? 0);
    });

    it('should not change the status when the record cannot be deleted', async function () {
      recordValidator.validateDeletable.mockImplementation(() => {
        throw new Error('not deletable');
      });

      await expect(manager.deleteRecord('rec-1')).rejects.toThrow('not deletable');
      expect(catalogClient.changeStatus).not.toHaveBeenCalled();
      expect(jobnikClient.createDeleteJob).not.toHaveBeenCalled();
    });

    it('should not change the status of a record managed by extractable-management', async function () {
      recordValidator.validateNotExtractable.mockRejectedValue(new Error('extractable'));

      await expect(manager.deleteRecord('rec-1')).rejects.toThrow('extractable');
      expect(catalogClient.changeStatus).not.toHaveBeenCalled();
      expect(jobnikClient.createDeleteJob).not.toHaveBeenCalled();
    });

    it('should revert the record to UNPUBLISHED when the job cannot be created', async function () {
      jobnikClient.createDeleteJob.mockRejectedValue(new Error('jobnik down'));

      await expect(manager.deleteRecord('rec-1')).rejects.toThrow('jobnik down');
      expect(catalogClient.changeStatus).toHaveBeenLastCalledWith('rec-1', 'UNPUBLISHED');
    });

    it('should revert the record to UNPUBLISHED without creating a job when the status change fails', async function () {
      catalogClient.changeStatus.mockRejectedValueOnce(new Error('answer lost'));

      await expect(manager.deleteRecord('rec-1')).rejects.toThrow('answer lost');
      expect(catalogClient.changeStatus).toHaveBeenLastCalledWith('rec-1', 'UNPUBLISHED');
      expect(jobnikClient.createDeleteJob).not.toHaveBeenCalled();
    });

    it('should still throw the job error when the revert fails too', async function () {
      jobnikClient.createDeleteJob.mockRejectedValue(new Error('jobnik down'));
      catalogClient.changeStatus.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('catalog down'));

      await expect(manager.deleteRecord('rec-1')).rejects.toThrow('jobnik down');
    });

    it('should keep the record BEING_DELETED when the delete job may have started', async function () {
      jobnikClient.createDeleteJob.mockRejectedValue(new JobMayHaveStartedError('may have started'));

      await expect(manager.deleteRecord('rec-1')).rejects.toThrow('may have started');
      expect(catalogClient.changeStatus).toHaveBeenCalledExactlyOnceWith('rec-1', 'BEING_DELETED');
    });
  });

  describe('updateMetadata', function () {
    it('should validate the update and send it to the catalog', async function () {
      const result = await manager.updateMetadata('rec-1', { description: 'x' });

      expect(result.message).toContain('rec-1');
      expect(recordValidator.validateNotBeingDeleted).toHaveBeenCalledWith(record);
      expect(recordValidator.validateNotExtractable).toHaveBeenCalledWith(record);
      expect(recordValidator.validateRecordUpdate).toHaveBeenCalledWith(record, { description: 'x' });
      expect(catalogClient.updateRecord).toHaveBeenCalledWith('rec-1', { description: 'x' });
    });

    it('should not update a record managed by extractable-management', async function () {
      recordValidator.validateNotExtractable.mockRejectedValue(new Error('extractable'));

      await expect(manager.updateMetadata('rec-1', { description: 'x' })).rejects.toThrow('extractable');
      expect(catalogClient.updateRecord).not.toHaveBeenCalled();
    });

    it('should not read the record when the update is invalid', async function () {
      recordValidator.parseRecordUpdate.mockImplementation(() => {
        throw new Error('invalid update');
      });

      await expect(manager.updateMetadata('rec-1', { region: [] })).rejects.toThrow('invalid update');
      expect(recordValidator.resolveRecord).not.toHaveBeenCalled();
    });
  });

  describe('updateStatus', function () {
    it('should validate the record and change its status in the catalog', async function () {
      const result = await manager.updateStatus('rec-1', { status: 'PUBLISHED' });

      expect(result.message).toContain('PUBLISHED');
      expect(recordValidator.validateNotBeingDeleted).toHaveBeenCalledWith(record);
      expect(recordValidator.validateNotExtractable).toHaveBeenCalledWith(record);
      expect(catalogClient.changeStatus).toHaveBeenCalledWith('rec-1', 'PUBLISHED');
    });

    it('should not change the status of a record that is being deleted', async function () {
      recordValidator.validateNotBeingDeleted.mockImplementation(() => {
        throw new Error('being deleted');
      });

      await expect(manager.updateStatus('rec-1', { status: 'UNPUBLISHED' })).rejects.toThrow('being deleted');
      expect(catalogClient.changeStatus).not.toHaveBeenCalled();
    });
  });
});

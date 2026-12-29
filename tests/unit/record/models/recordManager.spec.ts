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

describe('RecordManager', function () {
  let manager: RecordManager;
  let validator: {
    parseIngestionPayload: ReturnType<typeof vi.fn>;
    parseValidationPayload: ReturnType<typeof vi.fn>;
    validateAgainstServices: ReturnType<typeof vi.fn>;
    validateFootprint: ReturnType<typeof vi.fn>;
  };
  let jobnikClient: { createIngestionJob: ReturnType<typeof vi.fn> };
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

  beforeEach(async function () {
    validator = {
      parseIngestionPayload: vi.fn((payload: unknown) => payload),
      parseValidationPayload: vi.fn((payload: unknown) => payload),
      validateAgainstServices: vi.fn().mockResolvedValue(true),
      validateFootprint: vi.fn().mockReturnValue(true),
    };
    jobnikClient = { createIngestionJob: vi.fn().mockResolvedValue(jobResponse) };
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
      jobnikClient as unknown as JobnikClient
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

  describe('deleteRecord', function () {
    it('should return a job response', function () {
      const result = manager.deleteRecord('rec-1');

      expect(result.jobId).toBeTypeOf('string');
      expect(result.status).toBeTypeOf('string');
    });
  });

  describe('updateMetadata', function () {
    it('should return an ack referencing the record id', function () {
      const result = manager.updateMetadata('rec-1', { description: 'x' });

      expect(result.message).toContain('rec-1');
    });
  });

  describe('updateStatus', function () {
    it('should return an ack referencing the requested status', function () {
      const result = manager.updateStatus('rec-1', { status: 'PUBLISHED' });

      expect(result.message).toContain('PUBLISHED');
    });
  });
});

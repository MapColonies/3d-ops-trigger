import { jsLogger } from '@map-colonies/js-logger';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { RecordManager, type IngestionPayload } from '@src/record/models/recordManager';
import type { ValidationManager } from '@src/validator/validationManager';
import type { FilesValidator } from '@src/validator/filesValidator';
import type { MetadataExtractor } from '@src/extractor/metadataExtractor';
import type { ProductReader } from '@src/extractor/productReader';
import type { TilesetReader } from '@src/extractor/tilesetReader';
import type { TilesetValidator } from '@src/validator/tilesetValidator';
import type { JobnikClient } from '@src/externalServices/jobnik/jobnikClient';

describe('RecordManager', function () {
  let manager: RecordManager;
  let validator: {
    validateIngestion: ReturnType<typeof vi.fn>;
    validateFootprint: ReturnType<typeof vi.fn>;
    validateModelFormatEnabled: ReturnType<typeof vi.fn>;
  };
  let jobnikClient: { createIngestionJob: ReturnType<typeof vi.fn> };
  let filesValidator: { validateIngestionFiles: ReturnType<typeof vi.fn> };
  let metadataExtractor: { extract: ReturnType<typeof vi.fn> };
  let productReader: { read: ReturnType<typeof vi.fn> };
  let tilesetReader: { readTileset: ReturnType<typeof vi.fn>; calculateModelPolygon: ReturnType<typeof vi.fn> };
  let tilesetValidator: { validate: ReturnType<typeof vi.fn>; validateAssetVersion: ReturnType<typeof vi.fn> };

  const files = {
    modelPath: '/models/paris/data/tileset.json',
    product: { shp: '/models/paris/shape/Product.shp' },
    metadata: {},
    relativePaths: { modelPath: 'paris/data/tileset.json', metadataShapefilePath: 'paris/shape/ShapeMetadata.shp' },
  };
  const extracted = {
    productId: 'p-1',
    productName: 'paris',
    countries: ['France', 'Germany'],
    partId: 3,
    imagingTimeBeginUTC: '2025-07-06T00:00:00.000Z',
    imagingTimeEndUTC: '2025-07-08T00:00:00.000Z',
  };
  const jobResponse = { jobId: 'job-1', status: 'PENDING' };
  const footprint = { type: 'Polygon', coordinates: [[[2.33, 48.85]]] };
  const modelPolygon = { type: 'Polygon', coordinates: [[[2.34, 48.86]]] };
  const tileset = { asset: { version: '1.0' } };

  beforeEach(async function () {
    validator = {
      validateIngestion: vi.fn(async (request: unknown) => Promise.resolve(request)),
      validateFootprint: vi.fn(),
      validateModelFormatEnabled: vi.fn(),
    };
    jobnikClient = { createIngestionJob: vi.fn().mockResolvedValue(jobResponse) };
    filesValidator = { validateIngestionFiles: vi.fn().mockResolvedValue(files) };
    metadataExtractor = { extract: vi.fn().mockResolvedValue(extracted) };
    productReader = { read: vi.fn().mockResolvedValue(footprint) };
    tilesetReader = { readTileset: vi.fn().mockResolvedValue(tileset), calculateModelPolygon: vi.fn().mockReturnValue(modelPolygon) };
    tilesetValidator = { validate: vi.fn().mockResolvedValue(undefined), validateAssetVersion: vi.fn().mockReturnValue('1.1') };
    manager = new RecordManager(
      await jsLogger({ enabled: false }),
      validator as unknown as ValidationManager,
      filesValidator as unknown as FilesValidator,
      metadataExtractor as unknown as MetadataExtractor,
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
        productName: 'paris',
        srsId: '4326',
        srsName: 'WGS84GEO',
        producerName: 'ACME',
        region: ['France'],
        keywords: 'paris',
      };

      const result = await manager.createIngestion(payload);

      expect(result).toEqual(jobResponse);
      expect(validator.validateModelFormatEnabled).toHaveBeenCalledWith(payload.modelPath);
      expect(jobnikClient.createIngestionJob).toHaveBeenCalledWith({
        recordId: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
        modelPath: 'paris/data/tileset.json',
        metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
        metadata: expect.objectContaining({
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
          region: ['France', 'Germany'],
        }) as unknown,
      });
      expect(filesValidator.validateIngestionFiles).toHaveBeenCalledWith(payload);
      expect(productReader.read).toHaveBeenCalledWith(files.product.shp);
      expect(metadataExtractor.extract).toHaveBeenCalledWith(files);
      expect(tilesetValidator.validate).toHaveBeenCalledWith(files.modelPath);
      expect(tilesetReader.readTileset).toHaveBeenCalledExactlyOnceWith(files.modelPath);
      expect(tilesetValidator.validateAssetVersion).toHaveBeenCalledWith(tileset, files.modelPath);
      expect(tilesetReader.calculateModelPolygon).toHaveBeenCalledWith(tileset, files.modelPath);
      expect(validator.validateFootprint).toHaveBeenCalledWith(footprint, modelPolygon);
      expect(validator.validateIngestion).toHaveBeenCalledWith(payload, extracted.productId);
    });

    it('should build the job record from the request as the validator returns it', async function () {
      const payload: IngestionPayload = {
        modelPath: 'paris/data/tileset.json',
        productShapefilePath: 'paris/shape/Product.shp',
        metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
        productType: '3DPhotoRealistic',
        classification: '4',
        productName: '  paris   center ',
        srsId: '4326',
        srsName: 'WGS84GEO',
        producerName: 'ACME',
        region: ['France'],
      };
      validator.validateIngestion.mockResolvedValue({ ...payload, productName: 'paris center' });

      await manager.createIngestion(payload);

      expect(jobnikClient.createIngestionJob).toHaveBeenCalledWith(
        expect.objectContaining({ metadata: expect.objectContaining({ productName: 'paris center' }) as unknown })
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
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'ACME',
          region: ['France'],
        })
      ).rejects.toThrow('invalid product');
      expect(validator.validateIngestion).not.toHaveBeenCalled();
    });

    it('should reject when the metadata shapefile is invalid', async function () {
      metadataExtractor.extract.mockRejectedValue(new Error('invalid metadata'));

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'ACME',
          region: ['France'],
        })
      ).rejects.toThrow('invalid metadata');
      expect(validator.validateIngestion).not.toHaveBeenCalled();
    });

    it('should reject when the tileset is invalid before reading the shapefiles', async function () {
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
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'ACME',
          region: ['France'],
        })
      ).rejects.toThrow('invalid tileset');
      expect(productReader.read).not.toHaveBeenCalled();
      expect(metadataExtractor.extract).not.toHaveBeenCalled();
      expect(validator.validateFootprint).not.toHaveBeenCalled();
      expect(validator.validateIngestion).not.toHaveBeenCalled();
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
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'ACME',
          region: ['France'],
        })
      ).rejects.toThrow('low coverage');
      expect(validator.validateIngestion).not.toHaveBeenCalled();
    });

    it('should not create a job when the ingestion validation fails', async function () {
      validator.validateIngestion.mockRejectedValue(new Error('product id is not unique!'));

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'ACME',
          region: ['France'],
        })
      ).rejects.toThrow('product id is not unique!');
      expect(jobnikClient.createIngestionJob).not.toHaveBeenCalled();
    });

    it('should reject a disabled model format before touching any file', async function () {
      validator.validateModelFormatEnabled.mockImplementation(() => {
        throw new Error('.3tz models are not supported in this environment');
      });

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/model.3tz',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'ACME',
          region: ['France'],
        })
      ).rejects.toThrow('.3tz models are not supported in this environment');
      expect(filesValidator.validateIngestionFiles).not.toHaveBeenCalled();
    });

    it('should not extract metadata when the files are invalid', async function () {
      filesValidator.validateIngestionFiles.mockRejectedValue(new Error('missing files'));

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'ACME',
          region: ['France'],
        })
      ).rejects.toThrow('missing files');
      expect(productReader.read).not.toHaveBeenCalled();
      expect(tilesetValidator.validate).not.toHaveBeenCalled();
      expect(tilesetReader.readTileset).not.toHaveBeenCalled();
      expect(metadataExtractor.extract).not.toHaveBeenCalled();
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
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'ACME',
          region: ['France'],
        })
      ).rejects.toThrow('tileset validation failed');
      expect(productReader.read).not.toHaveBeenCalled();
      expect(tilesetReader.readTileset).not.toHaveBeenCalled();
      expect(metadataExtractor.extract).not.toHaveBeenCalled();
    });

    it('should not calculate the model polygon or read the shapefiles when the asset.version is not supported', async function () {
      tilesetValidator.validateAssetVersion.mockImplementation(() => {
        throw new Error('asset.version not supported');
      });

      await expect(
        manager.createIngestion({
          modelPath: 'paris/data/tileset.json',
          productShapefilePath: 'paris/shape/Product.shp',
          metadataShapefilePath: 'paris/shape/ShapeMetadata.shp',
          productType: '3DPhotoRealistic',
          classification: '4',
          productName: 'paris',
          srsId: '4326',
          srsName: 'WGS84GEO',
          producerName: 'ACME',
          region: ['France'],
        })
      ).rejects.toThrow('asset.version not supported');
      expect(tilesetReader.calculateModelPolygon).not.toHaveBeenCalled();
      expect(productReader.read).not.toHaveBeenCalled();
      expect(metadataExtractor.extract).not.toHaveBeenCalled();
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

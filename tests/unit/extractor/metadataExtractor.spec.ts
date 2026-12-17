import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jsLogger } from '@map-colonies/js-logger';
import * as gdal from 'gdal-async';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { AppError } from '@map-colonies/3d-shared';
import { MetadataExtractor } from '@src/extractor/metadataExtractor';
import { ERROR_METADATA_NO_FEATURES } from '@src/extractor/constants';
import type { IngestionFiles, ShapefileFiles } from '@src/validator/interfaces';
import { createShapefile } from '@tests/helpers/shapefile';

const FIXTURE = join(__dirname, '../../fixtures/ingestion/paris');

const shapefile = (folder: string, name: string): ShapefileFiles => {
  const base = join(folder, 'shape', name);
  return { shp: `${base}.shp`, shx: `${base}.shx`, dbf: `${base}.dbf`, prj: `${base}.prj`, cpg: `${base}.cpg` };
};

const filesOf = (folder: string): IngestionFiles => ({
  modelPath: join(folder, 'data/tileset.json'),
  product: shapefile(folder, 'Product'),
  metadata: shapefile(folder, 'ShapeMetadata'),
  relativePaths: { modelPath: 'paris/data/tileset.json', metadataShapefilePath: 'paris/shape/ShapeMetadata.shp' },
});

describe('MetadataExtractor', function () {
  let extractor: MetadataExtractor;

  beforeEach(async function () {
    extractor = new MetadataExtractor(await jsLogger({ enabled: false }));
  });

  it('should extract the metadata from the first row of the fixture shapefile', async function () {
    const metadata = await extractor.extract(filesOf(FIXTURE), 'PRS');

    expect(metadata).toEqual({
      productId: 'PRS',
      productName: 'paris',
      producerName: 'IGNFR',
      productionTimeUTC: '2025-07-10T00:00:00.000Z',
      imagingTimeBeginUTC: '2025-07-06T00:00:00.000Z',
      imagingTimeEndUTC: '2025-07-08T00:00:00.000Z',
      minResolutionMeter: 0.5,
      maxResolutionMeter: 1,
      maxAbsoluteAccuracyCEP90: 2.5,
      maxAbsoluteAccuracyLEP90: 3,
      maxRelativeAccuracyCEP90: 1,
      maxRelativeAccuracyLEP90: 1.5,
      sensors: ['OTHER'],
      partId: 1,
      countries: ['France'],
      footprint: expect.objectContaining({ type: 'Polygon' }) as unknown,
    });
  });

  describe('with a corrupted shapefile', function () {
    let folder: string;

    beforeEach(async function () {
      folder = await mkdtemp(join(tmpdir(), 'ops-trigger-extract-'));
      await cp(FIXTURE, folder, { recursive: true });
    });

    afterEach(async function () {
      await rm(folder, { recursive: true, force: true });
    });

    it('should throw a 400 AppError naming the unreadable file', async function () {
      await writeFile(join(folder, 'shape/ShapeMetadata.shp'), 'garbage');

      const promise = extractor.extract(filesOf(folder), 'PRS');

      await expect(promise).rejects.toThrow(AppError);
      await expect(promise).rejects.toThrow('ShapeMetadata.shp: shapefile is corrupted or unreadable');
    });
  });

  it('should throw a 400 AppError when the metadata shapefile has no rows', async function () {
    const folder = await mkdtemp(join(tmpdir(), 'ops-trigger-empty-'));
    try {
      const empty = join(folder, 'ShapeMetadata.shp');
      createShapefile(empty, gdal.wkbPolygon, []);
      const files = filesOf(FIXTURE);

      const promise = extractor.extract({ ...files, metadata: { ...files.metadata, shp: empty } }, 'PRS');

      await expect(promise).rejects.toThrow(AppError);
      await expect(promise).rejects.toThrow(ERROR_METADATA_NO_FEATURES);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it('should throw a 400 AppError when the first row misses the mandatory attributes', async function () {
    const files = filesOf(FIXTURE);
    const promise = extractor.extract({ ...files, metadata: files.product }, 'PRS');

    await expect(promise).rejects.toThrow(AppError);
    await expect(promise).rejects.toThrow('ShapeMetadata row 1: id is mandatory');
  });

  it('should throw a 400 AppError when the first row belongs to another product', async function () {
    const promise = extractor.extract(filesOf(FIXTURE), 'OTHER');

    await expect(promise).rejects.toThrow(AppError);
    await expect(promise).rejects.toThrow('ShapeMetadata row 1: prodID must be OTHER, the prodID of the Product');
  });
});

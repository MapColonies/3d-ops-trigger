import { chmod, cp, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jsLogger } from '@map-colonies/js-logger';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { AppError, type Ingestion3DPayload } from '@map-colonies/3d-shared';
import type { ConfigType } from '@common/config';
import type { IngestionFiles } from '@src/validator/interfaces';
import {
  FilesValidator,
  ERROR_CPG_NOT_UTF8,
  ERROR_MODEL_FORMAT,
  ERROR_MODEL_NOT_IN_DATA,
  ERROR_PATH_OUTSIDE_BASE,
  ERROR_PRJ_NOT_WGS84,
  ERROR_SHAPEFILE_FORMAT,
  ERROR_SHAPEFILE_NOT_IN_SHAPE,
  ERROR_SHAPEFILES_DIFFERENT_FOLDERS,
} from '@src/validator/filesValidator';

const FIXTURE = join(__dirname, '../../fixtures/ingestion/paris');
const UTM_PRJ = 'PROJCS["WGS_1984_UTM_Zone_36N",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984"]]]';
const NTF_DATUM_PRJ =
  'GEOGCS["GCS_NTF",DATUM["D_NTF",SPHEROID["Clarke_1880_IGN",6378249.2,293.4660212936269]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
const OGC_WGS84_PRJ =
  'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]';

const SHARE_BASE_PATH = '\\\\domtest\\models';
const share = (relativePath: string): string => `${SHARE_BASE_PATH}\\${relativePath.replaceAll('/', '\\')}`;

const validPayload: Ingestion3DPayload = {
  modelPath: share('paris/data/tileset.json'),
  productShapefilePath: share('paris/shape/Product.shp'),
  metadataShapefilePath: share('paris/shape/ShapeMetadata.shp'),
  productType: '3DPhotoRealistic',
  classification: '4',
  region: ['France'],
};

describe('FilesValidator', function () {
  let pvPath: string;
  let validator: FilesValidator;

  beforeEach(async function () {
    pvPath = await mkdtemp(join(tmpdir(), 'ops-trigger-files-'));
    await cp(FIXTURE, join(pvPath, 'paris'), { recursive: true });
    const settings: Record<string, string> = { 'paths.basePath': SHARE_BASE_PATH, 'paths.pvPath': pvPath };
    const configStub = { get: (key: string): unknown => settings[key] } as unknown as ConfigType;
    validator = new FilesValidator(configStub, await jsLogger({ enabled: false }));
  });

  afterEach(async function () {
    await rm(pvPath, { recursive: true, force: true });
  });

  async function resolveAndValidate(payload: Parameters<FilesValidator['resolveIngestionFiles']>[0]): Promise<IngestionFiles> {
    const files = validator.resolveIngestionFiles(payload);
    await validator.validateIngestionFiles(files);
    return files;
  }

  it('should return true for valid ingestion files', async function () {
    await expect(validator.validateIngestionFiles(validator.resolveIngestionFiles(validPayload))).resolves.toBe(true);
  });

  it('should reject a path outside the base path while resolving, before any file is checked', function () {
    expect(() => validator.resolveIngestionFiles({ ...validPayload, modelPath: '\\\\other\\share\\paris\\data\\tileset.json' })).toThrow(
      `modelPath: ${ERROR_PATH_OUTSIDE_BASE}`
    );
  });

  it('should resolve all files for a valid tileset.json ingestion', async function () {
    const files = await resolveAndValidate(validPayload);

    expect(files.modelPath).toBe(join(pvPath, 'paris/data/tileset.json'));
    expect(files.product).toEqual({
      shp: join(pvPath, 'paris/shape/Product.shp'),
      shx: join(pvPath, 'paris/shape/Product.shx'),
      dbf: join(pvPath, 'paris/shape/Product.dbf'),
      prj: join(pvPath, 'paris/shape/Product.prj'),
      cpg: join(pvPath, 'paris/shape/Product.cpg'),
    });
    expect(files.metadata.dbf).toBe(join(pvPath, 'paris/shape/ShapeMetadata.dbf'));
    expect(files.relativePaths).toEqual({ modelPath: 'paris/data/tileset.json', metadataShapefilePath: 'paris/shape/ShapeMetadata.shp' });
  });

  it('should accept share paths written with forward slashes', async function () {
    const files = await resolveAndValidate({
      ...validPayload,
      modelPath: '//domtest/models/paris/data/tileset.json',
      productShapefilePath: '//domtest/models/paris/shape/Product.shp',
      metadataShapefilePath: '//domtest/models/paris/shape/ShapeMetadata.shp',
    });

    expect(files.modelPath).toBe(join(pvPath, 'paris/data/tileset.json'));
  });

  it('should reject a path that is not under the base path', async function () {
    await expect(resolveAndValidate({ ...validPayload, modelPath: '\\\\other\\share\\paris\\data\\tileset.json' })).rejects.toThrow(
      `modelPath: ${ERROR_PATH_OUTSIDE_BASE}`
    );
  });

  it('should accept a valid .3tz model', async function () {
    await expect(resolveAndValidate({ ...validPayload, modelPath: share('paris/data/model.3tz') })).resolves.toBeDefined();
  });

  it('should accept a tileset nested deeper inside the data folder', async function () {
    await cp(join(pvPath, 'paris/data/tileset.json'), join(pvPath, 'paris/data/tiles/tileset.json'), { recursive: true });

    await expect(resolveAndValidate({ ...validPayload, modelPath: share('paris/data/tiles/tileset.json') })).resolves.toBeDefined();
  });

  it.each([
    ['modelPath', { modelPath: share('../paris/data/tileset.json') }],
    ['productShapefilePath', { productShapefilePath: share('../../etc/Product.shp') }],
  ])('should reject a %s that escapes the base path', async function (field, override) {
    await expect(resolveAndValidate({ ...validPayload, ...override })).rejects.toThrow(`${field}: ${ERROR_PATH_OUTSIDE_BASE}`);
  });

  it.each([
    [ERROR_MODEL_FORMAT, { modelPath: share('paris/data/model.zip') }],
    [ERROR_MODEL_NOT_IN_DATA, { modelPath: share('paris/tileset.json') }],
    [ERROR_SHAPEFILE_FORMAT, { productShapefilePath: share('paris/shape/Product.dbf') }],
    [ERROR_SHAPEFILE_NOT_IN_SHAPE, { metadataShapefilePath: share('paris/data/ShapeMetadata.shp') }],
    [ERROR_SHAPEFILES_DIFFERENT_FOLDERS, { metadataShapefilePath: share('other/shape/ShapeMetadata.shp') }],
  ])('should reject an invalid layout: %s', async function (message, override) {
    await expect(resolveAndValidate({ ...validPayload, ...override })).rejects.toThrow(message);
  });

  it('should list every missing file, including shapefile sidecars', async function () {
    await rm(join(pvPath, 'paris/shape/Product.cpg'));
    await rm(join(pvPath, 'paris/shape/ShapeMetadata.shx'));

    const promise = resolveAndValidate({ ...validPayload, modelPath: share('paris/data/missing.json') });

    await expect(promise).rejects.toThrow(AppError);
    await expect(promise).rejects.toThrow('missing files: paris/data/missing.json, paris/shape/Product.cpg, paris/shape/ShapeMetadata.shx');
  });

  it('should reject a projected (non WGS84 geographic) .prj', async function () {
    await writeFile(join(pvPath, 'paris/shape/ShapeMetadata.prj'), UTM_PRJ);

    await expect(resolveAndValidate(validPayload)).rejects.toThrow(`ShapeMetadata.prj: ${ERROR_PRJ_NOT_WGS84}`);
  });

  it('should reject a geographic .prj on a non WGS84 datum even when it has a TOWGS84 clause', async function () {
    await writeFile(join(pvPath, 'paris/shape/Product.prj'), NTF_DATUM_PRJ);

    await expect(resolveAndValidate(validPayload)).rejects.toThrow(`Product.prj: ${ERROR_PRJ_NOT_WGS84}`);
  });

  it('should accept an OGC style WGS84 .prj', async function () {
    await writeFile(join(pvPath, 'paris/shape/Product.prj'), OGC_WGS84_PRJ);

    await expect(resolveAndValidate(validPayload)).resolves.toBeDefined();
  });

  it('should resolve upper case shapefile extensions with matching sidecars', async function () {
    const shapeFolder = join(pvPath, 'paris/shape');
    for (const file of await readdir(shapeFolder)) {
      const dot = file.lastIndexOf('.');
      await rename(join(shapeFolder, file), join(shapeFolder, `${file.slice(0, dot)}${file.slice(dot).toUpperCase()}`));
    }

    const files = await resolveAndValidate({
      ...validPayload,
      productShapefilePath: share('paris/shape/Product.SHP'),
      metadataShapefilePath: share('paris/shape/ShapeMetadata.SHP'),
    });

    expect(files.product.shp).toBe(join(pvPath, 'paris/shape/Product.SHP'));
    expect(files.product.cpg).toBe(join(pvPath, 'paris/shape/Product.CPG'));
  });

  it.skipIf(process.getuid?.() === 0)('should rethrow file system errors other than a missing file', async function () {
    const shapeFolder = join(pvPath, 'paris/shape');
    await chmod(shapeFolder, 0o000);

    try {
      await expect(resolveAndValidate(validPayload)).rejects.toMatchObject({ code: 'EACCES' });
    } finally {
      await chmod(shapeFolder, 0o755);
    }
  });

  it('should reject a non UTF-8 .cpg', async function () {
    await writeFile(join(pvPath, 'paris/shape/Product.cpg'), 'ISO-8859-1');

    await expect(resolveAndValidate(validPayload)).rejects.toThrow(`Product.cpg: ${ERROR_CPG_NOT_UTF8}`);
  });

  describe('product files', function () {
    it('should resolve and accept the product files without the model and the parts metadata', async function () {
      await rm(join(pvPath, 'paris/data'), { recursive: true });
      await rm(join(pvPath, 'paris/shape/ShapeMetadata.shp'));

      const files = validator.resolveProductFiles(share('paris/shape/Product.shp'));

      expect(files.shp).toBe(join(pvPath, 'paris/shape/Product.shp'));
      await expect(validator.validateProductFiles(files)).resolves.toBe(true);
    });

    it.each([
      ['is outside the base path', '\\\\other\\share\\paris\\shape\\Product.shp'],
      ['escapes the base path', share('../../etc/Product.shp')],
    ])('should reject a path that %s', function (_case, path) {
      expect(() => validator.resolveProductFiles(path)).toThrow(`productShapefilePath: ${ERROR_PATH_OUTSIDE_BASE}`);
    });

    it.each([
      [ERROR_SHAPEFILE_FORMAT, 'paris/shape/Product.dbf'],
      [ERROR_SHAPEFILE_NOT_IN_SHAPE, 'paris/data/Product.shp'],
      [
        'missing files: paris/shape/None.shp, paris/shape/None.shx, paris/shape/None.dbf, paris/shape/None.prj, paris/shape/None.cpg',
        'paris/shape/None.shp',
      ],
    ])('should reject with "%s"', async function (message, path) {
      await expect(validator.validateProductFiles(validator.resolveProductFiles(share(path)))).rejects.toThrow(message);
    });

    it.each([
      ['Product.prj', UTM_PRJ, ERROR_PRJ_NOT_WGS84],
      ['Product.cpg', 'ISO-8859-1', ERROR_CPG_NOT_UTF8],
    ])('should reject an invalid %s', async function (file, content, message) {
      await writeFile(join(pvPath, 'paris/shape', file), content);

      const files = validator.resolveProductFiles(share('paris/shape/Product.shp'));

      await expect(validator.validateProductFiles(files)).rejects.toThrow(`${file}: ${message}`);
    });
  });
});

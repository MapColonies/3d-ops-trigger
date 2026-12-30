import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, posix, relative, resolve, sep } from 'node:path';
import type { Logger } from '@map-colonies/js-logger';
import { StatusCodes } from 'http-status-codes';
import { inject, injectable } from 'tsyringe';
import { AppError, type Ingestion3DPayload, type LogContext } from '@map-colonies/3d-shared';
import { SERVICES } from '@common/constants';
import type { ConfigType } from '@common/config';
import type { IngestionFiles, ShapefileFiles } from './interfaces';

const VALID_CPG_ENCODINGS = ['UTF-8', 'UTF8'];
const WGS84_DATUM_PATTERN = /DATUM\[\s*"(D_)?WGS[\s_]?(19)?84"/i;

export const DATA_FOLDER = 'data';
export const SHAPE_FOLDER = 'shape';
export const SHAPEFILE_SIDECAR_EXTENSIONS = ['.shx', '.dbf', '.prj', '.cpg'] as const;

export const ERROR_PATH_OUTSIDE_BASE = "path isn't in the agreed folder (base path)";
export const ERROR_MODEL_FORMAT = 'modelPath must point to a tileset.json (.json) or a .3tz file';
export const ERROR_MODEL_NOT_IN_DATA = `modelPath must be inside the "${DATA_FOLDER}" folder, next to the "${SHAPE_FOLDER}" folder`;
export const ERROR_SHAPEFILE_FORMAT = 'shapefile paths must point to a .shp file';
export const ERROR_SHAPEFILE_NOT_IN_SHAPE = `shapefiles must be inside the "${SHAPE_FOLDER}" folder`;
export const ERROR_SHAPEFILES_DIFFERENT_FOLDERS = `productShapefilePath and metadataShapefilePath must be in the same "${SHAPE_FOLDER}" folder`;
export const ERROR_PRJ_NOT_WGS84 = 'projection (.prj) must be Geographic WGS84 (EPSG:4326)';
export const ERROR_CPG_NOT_UTF8 = 'encoding (.cpg) must be UTF-8';

@injectable()
export class FilesValidator {
  private readonly logContext: LogContext;
  private readonly basePath: string;
  private readonly pvPath: string;

  public constructor(
    @inject(SERVICES.CONFIG) private readonly config: ConfigType,
    @inject(SERVICES.LOGGER) private readonly logger: Logger
  ) {
    this.basePath = this.toPosix(this.config.get('paths.basePath')).replace(/\/+$/, '');
    this.pvPath = resolve(this.config.get('paths.pvPath'));
    this.logContext = {
      fileName: __filename,
      class: FilesValidator.name,
    };
  }

  public resolveIngestionFiles(payload: Ingestion3DPayload): IngestionFiles {
    const modelPath = this.toMountedPath(payload.modelPath, 'modelPath');
    const productShapefilePath = this.toMountedPath(payload.productShapefilePath, 'productShapefilePath');
    const metadataShapefilePath = this.toMountedPath(payload.metadataShapefilePath, 'metadataShapefilePath');

    return {
      modelPath,
      product: this.toShapefileFiles(productShapefilePath),
      metadata: this.toShapefileFiles(metadataShapefilePath),
      relativePaths: { modelPath: this.toRelativePath(modelPath), metadataShapefilePath: this.toRelativePath(metadataShapefilePath) },
    };
  }

  public async validateIngestionFiles(files: IngestionFiles): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.validateIngestionFiles.name };
    this.logger.info({ msg: 'ingestion files validation start', logContext, modelPath: files.relativePaths.modelPath });

    this.validateLayout(files.modelPath, files.product.shp, files.metadata.shp);
    await this.validateExistence([files.modelPath, ...this.shapefilePaths(files.product), ...this.shapefilePaths(files.metadata)]);

    await this.validateShapefileFormat(files.product);
    await this.validateShapefileFormat(files.metadata);

    this.logger.info({ msg: 'ingestion files are valid', logContext, modelPath: files.relativePaths.modelPath });
    return true;
  }

  public resolveProductFiles(productShapefilePath: string): ShapefileFiles {
    return this.toShapefileFiles(this.toMountedPath(productShapefilePath, 'productShapefilePath'));
  }

  public async validateProductFiles(files: ShapefileFiles): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.validateProductFiles.name };
    this.logger.info({ msg: 'product files validation start', logContext, productShapefilePath: this.toRelativePath(files.shp) });

    this.validateShapefileLocation(files.shp);
    await this.validateExistence(this.shapefilePaths(files));
    await this.validateShapefileFormat(files);

    this.logger.info({ msg: 'product files are valid', logContext, productShapefilePath: this.toRelativePath(files.shp) });
    return true;
  }

  private reject(logContext: LogContext, message: string, details: Record<string, unknown>): never {
    this.logger.error({ msg: message, logContext, ...details });
    throw new AppError('badRequest', StatusCodes.BAD_REQUEST, message, true);
  }

  private toPosix(path: string): string {
    return path.replaceAll('\\', '/');
  }

  private toMountedPath(sharePath: string, field: string): string {
    const logContext = { ...this.logContext, function: this.toMountedPath.name };
    const posixPath = this.toPosix(sharePath);
    const isUnderBasePath = posixPath.startsWith(`${this.basePath}/`);
    const mountedPath = resolve(join(this.pvPath, posixPath.slice(this.basePath.length)));

    if (!isUnderBasePath || !mountedPath.startsWith(this.pvPath + sep)) {
      this.reject(logContext, `${field}: ${ERROR_PATH_OUTSIDE_BASE}`, { path: sharePath, basePath: this.basePath });
    }
    return mountedPath;
  }

  private toRelativePath(mountedPath: string): string {
    return relative(this.pvPath, mountedPath).split(sep).join(posix.sep);
  }

  private validateLayout(modelPath: string, productShapefilePath: string, metadataShapefilePath: string): void {
    const logContext = { ...this.logContext, function: this.validateLayout.name };
    const modelExtension = extname(modelPath).toLowerCase();
    if (modelExtension !== '.json' && modelExtension !== '.3tz') {
      this.reject(logContext, ERROR_MODEL_FORMAT, { modelPath });
    }

    this.validateShapefileLocation(productShapefilePath);
    this.validateShapefileLocation(metadataShapefilePath);

    const shapeFolder = dirname(productShapefilePath);
    if (dirname(metadataShapefilePath) !== shapeFolder) {
      this.reject(logContext, ERROR_SHAPEFILES_DIFFERENT_FOLDERS, { productShapefilePath, metadataShapefilePath });
    }

    const dataFolder = join(dirname(shapeFolder), DATA_FOLDER);
    if (!modelPath.startsWith(dataFolder + sep)) {
      this.reject(logContext, ERROR_MODEL_NOT_IN_DATA, { modelPath, dataFolder });
    }
  }

  private validateShapefileLocation(shapefilePath: string): void {
    const logContext = { ...this.logContext, function: this.validateShapefileLocation.name };
    if (extname(shapefilePath).toLowerCase() !== '.shp') {
      this.reject(logContext, ERROR_SHAPEFILE_FORMAT, { shapefilePath });
    }
    if (basename(dirname(shapefilePath)) !== SHAPE_FOLDER) {
      this.reject(logContext, ERROR_SHAPEFILE_NOT_IN_SHAPE, { shapefilePath });
    }
  }

  private toShapefileFiles(shpPath: string): ShapefileFiles {
    const shpExtension = extname(shpPath);
    const base = shpPath.slice(0, -shpExtension.length);
    const isUpperCase = shpExtension === shpExtension.toUpperCase();
    const [shx, dbf, prj, cpg] = SHAPEFILE_SIDECAR_EXTENSIONS.map((extension) => `${base}${isUpperCase ? extension.toUpperCase() : extension}`) as [
      string,
      string,
      string,
      string,
    ];
    return { shp: shpPath, shx, dbf, prj, cpg };
  }

  private shapefilePaths(files: ShapefileFiles): string[] {
    return [files.shp, files.shx, files.dbf, files.prj, files.cpg];
  }

  private async validateExistence(paths: string[]): Promise<void> {
    const logContext = { ...this.logContext, function: this.validateExistence.name };
    const results = await Promise.all(paths.map(async (path) => ({ path, exists: await this.isFile(path) })));
    const missing = results.filter((result) => !result.exists).map((result) => result.path.slice(this.pvPath.length + 1));
    if (missing.length > 0) {
      this.reject(logContext, `missing files: ${missing.join(', ')}`, { missing });
    }
  }

  private async isFile(path: string): Promise<boolean> {
    try {
      return (await stat(path)).isFile();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      throw err;
    }
  }

  private async validateShapefileFormat(files: ShapefileFiles): Promise<void> {
    const logContext = { ...this.logContext, function: this.validateShapefileFormat.name };
    const prj = (await readFile(files.prj, 'utf-8')).trim();
    if (!prj.startsWith('GEOGCS') || !WGS84_DATUM_PATTERN.test(prj)) {
      this.reject(logContext, `${basename(files.prj)}: ${ERROR_PRJ_NOT_WGS84}`, { prj });
    }

    const cpg = (await readFile(files.cpg, 'utf-8')).trim().toUpperCase();
    if (!VALID_CPG_ENCODINGS.includes(cpg)) {
      this.reject(logContext, `${basename(files.cpg)}: ${ERROR_CPG_NOT_UTF8}`, { cpg });
    }
  }
}

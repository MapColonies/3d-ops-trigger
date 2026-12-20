import { basename } from 'node:path';
import type { Logger } from '@map-colonies/js-logger';
import { StatusCodes } from 'http-status-codes';
import { inject, injectable } from 'tsyringe';
import { ValidationIssueSeverity, ValidationOptions, Validators, type ValidationIssue } from '3d-tiles-validator';
import { AppError, type LogContext } from '@map-colonies/3d-shared';
import { SERVICES } from '@common/constants';
import { ERROR_TILES_VERSION_MISMATCH, ERROR_TILESET_MISSING, ERROR_TILESET_VALIDATION_FAILED, TILES_VERSION_MISMATCH } from './constants';
import type { IssueDetails } from './interfaces';

const ASSET_VERSION_PATH = '/asset/version';

@injectable()
export class TilesetValidator {
  private readonly logContext: LogContext;
  private readonly validationOptions = ValidationOptions.fromJson({ validateContentData: false });

  public constructor(@inject(SERVICES.LOGGER) private readonly logger: Logger) {
    this.logContext = {
      fileName: __filename,
      class: TilesetValidator.name,
    };
  }

  public async validate(modelPath: string): Promise<boolean> {
    const logContext = { ...this.logContext, function: this.validate.name };
    this.logger.info({ msg: 'validating tileset with 3d-tiles-validator', logContext, modelPath });

    let issues: readonly ValidationIssue[];
    try {
      ({ issues } = await Validators.validateTilesetFile(modelPath, this.validationOptions));
    } catch (err) {
      if (this.isMissingFile(err)) {
        const message = `${ERROR_TILESET_VALIDATION_FAILED} for ${basename(modelPath)}: ${ERROR_TILESET_MISSING}`;
        this.logger.error({ msg: message, logContext, modelPath, err });
        throw new AppError('badRequest', StatusCodes.BAD_REQUEST, message, true);
      }
      const message = `${ERROR_TILESET_VALIDATION_FAILED} for ${basename(modelPath)}: an unexpected error occurred while running the validator`;
      this.logger.error({ msg: message, logContext, modelPath, err });
      throw new AppError('tileset-validator', StatusCodes.INTERNAL_SERVER_ERROR, message, true);
    }

    const specErrors = this.toDetails(issues, ValidationIssueSeverity.ERROR, modelPath);
    const warnings = this.toDetails(issues, ValidationIssueSeverity.WARNING, modelPath);
    if (warnings.length > 0) {
      this.logger.warn({ msg: 'tileset validation warnings', logContext, modelPath, warnings });
    }
    if (specErrors.length > 0) {
      this.reject(logContext, modelPath, specErrors);
    }

    this.logger.info({ msg: 'tileset validated successfully', logContext, modelPath });
    return true;
  }

  public validateProductTilesVersion(productTilesVersion: string, tileset: unknown, modelPath: string): boolean {
    const logContext = { ...this.logContext, function: this.validateProductTilesVersion.name };
    const assetVersion = (tileset as { asset?: { version?: unknown } } | null)?.asset?.version;
    if (assetVersion !== productTilesVersion) {
      const received = assetVersion === undefined ? 'nothing' : typeof assetVersion === 'string' ? assetVersion : JSON.stringify(assetVersion);
      this.reject(logContext, modelPath, [
        {
          type: TILES_VERSION_MISMATCH,
          message: `${ERROR_TILES_VERSION_MISMATCH}, received tilesVer ${productTilesVersion} and asset.version ${received}`,
          path: ASSET_VERSION_PATH,
        },
      ]);
    }
    return true;
  }

  private isMissingFile(err: unknown): boolean {
    return typeof err === 'object' && err !== null && 'code' in err && err.code === 'ENOENT';
  }

  private reject(logContext: LogContext, modelPath: string, errors: IssueDetails[]): never {
    const message = `${ERROR_TILESET_VALIDATION_FAILED} for ${basename(modelPath)}: ${this.summarize(errors).join('; ')}`;
    this.logger.error({ msg: message, logContext, modelPath, errorsCount: errors.length, errors });
    throw new AppError('badRequest', StatusCodes.BAD_REQUEST, message, true);
  }

  private toDetails(issues: readonly ValidationIssue[], severity: ValidationIssueSeverity, modelPath: string): IssueDetails[] {
    return issues
      .filter((issue) => issue.severity === severity)
      .map((issue) => ({
        type: issue.type,
        message: issue.message.replaceAll(modelPath, basename(modelPath)),
        path: issue.path === modelPath ? '' : issue.path.replaceAll(modelPath, basename(modelPath)),
      }))
      .sort((first, second) => first.path.localeCompare(second.path, undefined, { numeric: true }));
  }

  private summarize(errors: IssueDetails[]): string[] {
    const paths = new Map<string, string[]>();
    for (const { type, message, path } of errors) {
      const problem = `${type}: ${message}`;
      const problemPaths = paths.get(problem);
      if (problemPaths === undefined) {
        paths.set(problem, [path]);
      } else {
        problemPaths.push(path);
      }
    }

    return [...paths].map(([problem, problemPaths]) => {
      const locations = problemPaths.filter((path) => path !== '');
      if (locations.length === 0) {
        return problem;
      }
      return locations.length === 1 ? `${problem} (at ${locations[0]})` : `${problem} (${locations.length} times, first at ${locations[0]})`;
    });
  }
}

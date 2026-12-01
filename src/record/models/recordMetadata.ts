import type { JobRecordMetadata, ShapeMetadataRow } from '@map-colonies/3d-shared';
import type { Footprint } from '../../validator/interfaces';
import type { IngestionPayload } from './recordManager';

export const toJobRecordMetadata = (row: ShapeMetadataRow, payload: IngestionPayload, footprint: Footprint): JobRecordMetadata => ({
  productId: row.productId,
  productName: row.productName,
  productType: payload.productType,
  productSubType: payload.productSubType,
  description: payload.description,
  keywords: payload.keywords,
  classification: payload.classification,
  srsId: row.srsId,
  srsName: row.srsName,
  producerName: row.producerName,
  productionSystem: row.productionSystem,
  productionSystemVersion: row.productionSystemVersion,
  productionDate: row.productionDate,
  imagingTimeBeginUTC: row.imagingTimeBeginUTC.toISOString(),
  imagingTimeEndUTC: row.imagingTimeEndUTC.toISOString(),
  minResolutionMeter: row.minResolutionMeter,
  maxResolutionMeter: row.maxResolutionMeter,
  maxAbsoluteAccuracyCEP90: row.maxAbsoluteAccuracyCEP90,
  maxAbsoluteAccuracyLEP90: row.maxAbsoluteAccuracyLEP90,
  maxAbsoluteAccuracySEP90: row.maxAbsoluteAccuracySEP90,
  maxRelativeAccuracyCEP90: row.maxRelativeAccuracyCEP90,
  maxRelativeAccuracyLEP90: row.maxRelativeAccuracyLEP90,
  maxRelativeAccuracySEP90: row.maxRelativeAccuracySEP90,
  sensors: row.sensors,
  footprint,
  region: [...new Set([...payload.region, ...row.countries])],
});

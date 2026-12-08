import { partsSummaryFields, payloadFields, pickFields, shapeMetadataProductFields } from '@map-colonies/3d-shared';
import type { Ingestion3DPayload, JobRecordMetadata, ShapeMetadataRow } from '@map-colonies/3d-shared';
import type { Footprint } from '../../validator/interfaces';

export const toJobRecordMetadata = (
  row: ShapeMetadataRow,
  payload: Ingestion3DPayload,
  model: { footprint: Footprint; tilesVersion: string }
): JobRecordMetadata => ({
  ...pickFields(payload, payloadFields),
  ...pickFields(row, shapeMetadataProductFields),
  ...pickFields(row, partsSummaryFields),
  footprint: model.footprint,
  tilesVersion: model.tilesVersion,
  region: [...new Set([...payload.region, ...row.countries])],
});

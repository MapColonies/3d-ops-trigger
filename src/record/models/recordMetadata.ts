import { partsSummaryFields, payloadFields, pickFields, shapeMetadataProductFields } from '@map-colonies/3d-shared';
import type { JobRecordMetadata, ShapeMetadataRow } from '@map-colonies/3d-shared';
import type { Footprint } from '../../validator/interfaces';
import type { IngestionPayload } from './recordManager';

export const toJobRecordMetadata = (row: ShapeMetadataRow, payload: IngestionPayload, footprint: Footprint): JobRecordMetadata => ({
  ...pickFields(payload, payloadFields),
  ...pickFields(row, shapeMetadataProductFields),
  ...pickFields(row, partsSummaryFields),
  footprint,
  region: [...new Set([...payload.region, ...row.countries])],
});

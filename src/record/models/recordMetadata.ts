import { payloadFields, pickFields, productShapefileFields } from '@map-colonies/3d-shared';
import type { Ingestion3DPayload, JobRecordMetadata, ProductShapefileRow } from '@map-colonies/3d-shared';

export const toJobRecordMetadata = (
  payload: Ingestion3DPayload,
  product: ProductShapefileRow,
  model: { tilesVersion: string; countries: string[] }
): JobRecordMetadata => ({
  ...pickFields(payload, payloadFields),
  ...pickFields(product, productShapefileFields),
  tilesVersion: model.tilesVersion,
  region: [...new Set([...payload.region, ...model.countries])],
});

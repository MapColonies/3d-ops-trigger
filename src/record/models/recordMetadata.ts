import { payloadFields, pickFields, productAttributeFields } from '@map-colonies/3d-shared';
import type { Ingestion3DPayload, JobRecordMetadata, ProductShapefileRow } from '@map-colonies/3d-shared';
import type { Footprint } from '../../validator/interfaces';

export const toJobRecordMetadata = (
  payload: Ingestion3DPayload,
  product: ProductShapefileRow,
  model: { footprint: Footprint; tilesVersion: string; countries: string[] }
): JobRecordMetadata => ({
  ...pickFields(payload, payloadFields),
  ...pickFields(product, productAttributeFields),
  footprint: model.footprint,
  tilesVersion: model.tilesVersion,
  region: [...new Set([...payload.region, ...model.countries])],
});

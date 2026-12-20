import { payloadFields, pickFields, productShapefileFields } from '@map-colonies/3d-shared';
import type { Ingestion3DPayload, JobRecordMetadata, ProductShapefileRow } from '@map-colonies/3d-shared';

export const toJobRecordMetadata = (ingestionPayload: Ingestion3DPayload, product: ProductShapefileRow): JobRecordMetadata => ({
  ...pickFields(ingestionPayload, payloadFields),
  ...pickFields(product, productShapefileFields),
});

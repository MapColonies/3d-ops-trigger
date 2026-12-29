import type { CatalogRecordResponse } from '@map-colonies/3d-shared';

export interface FindRecordsPayload {
  productId?: string;
  productName?: string;
}

export type ProductStatus = CatalogRecordResponse['productStatus'];

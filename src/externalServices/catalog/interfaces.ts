import type { CatalogRecordResponse, Ingestion3DPayload } from '@map-colonies/3d-shared';

export interface FindRecordsPayload {
  productId?: string;
  productName?: string;
}

export type RecordUpdate = Partial<Pick<Ingestion3DPayload, 'productSubType' | 'description' | 'keywords' | 'classification' | 'region'>> & {
  productName?: string;
};

export type ProductStatus = CatalogRecordResponse['productStatus'];

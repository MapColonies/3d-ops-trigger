import type { JobRecordMetadata, ProductShapefileRow } from '@map-colonies/3d-shared';

export interface ShapefileFiles {
  shp: string;
  shx: string;
  dbf: string;
  prj: string;
  cpg: string;
}

export interface RelativePaths {
  modelPath: string;
  metadataShapefilePath: string;
}

export interface IngestionFiles {
  modelPath: string;
  product: ShapefileFiles;
  metadata: ShapefileFiles;
  relativePaths: RelativePaths;
}

export type ProductIdentity = Pick<JobRecordMetadata, 'productId' | 'productName'>;

export interface IssueDetails {
  type: string;
  message: string;
  path: string;
}

export type Footprint = JobRecordMetadata['footprint'];

export interface ProductShapefile {
  footprint: Footprint;
  product: ProductShapefileRow;
}

import type { ProductShapefileRow } from '@map-colonies/3d-shared';
import type { RelativePaths } from '../validator/interfaces';

export interface PreparedIngestion {
  relativePaths: RelativePaths;
  productData: ProductShapefileRow;
}

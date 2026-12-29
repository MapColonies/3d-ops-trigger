import { z } from 'zod';
import {
  classificationSchema,
  descriptionSchema,
  keywordsSchema,
  productNameSchema,
  productSubTypeSchema,
  regionSchema,
} from '@map-colonies/3d-shared';

export const recordUpdateSchema = z
  .object({
    productName: productNameSchema,
    productSubType: productSubTypeSchema,
    description: descriptionSchema,
    keywords: keywordsSchema,
    classification: classificationSchema,
    region: regionSchema,
  })
  .partial()
  .strict();

export type RecordUpdate = z.infer<typeof recordUpdateSchema>;

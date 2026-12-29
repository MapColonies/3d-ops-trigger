import { z } from 'zod';
import {
  classificationSchema,
  descriptionSchema,
  ingestion3DPayloadSchema,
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

export const validationPayloadSchema = ingestion3DPayloadSchema.partial({ productType: true, classification: true, region: true });

export type ParsedValidationPayload = z.infer<typeof validationPayloadSchema>;

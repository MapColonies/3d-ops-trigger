import { ingestion3DPayloadSchema } from '@map-colonies/3d-shared';
import type { z } from 'zod';

export const validationPayloadSchema = ingestion3DPayloadSchema.partial({ productType: true, classification: true, region: true });

export type ParsedValidationPayload = z.infer<typeof validationPayloadSchema>;

import type { JobRecordMetadata, Stages3D, StageType3D } from '@map-colonies/3d-shared';

export interface IngestionJobInput {
  recordId: string;
  modelPath: string;
  metadataShapefilePath: string;
  metadata: JobRecordMetadata;
}

export type StagePlan = {
  [Type in StageType3D]: { type: Type; task?: Stages3D[Type]['task']['data'] };
}[StageType3D];

export interface ProductKey {
  productId: string;
  productName: string;
}

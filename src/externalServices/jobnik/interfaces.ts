import type { JobData3D, JobRecordMetadata, Stages3D, StageType3D, ValidateShapefilesTask } from '@map-colonies/3d-shared';

export type IngestionJobInput = ValidateShapefilesTask & {
  modelPath: string;
  metadata: JobRecordMetadata;
};

export type StagePlan = {
  [Type in StageType3D]: { type: Type; task?: Stages3D[Type]['task']['data'] };
}[StageType3D];

export type ProductKey = Pick<JobData3D, 'productId' | 'productName'>;

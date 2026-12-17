import type { InsertRecordTask, JobData3D, Stages3D, StageType3D, ValidateShapefilesTask } from '@map-colonies/3d-shared';

export type IngestionJobInput = Pick<JobData3D, 'recordId'> &
  Pick<ValidateShapefilesTask, 'metadataShapefilePath'> &
  Pick<InsertRecordTask, 'metadata'> & {
    modelPath: string;
  };

export type StagePlan = {
  [Type in StageType3D]: { type: Type; task?: Stages3D[Type]['task']['data'] };
}[StageType3D];

export type ProductKey = Pick<JobData3D, 'productId' | 'productName'>;

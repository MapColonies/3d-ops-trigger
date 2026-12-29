import type { Stages3D, StageType3D } from '@map-colonies/3d-shared';

export interface ProductIdentity {
  productId: string;
  productName: string;
}

export type StagePlan = {
  [Type in StageType3D]: { type: Type; data: Stages3D[Type]['data']; task?: Stages3D[Type]['task']['data'] };
}[StageType3D];

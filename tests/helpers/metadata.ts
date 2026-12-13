import { LAYER_3D_PRODUCT_TYPE_LIST } from '@map-colonies/3d-shared';

export const buildValidPayload = (): Record<string, unknown> => ({
  modelPath: '\\\\domtest\\models\\paris\\data\\tileset.json',
  productShapefilePath: '\\\\domtest\\models\\paris\\shape\\Product.shp',
  metadataShapefilePath: '\\\\domtest\\models\\paris\\shape\\ShapeMetadata.shp',
  productType: LAYER_3D_PRODUCT_TYPE_LIST[0],
  classification: '4',
  region: ['France'],
});

export const buildProductIdentity = (): { productId: string; productName: string } => ({
  productId: 'p-1',
  productName: 'paris',
});

export const buildProductAttributes = (): Record<string, string | number> => ({
  prodID: 'PRS',
  prodName: 'paris',
  srsId: '4326',
  srsName: 'WGS84GEO',
  producer: 'IGNFR',
  prodSys: 'sys',
  prodVer: '1',
  tilesVer: '1.0',
  prodDate: '2025-07-10',
  dateStart: '2025-07-06',
  dateEnd: '2025-07-08',
  minResM: 0.5,
  maxResM: 1,
  absCep90: 2.5,
  absLep90: 3,
  sensors: 'OTHER',
});

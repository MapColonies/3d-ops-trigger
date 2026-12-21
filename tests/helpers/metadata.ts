import { bboxPolygon } from '@turf/turf';
import type { Tileset, BoundingVolume } from '3d-tiles-tools';
import { LAYER_3D_PRODUCT_TYPE_LIST, extractProductShapefileRow, type ProductShapefileRow } from '@map-colonies/3d-shared';

const PARIS = { west: 2.33, south: 48.85, east: 2.35, north: 48.87 };

export const buildValidPayload = (): Record<string, unknown> => ({
  modelPath: '\\\\domtest\\models\\paris\\data\\tileset.json',
  productShapefilePath: '\\\\domtest\\models\\paris\\shape\\Product.shp',
  metadataShapefilePath: '\\\\domtest\\models\\paris\\shape\\ShapeMetadata.shp',
  productType: LAYER_3D_PRODUCT_TYPE_LIST[0],
  classification: '4',
  region: ['France'],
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

export const buildProductRow = (): ProductShapefileRow => {
  const result = extractProductShapefileRow({
    geometry: bboxPolygon([PARIS.west, PARIS.south, PARIS.east, PARIS.north]).geometry,
    properties: buildProductAttributes(),
  });
  if (!result.success) {
    throw new Error(result.errors.join('; '));
  }
  return result.data;
};

export const buildTileset = (version = '1.0', boundingVolume: BoundingVolume = {}): Tileset => ({
  asset: { version },
  geometricError: 0,
  root: { boundingVolume, geometricError: 0 },
});

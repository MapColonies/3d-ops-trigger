import { ellipse, bboxPolygon } from '@turf/turf';
import proj4 from 'proj4';
import type { BBox, Polygon } from 'geojson';
import type { Tileset } from '3d-tiles-tools';
import { ERROR_BAD_FORMAT_TILESET, ERROR_BOX_TILESET, PROJECTIONS } from './constants';

const METERS_IN_KILOMETER = 1000;
const DEGREES_IN_HALF_TURN = 180;
const REGION_BBOX_LENGTH = 4;

export const convertSphereFromXYZToWGS84 = (sphere: number[]): Polygon => {
  const [lon, lat, , radiusMeters] = proj4(PROJECTIONS.sphere).inverse<number[]>(sphere) as [number, number, number, number];
  const radius = radiusMeters / METERS_IN_KILOMETER;
  return ellipse([lon, lat], radius, radius, {}).geometry;
};

export const convertRegionFromRadianToDegrees = (region: number[]): Polygon => {
  const radianToDegree = DEGREES_IN_HALF_TURN / Math.PI;
  const coord = region.slice(0, REGION_BBOX_LENGTH).map((value) => value * radianToDegree);
  return bboxPolygon(coord as BBox).geometry;
};

export const calculatePolygonFromTileset = (tileset: Tileset): Polygon => {
  const { sphere, region, box } = tileset.root.boundingVolume;
  if (sphere) {
    return convertSphereFromXYZToWGS84(sphere);
  }
  if (region) {
    return convertRegionFromRadianToDegrees(region);
  }
  if (box) {
    throw new Error(ERROR_BOX_TILESET);
  }
  throw new Error(ERROR_BAD_FORMAT_TILESET);
};

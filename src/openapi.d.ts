/* eslint-disable */
// This file was auto-generated. Do not edit manually.
// To update, run the error generation script again.

import type { TypedRequestHandlers as ImportedTypedRequestHandlers } from '@map-colonies/openapi-express-types';
export type paths = {
  '/record': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    /**
     * Start an ingestion process flow
     * @description Validates the request (light & fast) and creates a Jobnik ingestion job.
     */
    post: operations['createRecord'];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/record/product': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Read the product data from Product.shp
     * @description Runs the same Product.shp checks as an ingestion request and returns the data of the file. Nothing is created, and the model, the catalog, lookup-tables and Jobnik are not checked.
     */
    get: operations['getProduct'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  '/record/{id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    /**
     * Start a delete process flow
     * @description Validates the record can be deleted and creates a Jobnik delete job.
     */
    delete: operations['deleteRecord'];
    options?: never;
    head?: never;
    /** Update metadata for a record */
    patch: operations['updateRecord'];
    trace?: never;
  };
  '/record/status/{id}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    /** Update the publish/unpublish status of a record */
    patch: operations['updateRecordStatus'];
    trace?: never;
  };
};
export type webhooks = Record<string, never>;
export type components = {
  schemas: {
    error: {
      message: string;
    };
    ingestionPayload: {
      /**
       * @description Full share path (must start with the configured base path) to the model inside the data/ folder - a tileset.json (3D Tiles) or a .3tz file (3D Tiles Archive - tileset.json at its root). The model bounding volume (region or sphere) must be covered by the product footprint above the configured intersection percentage
       * @example \\domtest\models\paris\data\tileset.json
       */
      modelPath: string;
      /**
       * @description Full share path (must start with the configured base path) to the product shapefile (shape/Product.shp), a single feature, a Polygon or a MultiPolygon (the footprint), whose attributes hold the product (prodID, prodName - unique in the catalog, srsId, srsName, producer, prodSys, prodVer, prodDate) and the summary of its parts (dateStart, dateEnd, minResM, maxResM, the accuracies, sensors). .shx, .dbf, .prj (WGS84) and .cpg (UTF-8) must sit next to it
       * @example \\domtest\models\paris\shape\Product.shp
       */
      productShapefilePath: string;
      /**
       * @description Full share path (must start with the configured base path) to the parts metadata shapefile (shape/ShapeMetadata.shp), one row per part, each a Polygon or a MultiPolygon, whose prodID must be the prodID of Product.shp. .shx, .dbf, .prj (WGS84) and .cpg (UTF-8) must sit next to it
       * @example \\domtest\models\paris\shape\ShapeMetadata.shp
       */
      metadataShapefilePath: string;
      /** @enum {string} */
      productType:
        | '3DPhotoRealistic'
        | '3DPhotoRealisticBest'
        | '3DSemantic'
        | '3DSemanticMesh'
        | 'QuantizedMeshDTMBest'
        | 'QuantizedMeshDSMBest'
        | '3DPointCloud';
      productSubType?: string;
      description?: string;
      region: string[];
      /**
       * @description Classification, a number between 0 and 100 that is one of the lookup-tables classification values
       * @example 4
       */
      classification: string;
      keywords?: string;
    };
    /** @description Partial metadata fields to update */
    updatePayload: {
      [key: string]: unknown;
    };
    statusPayload: {
      /** @enum {string} */
      status: 'PUBLISHED' | 'UNPUBLISHED';
    };
    /** @description The product data as read from Product.shp. An optional field that is empty in the file is left out */
    productResponse: {
      productId: components['schemas']['productId'];
      productName: components['schemas']['productName'];
      srsId: components['schemas']['srsId'];
      srsName: components['schemas']['srsName'];
      producerName: components['schemas']['producerName'];
      productionSystem: components['schemas']['productionSystem'];
      productionSystemVersion: components['schemas']['productionSystemVersion'];
      tilesVersion: components['schemas']['tilesVersion'];
      productionTimeUTC: components['schemas']['productionTimeUTC'];
      imagingTimeBeginUTC: components['schemas']['imagingTimeBeginUTC'];
      imagingTimeEndUTC: components['schemas']['imagingTimeEndUTC'];
      minResolutionMeter: components['schemas']['minResolutionMeter'];
      maxResolutionMeter: components['schemas']['maxResolutionMeter'];
      maxAbsoluteAccuracyCEP90: components['schemas']['maxAbsoluteAccuracyCEP90'];
      maxAbsoluteAccuracyLEP90: components['schemas']['maxAbsoluteAccuracyLEP90'];
      maxAbsoluteAccuracySEP90?: components['schemas']['maxAbsoluteAccuracySEP90'];
      maxRelativeAccuracyCEP90?: components['schemas']['maxRelativeAccuracyCEP90'];
      maxRelativeAccuracyLEP90?: components['schemas']['maxRelativeAccuracyLEP90'];
      maxRelativeAccuracySEP90?: components['schemas']['maxRelativeAccuracySEP90'];
      sensors: components['schemas']['sensors'];
      footprint: components['schemas']['footprint'];
    };
    jobResponse: {
      jobId: string;
      status: string;
    };
    ackResponse: {
      message: string;
    };
    /**
     * @description External id of the product
     * @example SAMPLE_3D
     */
    productId: string;
    /**
     * @description Name of product
     * @example sample
     */
    productName: string;
    /**
     * @description EPSG code of the reference system
     * @example 4326
     */
    srsId: string;
    /**
     * @description Name of the reference system
     * @example WGS84GEO
     */
    srsName: string;
    /**
     * @description Name of the producer (product owner)
     * @example ACME
     */
    producerName: string;
    /**
     * @description Production system
     * @example Photomesh
     */
    productionSystem: string;
    /**
     * @description Version of the production system
     * @example 7.8
     */
    productionSystemVersion: string;
    /**
     * @description 3D Tiles version of the model (1.0 or above)
     * @example 1.0
     */
    tilesVersion: string;
    /**
     * Format: date-time
     * @description Production time (UTC) of the product
     * @example 2025-03-01T00:00:00.000Z
     */
    productionTimeUTC: string;
    /**
     * Format: date-time
     * @description Oldest imaging date of the parts
     * @example 2025-01-01T00:00:00.000Z
     */
    imagingTimeBeginUTC: string;
    /**
     * Format: date-time
     * @description Newest imaging date of the parts
     * @example 2025-02-01T00:00:00.000Z
     */
    imagingTimeEndUTC: string;
    /**
     * @description Minimum resolution in meters
     * @example 0.5
     */
    minResolutionMeter: number;
    /**
     * @description Maximum resolution in meters
     * @example 2
     */
    maxResolutionMeter: number;
    /**
     * @description Maximum absolute CEP90 horizontal accuracy
     * @example 3
     */
    maxAbsoluteAccuracyCEP90: number;
    /**
     * @description Maximum absolute LEP90 vertical accuracy
     * @example 4
     */
    maxAbsoluteAccuracyLEP90: number;
    /**
     * @description Maximum absolute SEP90 spherical accuracy
     * @example 5
     */
    maxAbsoluteAccuracySEP90: number | null;
    /**
     * @description Maximum relative CEP90 horizontal accuracy
     * @example 1
     */
    maxRelativeAccuracyCEP90: number | null;
    /**
     * @description Maximum relative LEP90 vertical accuracy
     * @example 1.5
     */
    maxRelativeAccuracyLEP90: number | null;
    /**
     * @description Maximum relative SEP90 spherical accuracy
     * @example 2
     */
    maxRelativeAccuracySEP90: number | null;
    /**
     * @description Sensors used for the product
     * @example [
     *       "UAV",
     *       "OTHER"
     *     ]
     */
    sensors: string[];
    /**
     * @description Geographic demarcation of the product
     * @example {
     *       "type": "Polygon",
     *       "coordinates": [
     *         [
     *           [
     *             10.28,
     *             20.6
     *           ],
     *           [
     *             10.31,
     *             20.6
     *           ],
     *           [
     *             10.31,
     *             20.62
     *           ],
     *           [
     *             10.28,
     *             20.62
     *           ],
     *           [
     *             10.28,
     *             20.6
     *           ]
     *         ]
     *       ]
     *     }
     */
    footprint:
      | {
          /** @enum {string} */
          type: 'Polygon';
          coordinates: (number[] | number[])[][];
        }
      | {
          /** @enum {string} */
          type: 'MultiPolygon';
          coordinates: (number[] | number[])[][][];
        };
  };
  responses: never;
  parameters: {
    /** @description The record identifier */
    recordId: string;
    /**
     * @description Full share path (must start with the configured base path) to the product shapefile (shape/Product.shp), URL-encoded. .shx, .dbf, .prj (WGS84) and .cpg (UTF-8) must sit next to it
     * @example \\domtest\models\paris\shape\Product.shp
     */
    productShapefilePath: string;
  };
  requestBodies: never;
  headers: never;
  pathItems: never;
};
export type $defs = Record<string, never>;
export interface operations {
  createRecord: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['ingestionPayload'];
      };
    };
    responses: {
      /** @description Ingestion job created */
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['jobResponse'];
        };
      };
      /** @description Bad Request */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
      /** @description An internal or external service (lookup-tables / catalog / Jobnik) or the tileset validator failed */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
    };
  };
  getProduct: {
    parameters: {
      query: {
        /**
         * @description Full share path (must start with the configured base path) to the product shapefile (shape/Product.shp), URL-encoded. .shx, .dbf, .prj (WGS84) and .cpg (UTF-8) must sit next to it
         * @example \\domtest\models\paris\shape\Product.shp
         */
        productShapefilePath: components['parameters']['productShapefilePath'];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description The product data */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['productResponse'];
        };
      };
      /** @description The path is missing or outside the base path, a file is missing, or Product.shp is not valid */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
      /** @description The product files could not be checked, for example because the share is not available */
      500: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
    };
  };
  deleteRecord: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        /** @description The record identifier */
        id: components['parameters']['recordId'];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Delete job created */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['jobResponse'];
        };
      };
      /** @description Bad Request */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
      /** @description Record not found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
    };
  };
  updateRecord: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        /** @description The record identifier */
        id: components['parameters']['recordId'];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['updatePayload'];
      };
    };
    responses: {
      /** @description Metadata updated */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ackResponse'];
        };
      };
      /** @description Bad Request */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
      /** @description Record not found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
    };
  };
  updateRecordStatus: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        /** @description The record identifier */
        id: components['parameters']['recordId'];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        'application/json': components['schemas']['statusPayload'];
      };
    };
    responses: {
      /** @description Status updated */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['ackResponse'];
        };
      };
      /** @description Bad Request */
      400: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
      /** @description Record not found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
    };
  };
}
export type TypedRequestHandlers = ImportedTypedRequestHandlers<paths, operations>;

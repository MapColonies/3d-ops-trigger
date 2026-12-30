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
      /**
       * @description External id of the product (prodID)
       * @example PRS
       */
      productId: string;
      /**
       * @description Name of the product (prodName)
       * @example paris
       */
      productName: string;
      /**
       * @description EPSG code of the reference system (srsId)
       * @example 4326
       */
      srsId: string;
      /**
       * @description Name of the reference system (srsName)
       * @example WGS84GEO
       */
      srsName: string;
      /**
       * @description Name of the producer (producer)
       * @example IGNFR
       */
      producerName: string;
      /**
       * @description Production system (prodSys)
       * @example Photomesh
       */
      productionSystem: string;
      /**
       * @description Version of the production system (prodVer)
       * @example 7.8
       */
      productionSystemVersion: string;
      /**
       * @description 3D Tiles version of the model (tilesVer)
       * @example 1.0
       */
      tilesVersion: string;
      /**
       * Format: date-time
       * @description Production time of the product (prodDate)
       * @example 2025-07-10T00:00:00.000Z
       */
      productionTimeUTC: string;
      /**
       * Format: date-time
       * @description Oldest imaging date of the parts (dateStart)
       * @example 2025-07-06T00:00:00.000Z
       */
      imagingTimeBeginUTC: string;
      /**
       * Format: date-time
       * @description Newest imaging date of the parts (dateEnd)
       * @example 2025-07-08T00:00:00.000Z
       */
      imagingTimeEndUTC: string;
      /**
       * @description Minimum resolution in meters (minResM)
       * @example 0.5
       */
      minResolutionMeter: number;
      /**
       * @description Maximum resolution in meters (maxResM)
       * @example 1
       */
      maxResolutionMeter: number;
      /**
       * @description Maximum absolute CEP90 accuracy (absCep90)
       * @example 2.5
       */
      maxAbsoluteAccuracyCEP90: number;
      /**
       * @description Maximum absolute LEP90 accuracy (absLep90)
       * @example 3
       */
      maxAbsoluteAccuracyLEP90: number;
      /**
       * @description Maximum absolute SEP90 accuracy (absSep90)
       * @example 4
       */
      maxAbsoluteAccuracySEP90?: number | null;
      /**
       * @description Maximum relative CEP90 accuracy (relCep90)
       * @example 1
       */
      maxRelativeAccuracyCEP90?: number | null;
      /**
       * @description Maximum relative LEP90 accuracy (relLep90)
       * @example 1.5
       */
      maxRelativeAccuracyLEP90?: number | null;
      /**
       * @description Maximum relative SEP90 accuracy (relSep90)
       * @example 2
       */
      maxRelativeAccuracySEP90?: number | null;
      /**
       * @description Sensors used for the product (sensors)
       * @example [
       *       "OTHER"
       *     ]
       */
      sensors: string[];
      footprint: components['schemas']['footprint'];
    };
    /**
     * @description Footprint of the product, the geometry of the single feature in Product.shp
     * @example {
     *       "type": "Polygon",
     *       "coordinates": [
     *         [
     *           [
     *             2.33,
     *             48.85
     *           ],
     *           [
     *             2.35,
     *             48.85
     *           ],
     *           [
     *             2.35,
     *             48.87
     *           ],
     *           [
     *             2.33,
     *             48.87
     *           ],
     *           [
     *             2.33,
     *             48.85
     *           ]
     *         ]
     *       ]
     *     }
     */
    footprint: components['schemas']['polygon'] | components['schemas']['multiPolygon'];
    position: number[];
    polygon: {
      /** @enum {string} */
      type: 'Polygon';
      coordinates: components['schemas']['position'][][];
    };
    multiPolygon: {
      /** @enum {string} */
      type: 'MultiPolygon';
      coordinates: components['schemas']['position'][][][];
    };
    jobResponse: {
      jobId: string;
      status: string;
    };
    ackResponse: {
      message: string;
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

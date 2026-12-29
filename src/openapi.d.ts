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
  '/jobs/{jobId}': {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    /**
     * Get the status of a 3D job
     * @description Returns the status of a 3D-Ingestion or 3D-Delete job. Any other Jobnik job is reported as not found.
     */
    get: operations['getJobStatus'];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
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
    jobResponse: {
      jobId: string;
      status: string;
    };
    jobStatusResponse: {
      /** Format: uuid */
      jobId: string;
      /** @enum {string} */
      type: '3D-Ingestion' | '3D-Delete';
      status: string;
      percentage: number;
    };
    ackResponse: {
      message: string;
    };
  };
  responses: never;
  parameters: {
    /** @description The record identifier */
    recordId: string;
    /** @description The Jobnik job identifier */
    jobId: string;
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
  getJobStatus: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        /** @description The Jobnik job identifier */
        jobId: components['parameters']['jobId'];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      /** @description Job status */
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['jobStatusResponse'];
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
      /** @description Job not found */
      404: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          'application/json': components['schemas']['error'];
        };
      };
      /** @description Jobnik failed */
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
}
export type TypedRequestHandlers = ImportedTypedRequestHandlers<paths, operations>;

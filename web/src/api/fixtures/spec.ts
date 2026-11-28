import { parse } from 'yaml';
import specText from '../../../../docs/api/chat-v1.openapi.yaml?raw';

export interface SchemaObject {
  $ref?: string;
  oneOf?: SchemaObject[];
  properties?: Record<string, SchemaObject>;
  items?: SchemaObject;
  enum?: string[];
  [key: string]: unknown;
}

interface ResponseObject {
  $ref?: string;
  description?: string;
  content?: Record<string, { schema: SchemaObject }>;
}

interface OperationObject {
  operationId: string;
  responses: Record<string, ResponseObject>;
}

interface SpecDocument {
  openapi: string;
  servers: { url: string }[];
  paths: Record<string, Partial<Record<'get' | 'post' | 'put' | 'patch' | 'delete', OperationObject>>>;
  components: {
    schemas: Record<string, SchemaObject>;
    responses: Record<string, ResponseObject>;
  };
}

export interface SpecOperation {
  operationId: string;
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  /** MSW path pattern derived from the spec's server URL and path template. */
  handlerPath: string;
  responseStatuses: string[];
  operation: OperationObject;
}

export type FixtureParams = Record<string, string | readonly string[] | undefined>;

export interface FixtureContext {
  request: Request;
  params: FixtureParams;
  operation: SpecOperation;
}

export type FixtureResolver = (context: FixtureContext) => Response | Promise<Response>;

export const spec = parse(specText) as SpecDocument;

const methods = ['get', 'post', 'put', 'patch', 'delete'] as const;

export const specOperations: SpecOperation[] = Object.entries(spec.paths).flatMap(([path, item]) =>
  methods.flatMap((method) => {
    const operation = item[method];
    if (!operation) {
      return [];
    }
    const serverUrl = spec.servers[0]?.url ?? '';
    const pathTemplate = path.replace(/\{([^}]+)\}/g, ':$1');
    return [
      {
        operationId: operation.operationId,
        method,
        path,
        handlerPath: `*${serverUrl}${pathTemplate}`,
        responseStatuses: Object.keys(operation.responses),
        operation,
      },
    ];
  }),
);

function lookup(pointer: string): unknown {
  if (!pointer.startsWith('#/')) {
    throw new Error(`Unsupported OpenAPI reference: ${pointer}`);
  }
  const parts = pointer
    .slice(2)
    .split('/')
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  return parts.reduce<unknown>((value, part) => {
    if (value === null || typeof value !== 'object' || !(part in value)) {
      throw new Error(`Missing OpenAPI reference: ${pointer}`);
    }
    return (value as Record<string, unknown>)[part];
  }, spec);
}

export function resolveSchema(schema: SchemaObject): SchemaObject {
  const resolved = schema.$ref ? (lookup(schema.$ref) as SchemaObject) : schema;
  const result: SchemaObject = { ...resolved };
  if (resolved.oneOf) {
    result.oneOf = resolved.oneOf.map(resolveSchema);
  }
  if (resolved.properties) {
    result.properties = Object.fromEntries(
      Object.entries(resolved.properties).map(([key, value]) => [key, resolveSchema(value)]),
    );
  }
  if (resolved.items) {
    result.items = resolveSchema(resolved.items);
  }
  // Ajv 2020-12 does not implement OpenAPI's discriminator keyword.
  delete result.discriminator;
  return result;
}

export function responseSchema(operationId: string, status: number | string): SchemaObject {
  const operation = specOperations.find((candidate) => candidate.operationId === operationId);
  if (!operation) {
    throw new Error(`Unknown operation: ${operationId}`);
  }
  const response = operation.operation.responses[String(status)];
  if (!response) {
    throw new Error(`${operationId} does not declare a ${status} response`);
  }
  const resolved = response.$ref ? (lookup(response.$ref) as ResponseObject) : response;
  const mediaType = Object.values(resolved.content ?? {})[0];
  if (!mediaType) {
    throw new Error(`${operationId} ${status} has no response schema`);
  }
  return resolveSchema(mediaType.schema);
}

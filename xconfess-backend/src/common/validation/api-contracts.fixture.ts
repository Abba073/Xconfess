import {
  ClientTypeDefinition,
  SchemaDefinition,
} from './openapi-contract-validator';

type FieldContract = [
  name: string,
  type: string,
  required: boolean,
  serverNullable: boolean,
  clientOptional: boolean,
  clientNullable: boolean,
];

export interface ApiContractFixture {
  openApi: SchemaDefinition;
  client: ClientTypeDefinition;
}

function fixture(fields: FieldContract[]): ApiContractFixture {
  const required: string[] = [];
  const openApiProperties: SchemaDefinition['properties'] = {};
  const clientProperties: ClientTypeDefinition['properties'] = {};

  for (const [
    name,
    type,
    isRequired,
    serverNullable,
    clientOptional,
    clientNullable,
  ] of fields) {
    if (isRequired) required.push(name);
    openApiProperties[name] = { type, nullable: serverNullable };
    clientProperties[name] = {
      type,
      optional: clientOptional,
      nullable: clientNullable,
    };
  }

  return {
    openApi: { properties: openApiProperties, required },
    client: { properties: clientProperties },
  };
}

export const API_CONTRACT_FIXTURES: Record<string, ApiContractFixture> = {
  AuthResponse: fixture([
    ['access_token', 'string', true, false, false, false],
  ]),
  FeedPage: fixture([
    ['confessions', 'array', true, false, false, false],
    ['hasMore', 'boolean', true, false, false, false],
    ['total', 'number', false, false, true, false],
    ['page', 'number', false, false, true, false],
  ]),
  MessagePage: fixture([
    ['data', 'array', true, false, false, false],
    ['nextCursor', 'string', true, true, false, true],
    ['hasMore', 'boolean', true, false, false, false],
    ['limit', 'number', true, false, false, false],
  ]),
  NotificationPage: fixture([
    ['notifications', 'array', true, false, false, false],
    ['total', 'number', true, false, false, false],
    ['unreadCount', 'number', true, false, false, false],
    ['page', 'number', true, false, false, false],
    ['totalPages', 'number', true, false, false, false],
  ]),
  ExportHistory: fixture([
    ['latest', 'object', true, true, false, true],
    ['history', 'array', true, false, false, false],
  ]),
  StellarDiagnostics: fixture([
    ['network', 'string', true, false, false, false],
    ['horizonStatus', 'string', true, false, false, false],
    ['horizonLatencyMs', 'number', true, true, false, true],
    ['checkedAt', 'string', true, false, false, false],
  ]),
  ApiError: fixture([
    ['status', 'number', true, false, false, false],
    ['message', 'string', true, false, false, false],
    ['code', 'string', true, false, false, false],
    ['timestamp', 'string', true, false, false, false],
    ['requestId', 'string', true, false, false, false],
    ['details', 'object', false, true, true, true],
  ]),
};

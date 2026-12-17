export interface SchemaProperty {
  type: string;
  required?: boolean;
  nullable?: boolean;
  default?: any;
}

export interface SchemaDefinition {
  properties: Record<string, SchemaProperty>;
  required?: string[];
}

export interface ClientTypeDefinition {
  properties: Record<
    string,
    {
      type: string;
      optional: boolean;
      nullable: boolean;
      defaultValue?: any;
    }
  >;
}

export interface ContractDriftIssue {
  model: string;
  property: string;
  kind:
    | 'MISSING_PROPERTY'
    | 'UNEXPECTED_PROPERTY'
    | 'TYPE_MISMATCH'
    | 'NULLABILITY_DRIFT'
    | 'DEFAULT_VALUE_DRIFT';
  expected: any;
  actual: any;
  message: string;
}

export interface ContractValidationResult {
  valid: boolean;
  totalModelsChecked: number;
  totalPropertiesChecked: number;
  issues: ContractDriftIssue[];
}

export class OpenApiContractValidator {
  validateModel(
    modelName: string,
    openApiSchema: SchemaDefinition,
    clientType: ClientTypeDefinition,
  ): ContractDriftIssue[] {
    const issues: ContractDriftIssue[] = [];
    const openApiProps = openApiSchema.properties || {};
    const clientProps = clientType.properties || {};
    const requiredSet = new Set(openApiSchema.required || []);

    for (const [propName, openApiProp] of Object.entries(openApiProps)) {
      const clientProp = clientProps[propName];

      if (!clientProp) {
        issues.push({
          model: modelName,
          property: propName,
          kind: 'MISSING_PROPERTY',
          expected: openApiProp.type,
          actual: undefined,
          message: `Client type '${modelName}' is missing required OpenAPI property '${propName}'`,
        });
        continue;
      }

      // Check type alignment
      if (clientProp.type !== openApiProp.type) {
        issues.push({
          model: modelName,
          property: propName,
          kind: 'TYPE_MISMATCH',
          expected: openApiProp.type,
          actual: clientProp.type,
          message: `Type mismatch for ${modelName}.${propName}: OpenAPI expects '${openApiProp.type}', client has '${clientProp.type}'`,
        });
      }

      const isRequiredInOpenApi = requiredSet.has(propName);
      if (clientProp.optional === isRequiredInOpenApi) {
        issues.push({
          model: modelName,
          property: propName,
          kind: 'NULLABILITY_DRIFT',
          expected: { optional: !isRequiredInOpenApi },
          actual: { optional: clientProp.optional },
          message: `Optionality drift for ${modelName}.${propName}: OpenAPI ${isRequiredInOpenApi ? 'requires' : 'allows omission'} the property`,
        });
      }

      const openApiNullable = openApiProp.nullable ?? false;
      if (clientProp.nullable !== openApiNullable) {
        issues.push({
          model: modelName,
          property: propName,
          kind: 'NULLABILITY_DRIFT',
          expected: { nullable: openApiNullable },
          actual: { nullable: clientProp.nullable },
          message: `Nullability drift for ${modelName}.${propName}: OpenAPI nullable=${openApiNullable}, client nullable=${clientProp.nullable}`,
        });
      }

      if (!Object.is(openApiProp.default, clientProp.defaultValue)) {
        issues.push({
          model: modelName,
          property: propName,
          kind: 'DEFAULT_VALUE_DRIFT',
          expected: openApiProp.default,
          actual: clientProp.defaultValue,
          message: `Default value mismatch for ${modelName}.${propName}: OpenAPI default is ${openApiProp.default}, client default is ${clientProp.defaultValue}`,
        });
      }
    }

    for (const propName of Object.keys(clientProps)) {
      if (Object.prototype.hasOwnProperty.call(openApiProps, propName)) continue;
      issues.push({
        model: modelName,
        property: propName,
        kind: 'UNEXPECTED_PROPERTY',
        expected: undefined,
        actual: clientProps[propName].type,
        message: `Client type '${modelName}' contains property '${propName}' that is absent from OpenAPI`,
      });
    }

    return issues;
  }

  validateSchemas(
    openApiModels: Record<string, SchemaDefinition>,
    clientModels: Record<string, ClientTypeDefinition>,
  ): ContractValidationResult {
    const allIssues: ContractDriftIssue[] = [];
    let propertiesChecked = 0;

    for (const [modelName, openApiSchema] of Object.entries(openApiModels)) {
      const clientModel = clientModels[modelName];
      if (!clientModel) {
        allIssues.push({
          model: modelName,
          property: '*',
          kind: 'MISSING_PROPERTY',
          expected: 'Model definition',
          actual: undefined,
          message: `Client is completely missing model definition for '${modelName}'`,
        });
        continue;
      }

      propertiesChecked += Object.keys(openApiSchema.properties || {}).length;
      const modelIssues = this.validateModel(modelName, openApiSchema, clientModel);
      allIssues.push(...modelIssues);
    }

    return {
      valid: allIssues.length === 0,
      totalModelsChecked: Object.keys(openApiModels).length,
      totalPropertiesChecked: propertiesChecked,
      issues: allIssues,
    };
  }
}

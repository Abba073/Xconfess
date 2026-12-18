#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const backendRoot = path.join(root, 'xconfess-backend');
const backendSource = path.join(backendRoot, 'src');
const frontendApp = path.join(root, 'xconfess-frontend', 'app');
const snapshotPath = path.join(__dirname, '.api-snapshot.json');
const routeDecorators = new Map([
  ['Get', 'GET'],
  ['Post', 'POST'],
  ['Put', 'PUT'],
  ['Patch', 'PATCH'],
  ['Delete', 'DELETE'],
  ['Head', 'HEAD'],
  ['Options', 'OPTIONS'],
  ['All', 'ALL'],
  ['Sse', 'GET'],
]);
const httpMethods = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

function sourceFiles(directory, predicate) {
  const found = [];
  if (!fs.existsSync(directory)) return found;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'dist') {
        found.push(...sourceFiles(file, predicate));
      }
    } else if (predicate(file)) {
      found.push(file);
    }
  }
  return found.sort();
}

function decoratorsOf(node) {
  return ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : [];
}

function decoratorCall(decorator, sourceFile) {
  const expression = decorator.expression;
  if (!ts.isCallExpression(expression)) {
    return { name: expression.getText(sourceFile), arguments: [] };
  }
  const name = ts.isIdentifier(expression.expression)
    ? expression.expression.text
    : expression.expression.getText(sourceFile);
  return { name, arguments: expression.arguments };
}

function staticValue(node, sourceFile) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isIdentifier(node)) return `[${node.text}]`;
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.map((element) => staticValue(element, sourceFile));
  }
  if (ts.isObjectLiteralExpression(node)) {
    const value = {};
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property)) continue;
      const key = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)
        ? property.name.text
        : property.name.getText(sourceFile);
      value[key] = staticValue(property.initializer, sourceFile);
    }
    return value;
  }
  return `[${node.kind === ts.SyntaxKind.CallExpression ? 'dynamic' : 'unsupported'}]`;
}

function decoratorValues(nodes, name, sourceFile) {
  const values = [];
  for (const node of nodes) {
    for (const decorator of decoratorsOf(node)) {
      const call = decoratorCall(decorator, sourceFile);
      if (call.name !== name) continue;
      values.push(...call.arguments);
    }
  }
  return values;
}

function pathArgument(decorator, sourceFile) {
  const call = decoratorCall(decorator, sourceFile);
  const first = call.arguments[0];
  if (!first) return '';
  return ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)
    ? first.text
    : '[dynamic]';
}

function getGlobalPrefix() {
  const file = path.join(backendSource, 'main.ts');
  const text = fs.readFileSync(file, 'utf8');
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  let prefix;
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'setGlobalPrefix' &&
      node.arguments[0] &&
      (ts.isStringLiteral(node.arguments[0]) ||
        ts.isNoSubstitutionTemplateLiteral(node.arguments[0]))
    ) {
      prefix = node.arguments[0].text;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (prefix === undefined) {
    throw new Error('Unable to inventory a static Nest global route prefix.');
  }
  return prefix;
}

function normalizeRoutePath(...parts) {
  const segments = parts
    .filter(Boolean)
    .flatMap((part) => String(part).split('/'))
    .filter(Boolean);
  return `/${segments.join('/')}`;
}

function routePathFromFile(file, appRoot) {
  const directory = path.relative(appRoot, path.dirname(file));
  const segments = directory
    .split(path.sep)
    .filter((segment) => segment && !/^\(.*\)$/.test(segment))
    .map((segment) =>
      segment.replace(/^\[\.\.\.(.+)\]$/, ':$1*').replace(/^\[(.+)\]$/, ':$1'),
    );
  return normalizeRoutePath('api', ...segments);
}

function getNestRoutes() {
  const files = sourceFiles(
    backendSource,
    (file) =>
      file.endsWith('.controller.ts') &&
      !file.endsWith('.spec.ts') &&
      !file.endsWith('.integration.spec.ts'),
  );
  const routes = [];
  const globalRateLimit = getGlobalRateLimitGuards();
  const globalPrefix = getGlobalPrefix();

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    const classes = sourceFile.statements.filter(ts.isClassDeclaration);
    for (const controller of classes) {
      const controllerDecorator = decoratorsOf(controller).find(
        (decorator) => decoratorCall(decorator, sourceFile).name === 'Controller',
      );
      if (!controllerDecorator) continue;

      const controllerPath = pathArgument(controllerDecorator, sourceFile);
      const controllerGuards = decoratorValues(
        [controller],
        'UseGuards',
        sourceFile,
      ).flatMap((expression) => expression.getText(sourceFile).split(','))
        .map((guard) => guard.trim())
        .filter(Boolean);
      const controllerThrottle = decoratorValues(
        [controller],
        'Throttle',
        sourceFile,
      ).map((expression) => staticValue(expression, sourceFile));

      for (const member of controller.members) {
        if (!ts.isMethodDeclaration(member)) continue;
        const memberDecorators = decoratorsOf(member);
        const httpDecorator = memberDecorators
          .map((decorator) => ({
            decorator,
            call: decoratorCall(decorator, sourceFile),
          }))
          .find(({ call }) => routeDecorators.has(call.name));
        if (!httpDecorator) continue;

        const method = routeDecorators.get(httpDecorator.call.name);
        const route = pathArgument(httpDecorator.decorator, sourceFile);
        const methodGuards = decoratorValues(
          [member],
          'UseGuards',
          sourceFile,
        ).flatMap((expression) => expression.getText(sourceFile).split(','))
          .map((guard) => guard.trim())
          .filter(Boolean);
        const methodThrottle = decoratorValues(
          [member],
          'Throttle',
          sourceFile,
        ).map((expression) => staticValue(expression, sourceFile));
        routes.push({
          surface: 'nest',
          method,
          path: normalizeRoutePath(globalPrefix, controllerPath, route),
          source: path.relative(root, file).split(path.sep).join('/'),
          handler: member.name.getText(sourceFile),
          authentication: [...new Set([...controllerGuards, ...methodGuards])].sort(),
          globalRateLimit,
          rateLimit: methodThrottle.length
            ? methodThrottle
            : controllerThrottle.length
              ? controllerThrottle
              : [],
        });
      }
    }
  }
  return routes;
}

function getGlobalRateLimitGuards() {
  const file = path.join(backendSource, 'app.module.ts');
  const text = fs.readFileSync(file, 'utf8');
  const sourceFile = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const guards = new Set();
  const visit = (node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const properties = new Map(
        node.properties
          .filter(ts.isPropertyAssignment)
          .map((property) => [
            property.name.getText(sourceFile).replace(/['"]/g, ''),
            property.initializer,
          ]),
      );
      const provider = properties.get('provide');
      const guard = properties.get('useClass');
      if (
        provider &&
        provider.getText(sourceFile) === 'APP_GUARD' &&
        guard &&
        ts.isIdentifier(guard)
      ) {
        guards.add(guard.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...guards].sort();
}

function exportedNextMethods(sourceFile) {
  const methods = new Set();
  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      const isExported = (statement.modifiers ?? []).some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      );
      if (isExported && httpMethods.has(statement.name.text)) {
        methods.add(statement.name.text);
      }
    }
    if (!ts.isVariableStatement(statement)) continue;
    const isExported = (statement.modifiers ?? []).some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    );
    if (!isExported) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (
        ts.isIdentifier(declaration.name) &&
        httpMethods.has(declaration.name.text)
      ) {
        methods.add(declaration.name.text);
      }
    }
  }
  return [...methods].sort();
}

function classifyNextSource(text, fileName = 'route.ts') {
  const sourceFile = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  const authHelpers = new Set([
    'requireAuth',
    'requireUser',
    'getServerSession',
    'getSession',
    'getSessionUserId',
    'getSessionAuthorization',
    'getToken',
    'verifyToken',
    'authenticate',
    'withAuth',
    'auth',
  ]);
  const rateHelpers = new Set([
    'rateLimit',
    'rateLimiter',
    'checkRateLimit',
    'throttle',
    'limitRequest',
  ]);
  const authentication = new Set();
  const rateLimit = new Set();
  const visit = (node) => {
    if (ts.isNumericLiteral(node) && node.text === '401') {
      authentication.add('unauthenticated-response');
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : '';
      if (authHelpers.has(name)) authentication.add(name);
      if (rateHelpers.has(name)) rateLimit.add(name);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return {
    authentication: [...authentication].sort(),
    rateLimit: [...rateLimit].sort(),
  };
}

function getNextRoutes() {
  const files = sourceFiles(
    frontendApp,
    (file) => path.basename(file) === 'route.ts',
  );
  const routes = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    const classification = classifyNextSource(text);
    const methods = exportedNextMethods(sourceFile);
    if (methods.length === 0) {
      throw new Error(
        `No directly exported HTTP method found in ${path.relative(root, file)}`,
      );
    }
    for (const method of methods) {
      routes.push({
        surface: 'next',
        method,
        path: routePathFromFile(file, frontendApp),
        source: path.relative(root, file).split(path.sep).join('/'),
        authentication: classification.authentication,
        globalRateLimit: [],
        rateLimit: classification.rateLimit,
      });
    }
  }
  return routes;
}

function getModuleDependencies() {
  const configPath = path.join(backendRoot, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) {
    throw new Error(
      `Unable to read backend tsconfig: ${ts.flattenDiagnosticMessageText(config.error.messageText, '\n')}`,
    );
  }
  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    backendRoot,
    undefined,
    configPath,
  );
  const files = sourceFiles(
    backendSource,
    (file) =>
      file.endsWith('.ts') &&
      !file.endsWith('.spec.ts') &&
      !file.endsWith('.integration.spec.ts') &&
      !file.endsWith('.e2e-spec.ts'),
  );
  const dependencies = new Set();

  const moduleForFile = (file) => {
    const relative = path.relative(backendSource, file);
    if (relative.startsWith('..')) return null;
    return relative.split(path.sep)[0] || '@root';
  };

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const sourceFile = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    const imports = [];
    const visit = (node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        imports.push(node.moduleSpecifier.text);
      } else if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        imports.push(node.argument.literal.text);
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === 'require')) &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        imports.push(node.arguments[0].text);
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === 'require'))
      ) {
        throw new Error(
          `Non-static module dependency in ${path.relative(root, file)} requires an explicit architecture decision.`,
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);

    for (const specifier of imports) {
      const resolved = ts.resolveModuleName(
        specifier,
        file,
        parsed.options,
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      if (!resolved) continue;
      const sourceModule = moduleForFile(file);
      const targetModule = moduleForFile(path.resolve(resolved));
      if (sourceModule && targetModule && sourceModule !== targetModule) {
        dependencies.add(`${sourceModule}->${targetModule}`);
      }
    }
  }
  return [...dependencies].sort();
}

function getSecurityInventory() {
  return [...getNestRoutes(), ...getNextRoutes()].sort((left, right) =>
    `${left.surface}:${left.method}:${left.path}:${left.source}`.localeCompare(
      `${right.surface}:${right.method}:${right.path}:${right.source}`,
    ),
  );
}

function getRouteSourceFingerprint() {
  const files = [
    ...sourceFiles(
      backendSource,
      (file) =>
        file.endsWith('.controller.ts') &&
        !file.endsWith('.spec.ts') &&
        !file.endsWith('.integration.spec.ts'),
    ),
    ...sourceFiles(frontendApp, (file) => path.basename(file) === 'route.ts'),
    path.join(backendSource, 'app.module.ts'),
    path.join(backendSource, 'main.ts'),
  ].sort();
  const hash = crypto.createHash('sha256');
  for (const file of files) {
    hash.update(path.relative(root, file).split(path.sep).join('/'));
    hash.update('\0');
    hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex');
}

function findUnapprovedDependencies(actualDependencies, allowedDependencies) {
  return actualDependencies.filter(
    (dependency) => !allowedDependencies.has(dependency),
  );
}

function run(args = process.argv.slice(2)) {
  const update = args.includes('--update-baseline');
  const printJson = args.includes('--json');
  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  const actualInventory = getSecurityInventory();
  const actualDependencies = getModuleDependencies();
  const actualRouteBaseline = {
    sourceFingerprint: getRouteSourceFingerprint(),
  };

  if (update) {
    snapshot.routeSecurityInventory = actualRouteBaseline;
    snapshot.moduleDependencyAllowlist = actualDependencies;
    snapshot.generatedAt = new Date().toISOString();
    fs.writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`);
    console.log(
      `Updated reviewed baselines: ${actualInventory.length} endpoints and ${actualDependencies.length} module dependency directions.`,
    );
    return 0;
  }

  const expectedInventory = snapshot.routeSecurityInventory;
  const allowedDependencyEntries = snapshot.moduleDependencyAllowlist ?? [];
  const allowedDependencies = new Set(
    Array.isArray(allowedDependencyEntries)
      ? allowedDependencyEntries
      : Object.entries(allowedDependencyEntries).flatMap(([source, targets]) =>
          targets.map((target) => `${source}->${target}`),
        ),
  );
  const newDependencies = findUnapprovedDependencies(
    actualDependencies,
    allowedDependencies,
  );
  const inventoryMatches =
    expectedInventory?.sourceFingerprint ===
    actualRouteBaseline.sourceFingerprint;

  if (printJson) {
    console.log(JSON.stringify(actualInventory, null, 2));
  }
  if (newDependencies.length > 0) {
    console.error(
      `Unapproved cross-module dependencies:\n${newDependencies.map((dependency) => `  - ${dependency}`).join('\n')}`,
    );
  }
  if (!inventoryMatches) {
    console.error(
      'Endpoint inventory or security metadata differs from the reviewed baseline. Review the generated inventory, then update scripts/.api-snapshot.json with --update-baseline.',
    );
  }
  if (newDependencies.length > 0 || !inventoryMatches) return 1;
  if (!printJson) {
    console.log(
      `Repository security baselines are current (${actualInventory.length} endpoints, ${actualDependencies.length} approved module dependency directions).`,
    );
  }
  return 0;
}

if (require.main === module) {
  try {
    process.exitCode = run();
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : String(error),
    );
    process.exitCode = 1;
  }
}

module.exports = {
  classifyNextSource,
  normalizeRoutePath,
  routePathFromFile,
  exportedNextMethods,
  findUnapprovedDependencies,
  run,
};

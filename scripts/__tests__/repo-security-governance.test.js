const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const {
  classifyNextSource,
  exportedNextMethods,
  findUnapprovedDependencies,
  normalizeRoutePath,
  routePathFromFile,
} = require('../repo-security-governance');

test('normalizes controller paths without introducing duplicate separators', () => {
  assert.equal(normalizeRoutePath('api/', '/users/', ':id'), '/api/users/:id');
});

test('maps Next dynamic segments and omits route groups from paths', () => {
  const appRoot = path.resolve('xconfess-frontend/app');
  const file = path.join(appRoot, '(account)', 'api', 'users', '[id]', 'route.ts');
  assert.equal(routePathFromFile(file, appRoot), '/api/users/:id');
});

test('records exported Next HTTP handlers', () => {
  const source = ts.createSourceFile(
    'route.ts',
    'export async function GET() {} export const POST = async () => {};',
    ts.ScriptTarget.Latest,
    true,
  );
  assert.deepEqual(exportedNextMethods(source), ['GET', 'POST']);
});

test('extracts only authentication and rate-limit helper names from Next routes', () => {
  assert.deepEqual(
    classifyNextSource(
      'await requireAuth(request); await rateLimit(request); return Response.json({ ok: true });',
    ),
    { authentication: ['requireAuth'], rateLimit: ['rateLimit'] },
  );
});

test('distinguishes a route with auth and rate-limit helpers from a public route', () => {
  assert.notDeepEqual(
    classifyNextSource('await requireAuth(request);'),
    classifyNextSource('return Response.json({ ok: true });'),
  );
});

test('rejects new cross-module dependency directions absent from the allowlist', () => {
  assert.deepEqual(
    findUnapprovedDependencies(
      ['messages->user', 'messages->admin'],
      new Set(['messages->user']),
    ),
    ['messages->admin'],
  );
});

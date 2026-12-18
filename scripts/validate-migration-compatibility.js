#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const MIGRATIONS = path.join(ROOT, 'xconfess-backend', 'src', 'migrations');
const MANIFEST = path.join(ROOT, 'deployments', 'migration-compatibility.json');

function validate(root = ROOT) {
  const migrationsDir = path.join(root, 'xconfess-backend', 'src', 'migrations');
  const manifestPath = path.join(root, 'deployments', 'migration-compatibility.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const errors = [];
  const files = fs.readdirSync(migrationsDir).filter((file) => file.endsWith('.ts')).sort();
  const declared = manifest.migrations || {};
  for (const file of files) {
    if (!declared[file]) {
      errors.push(`Missing compatibility declaration: ${file}`);
      continue;
    }
    const entry = declared[file];
    for (const phase of ['expand', 'contract']) {
      if (!entry[phase]?.application_versions) errors.push(`Missing ${phase} application_versions: ${file}`);
    }
  }
  for (const file of Object.keys(declared)) {
    if (!files.includes(file)) errors.push(`Compatibility declaration has no migration: ${file}`);
  }
  if (manifest.schema_version !== 1) errors.push('migration compatibility schema_version must be 1');
  return { ok: errors.length === 0, errors };
}

function main() {
  try {
    const result = validate();
    if (!result.ok) {
      for (const error of result.errors) console.error(`FAIL: ${error}`);
      return 1;
    }
    console.log('Migration compatibility metadata valid.');
    return 0;
  } catch (error) {
    console.error(error.message);
    return 1;
  }
}

if (require.main === module) process.exitCode = main();
module.exports = { validate };

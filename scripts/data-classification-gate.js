#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REGISTRY_PATH = path.join(ROOT, 'docs/data-classification-registry.json');
const registry = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
const DATA_CLASSIFICATIONS = new Set([
  'public',
  'operational',
  'personal',
  'sensitive',
  'credential',
  'on-chain',
]);
const baseRef = process.env.GITHUB_BASE_REF
  ? `origin/${process.env.GITHUB_BASE_REF}`
  : 'origin/main';

function git(args) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function readBaseFile(filePath) {
  const revisionPath = `${baseRef}:${filePath}`;
  try {
    return git(['show', revisionPath]);
  } catch (showError) {
    try {
      git(['cat-file', '-e', revisionPath]);
    } catch {
      return '';
    }
    throw showError;
  }
}

function columnDefinitions(source) {
  const definitions = new Map();
  const decorator = /@(Column|PrimaryColumn|PrimaryGeneratedColumn|CreateDateColumn|UpdateDateColumn)\s*\(/g;
  let match;

  while ((match = decorator.exec(source)) !== null) {
    let depth = 1;
    let cursor = decorator.lastIndex;
    let quote = null;
    for (; cursor < source.length && depth > 0; cursor += 1) {
      const character = source[cursor];
      if (quote) {
        if (character === quote && source[cursor - 1] !== '\\') quote = null;
      } else if (character === "'" || character === '"' || character === '`') {
        quote = character;
      } else if (character === '(') {
        depth += 1;
      } else if (character === ')') {
        depth -= 1;
      }
    }

    const remainder = source.slice(cursor);
    const property = remainder.match(/^\s*([A-Za-z_$][\w$]*)\s*[!?]?\s*:/);
    if (property) {
      const semicolon = remainder.indexOf(';', property[0].length);
      const declarationEnd =
        semicolon === -1
          ? property[0].length
          : semicolon + 1;
      definitions.set(
        property[1],
        source.slice(match.index, cursor + declarationEnd).trim(),
      );
    }
    decorator.lastIndex = cursor;
  }
  return definitions;
}

function changedColumnNames(baseSource, currentSource) {
  const baseColumns = columnDefinitions(baseSource);
  const currentColumns = columnDefinitions(currentSource);
  return [...new Set([...baseColumns.keys(), ...currentColumns.keys()])].filter(
    (name) => baseColumns.get(name) !== currentColumns.get(name),
  );
}

function columnNames(source) {
  return [...columnDefinitions(source).keys()];
}

function decoratorArguments(definition) {
  const opening = definition.indexOf('(');
  if (opening === -1) return '';
  let depth = 1;
  let quote = null;
  for (let cursor = opening + 1; cursor < definition.length; cursor += 1) {
    const character = definition[cursor];
    if (quote) {
      if (character === quote && definition[cursor - 1] !== '\\') quote = null;
    } else if (character === "'" || character === '"' || character === '`') {
      quote = character;
    } else if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
      if (depth === 0) return definition.slice(opening + 1, cursor);
    }
  }
  return '';
}

function entityColumnMetadata(source) {
  return [...columnDefinitions(source)].map(([property, definition]) => {
    const options = decoratorArguments(definition);
    const declaredName = options.match(/\bname\s*:\s*(['"`])([^'"`]+)\1/);
    return {
      property,
      column: declaredName
        ? declaredName[2]
        : property.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
      options,
    };
  });
}

function entityTableName(source) {
  const entityDecorator = source.match(/@Entity\s*\(/);
  if (!entityDecorator) return '';
  const args = decoratorArguments(source.slice(entityDecorator.index));
  const named = args.match(/\bname\s*:\s*(['"`])([^'"`]+)\1/);
  const positional = args.match(/^\s*(['"`])([^'"`]+)\1/);
  if (named) return named[2];
  if (positional) return positional[2];
  const className = source.match(/\bclass\s+([A-Za-z_$][\w$]*)/);
  return className
    ? className[1].replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`).replace(/^_/, '')
    : '';
}

function encryptedColumns(source) {
  const columns = entityColumnMetadata(source);
  const markerBasedEncryption = columns.some(({ property, column }) =>
    /^is_?encrypted$/i.test(property) || /^is_?encrypted$/i.test(column),
  );
  const encrypted = columns.filter(({ property, column, options }) => {
    if (/^is_?encrypted$/i.test(property) || /^is_?encrypted$/i.test(column)) {
      return false;
    }
    return (
      /encrypted|ciphertext|cipher_text|wrapped_?dek/i.test(`${property} ${column}`) ||
      /\b(?:transformer|type)\s*:\s*[^,}\n]*(?:encrypt|cipher)/i.test(options)
    );
  });
  if (markerBasedEncryption) {
    encrypted.push(
      ...columns.filter(({ options }) =>
        /\btype\s*:\s*['"`]text['"`]/i.test(options),
      ),
    );
  }
  if (encrypted.length === 0) return [];

  const payloads = [...encrypted];
  const prefixes = payloads.flatMap(({ property, column }) => {
    const propertyPrefix = property.replace(/(?:Encrypted|Ciphertext|Cipher)$/i, '');
    const columnPrefix = column.replace(/_(?:encrypted|ciphertext|cipher_text|cipher)$/i, '');
    return [propertyPrefix, columnPrefix].filter(Boolean);
  });
  const companions = columns.filter(({ property, column }) =>
    [property, column].some((name) =>
      /^(?:key_?version|encryption_?version|migration_?status)$/i.test(name),
    ) ||
    prefixes.some((prefix) => {
      const propertyName = property.toLowerCase();
      const columnName = column.toLowerCase();
      const normalizedPrefix = prefix.toLowerCase().replace(/_/g, '');
      return (
        new RegExp(`^${normalizedPrefix}(?:iv|tag|nonce|authtag)$`).test(propertyName.replace(/_/g, '')) ||
        new RegExp(`^${prefix}_(?:iv|tag|nonce|auth_tag)$`, 'i').test(columnName)
      );
    }),
  );
  return [...new Map([...encrypted, ...companions].map((item) => [item.property, item])).values()];
}

function migrationAddsColumn(source, column, table) {
  return migrationCoversTable(source, table) && migrationAddsNamedColumn(source, column);
}

function migrationAddsNamedColumn(source, column) {
  const addedColumns = [
    ...source.matchAll(
      /\bADD\s+COLUMN\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?["'`]?([A-Za-z_]\w*)/gi,
    ),
  ].map((match) => match[1]);
  if (
    addedColumns.some((name) => name.toLowerCase() === column.toLowerCase()) ||
    (/\bCREATE\s+TABLE\b/i.test(source) &&
      migrationColumns(source).some((name) => name.toLowerCase() === column.toLowerCase()))
  ) {
    return true;
  }
  const escaped = column.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `\\baddColumn\\b[\\s\\S]*?\\bname\\s*:\\s*['"\`]${escaped}['"\`]`,
    'i',
  ).test(source);
}

function migrationCoversTable(source, table) {
  if (!table) return true;
  const escaped = table.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?:\\b(?:ALTER|CREATE)\\s+TABLE\\s+|\\bUPDATE\\s+|\\baddColumn\\s*\\(\\s*)["'\`]?${escaped}["'\`]?`,
    'i',
  ).test(source);
}

function validateEncryptedEntity(filePath, source, entry, options = {}) {
  const detected = encryptedColumns(source);
  if (detected.length === 0) return [];

  const errors = [];
  if (!hasOwner(entry)) {
    errors.push(`${filePath}: encrypted fields require a classification registry owner`);
    return errors;
  }
  if (!entry.fields || typeof entry.fields !== 'object') {
    errors.push(`${filePath}: encrypted fields require a field classification map (${entry.owner})`);
    return errors;
  }

  const encryption = entry.encryption;
  if (!encryption || !Array.isArray(encryption.fields)) {
    errors.push(`${filePath}: encrypted fields are not registered (${entry.owner})`);
  }

  const metadata = entityColumnMetadata(source);
  const table = entityTableName(source);
  const keyVersion = encryption?.keyVersionField;
  const keyVersionMode = encryption?.keyVersionMode;
  if (keyVersionMode === 'column') {
    const keyVersionMetadata = metadata.find((item) => item.property === keyVersion);
    if (!keyVersionMetadata) {
      errors.push(`${filePath}: encrypted fields require a registered TypeORM key-version field`);
    } else if (!detected.some((item) => item.property === keyVersion)) {
      detected.push(keyVersionMetadata);
    }
  } else if (keyVersionMode !== 'external') {
    errors.push(`${filePath}: encrypted fields require a documented column or external key-version policy`);
  }

  for (const { property } of detected) {
    if (!hasClassification(entry.fields[property])) {
      errors.push(`${filePath}.${property}: missing data classification (${entry.owner})`);
    }
    if (!encryption || !encryption.fields?.includes(property)) {
      errors.push(`${filePath}.${property}: encrypted field is not registered (${entry.owner})`);
    }
  }

  const policyPath = encryption?.keyVersionPolicy;
  const policy = options.readPolicy?.(policyPath);
  if (
    typeof policyPath !== 'string' ||
    !policy ||
    !/key-version policy/i.test(policy)
  ) {
    errors.push(`${filePath}: encrypted fields require a documented key-version policy`);
  }

  const baseEncrypted = new Map(
    encryptedColumns(options.baseSource || '').map((item) => [item.property, item.column]),
  );
  const currentByProperty = new Map(metadata.map((item) => [item.property, item]));
  for (const { property, column } of detected) {
    const coverage = encryption?.migrationCoverage?.[property];
    if (!coverage) {
      errors.push(`${filePath}.${property}: missing migration coverage`);
      continue;
    }
    if (coverage.mode === 'baseline') {
      if (baseEncrypted.get(property) !== column) {
        errors.push(`${filePath}.${property}: baseline coverage cannot cover a new or changed encrypted field`);
      }
      continue;
    }
    if (typeof coverage.path !== 'string') {
      errors.push(`${filePath}.${property}: missing migration coverage`);
      continue;
    }

    const migration = options.readMigration?.(coverage.path);
    if (!migration) {
      errors.push(`${filePath}.${property}: migration coverage file not found (${coverage.path})`);
      continue;
    }

    const baseHasField = baseEncrypted.get(property) === column;
    if (coverage.mode === 'key-version-backfill') {
      const versionColumn = currentByProperty.get(keyVersion)?.column;
      const escapedVersionColumn = versionColumn?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const backfillIsPresent =
        baseHasField &&
        versionColumn &&
        migrationCoversTable(migration, table) &&
        new RegExp(
          `\\bUPDATE\\b[\\s\\S]*?\\bSET\\b[\\s\\S]*?\\b${escapedVersionColumn}\\b[\\s\\S]*?\\bWHERE\\b[\\s\\S]*?\\b${escapedVersionColumn}\\b[\\s\\S]*?\\bIS\\s+NULL\\b`,
          'i',
        ).test(migration);
      if (!backfillIsPresent) {
        errors.push(`${filePath}.${property}: key-version backfill does not cover this existing field`);
      }
    } else if (coverage.mode === 'schema') {
      if (baseHasField || !migrationAddsColumn(migration, column, table)) {
        errors.push(`${filePath}.${property}: migration does not cover the encrypted column ${column}`);
      }
    } else if (coverage.mode === 'migration') {
      if (!migrationAddsColumn(migration, column, table)) {
        errors.push(`${filePath}.${property}: migration does not cover the encrypted column ${column}`);
      }
    } else {
      errors.push(`${filePath}.${property}: migration coverage must declare baseline, schema, migration, or key-version-backfill mode`);
    }
  }
  return errors;
}

function migrationColumns(source) {
  const addedColumns = [
    ...source.matchAll(
      /\b(?:ADD|ALTER|DROP)\s+COLUMN\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?["'`]?([A-Za-z_]\w*)/gi,
    ),
  ].map((match) => match[1]);
  const createTable = /\bCREATE\s+TABLE\b/gi;
  let match;
  while ((match = createTable.exec(source)) !== null) {
    const opening = source.indexOf('(', createTable.lastIndex);
    if (opening === -1) continue;
    let depth = 1;
    let cursor = opening + 1;
    let quote = null;
    for (; cursor < source.length && depth > 0; cursor += 1) {
      const character = source[cursor];
      if (quote) {
        if (character === quote && source[cursor - 1] !== '\\') quote = null;
      } else if (character === "'" || character === '"' || character === '`') {
        quote = character;
      } else if (character === '(') {
        depth += 1;
      } else if (character === ')') {
        depth -= 1;
      }
    }

    const body = source.slice(opening + 1, cursor - 1);
    let segment = '';
    depth = 0;
    quote = null;
    const columns = [];
    for (const character of body) {
      if (quote) {
        segment += character;
        if (character === quote) quote = null;
      } else if (character === "'" || character === '"' || character === '`') {
        quote = character;
        segment += character;
      } else if (character === '(') {
        depth += 1;
        segment += character;
      } else if (character === ')') {
        depth -= 1;
        segment += character;
      } else if (character === ',' && depth === 0) {
        columns.push(segment);
        segment = '';
      } else {
        segment += character;
      }
    }
    columns.push(segment);

    for (const definition of columns) {
      const column = definition.trim().match(
        /^["'`]?([A-Za-z_]\w*)["'`]?\s+(?!CONSTRAINT\b|PRIMARY\b|UNIQUE\b|CHECK\b|FOREIGN\b)/i,
      );
      if (column) addedColumns.push(column[1]);
    }
    createTable.lastIndex = cursor;
  }
  return [...new Set(addedColumns)];
}

function hasOwner(entry) {
  return entry && typeof entry.owner === 'string' && entry.owner.trim().length > 0;
}

function hasClassification(value) {
  return typeof value === 'string' && DATA_CLASSIFICATIONS.has(value);
}

function run() {
  const changedPaths = git([
    'diff',
    '--name-only',
    '--diff-filter=ACMRTD',
    `${baseRef}...HEAD`,
  ])
    .split('\n')
    .filter(Boolean);

  const errors = [];
  const entityRoot = path.join(ROOT, 'xconfess-backend/src');
  const entityFiles = [];
  function collectEntityFiles(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) collectEntityFiles(absolutePath);
      else if (entry.isFile() && /\.entity\.ts$/.test(entry.name)) entityFiles.push(absolutePath);
    }
  }
  if (fs.existsSync(entityRoot)) collectEntityFiles(entityRoot);

  for (const absolutePath of entityFiles) {
    const filePath = path.relative(ROOT, absolutePath).split(path.sep).join('/');
    const source = fs.readFileSync(absolutePath, 'utf8');
    const baseSource = encryptedColumns(source).length > 0 ? readBaseFile(filePath) : '';
    const entry = registry.entities[filePath];
    errors.push(
      ...validateEncryptedEntity(filePath, source, entry, {
        baseSource,
        readPolicy(policyPath) {
          if (typeof policyPath !== 'string') return '';
          const policyFile = path.resolve(
            ROOT,
            'docs',
            policyPath.replace(/^docs\//, '').split('#')[0],
          );
          if (!policyFile.startsWith(`${path.join(ROOT, 'docs')}${path.sep}`)) return '';
          return fs.existsSync(policyFile) ? fs.readFileSync(policyFile, 'utf8') : '';
        },
        readMigration(migrationPath) {
          if (typeof migrationPath !== 'string') return '';
          const absoluteMigration = path.resolve(ROOT, migrationPath);
          const migrationRoots = [
            path.join(ROOT, 'xconfess-backend/src/migrations'),
            path.join(ROOT, 'xconfess-backend/migrations'),
          ];
          if (
            !migrationRoots.some((migrationRoot) =>
              absoluteMigration.startsWith(`${migrationRoot}${path.sep}`),
            )
          ) {
            return '';
          }
          return fs.existsSync(absoluteMigration)
            ? fs.readFileSync(absoluteMigration, 'utf8')
            : '';
        },
      }),
    );
  }

  for (const filePath of changedPaths) {
    if (/\.entity\.ts$/.test(filePath)) {
      const entry = registry.entities[filePath];
      if (!hasOwner(entry)) {
        errors.push(`${filePath}: missing classification registry owner`);
        continue;
      }
      if (!entry.fields || typeof entry.fields !== 'object') {
        errors.push(`${filePath}: missing field classification map (${entry.owner})`);
        continue;
      }

      const currentPath = path.join(ROOT, filePath);
      const currentSource = fs.existsSync(currentPath)
        ? fs.readFileSync(currentPath, 'utf8')
        : '';
      const changedColumns = changedColumnNames(
        readBaseFile(filePath),
        currentSource,
      );
      for (const name of changedColumns) {
        if (!hasClassification(entry.fields[name])) {
          errors.push(
            `${filePath}.${name}: missing data classification and owning module (${entry.owner})`,
          );
        }
      }
    }

    if (/\/migrations\/.*\.(ts|js)$/.test(filePath)) {
      const entry = registry.migrations[filePath];
      if (!hasOwner(entry)) {
        errors.push(`${filePath}: missing classification registry owner`);
        continue;
      }
      if (!hasClassification(entry.classification)) {
        errors.push(`${filePath}: missing migration data classification (${entry.owner})`);
      }
      if (!entry.fields || typeof entry.fields !== 'object') {
        errors.push(`${filePath}: missing field classification map (${entry.owner})`);
        continue;
      }
      const currentPath = path.join(ROOT, filePath);
      const source = fs.existsSync(currentPath)
        ? fs.readFileSync(currentPath, 'utf8')
        : readBaseFile(filePath);
      for (const name of migrationColumns(source)) {
        if (!hasClassification(entry.fields[name])) {
          errors.push(
            `${filePath}.${name}: missing data classification and owning module (${entry.owner})`,
          );
        }
      }
    }
  }

  if (errors.length > 0) {
    console.error('data-classification-gate: blocked undocumented data changes:');
    for (const error of errors) console.error(`  - ${error}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `data-classification-gate: checked ${changedPaths.length} changed file(s); no missing classifications.`,
  );
}

if (require.main === module) {
  try {
    run();
  } catch (error) {
    console.error(
      `data-classification-gate: unable to inspect changes against ${baseRef}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    process.exitCode = 1;
  }
}

module.exports = {
  changedColumnNames,
  columnNames,
  decoratorArguments,
  entityColumnMetadata,
  entityTableName,
  encryptedColumns,
  migrationAddsColumn,
  migrationCoversTable,
  validateEncryptedEntity,
  migrationColumns,
  hasOwner,
  hasClassification,
};

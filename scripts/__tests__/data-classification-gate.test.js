'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  changedColumnNames,
  columnNames,
  entityColumnMetadata,
  entityTableName,
  encryptedColumns,
  migrationAddsColumn,
  migrationCoversTable,
  migrationColumns,
  hasOwner,
  hasClassification,
  validateEncryptedEntity,
} = require('../data-classification-gate');

describe('data classification gate parsers', () => {
  it('finds decorated entity properties, including multiline column options', () => {
    const entity = `
      @Column({
        name: 'email_encrypted',
        type: 'text',
      })
      emailEncrypted!: string;
      @Column()
      username!: string;
    `;

    assert.deepEqual(columnNames(entity), ['emailEncrypted', 'username']);
  });

  it('resolves TypeORM column names and finds encrypted fields with version companions', () => {
    const entity = `
      @Column({ name: 'body_ciphertext', type: 'text' })
      encryptedBody!: string;
      @Column({ name: 'key_version', type: 'varchar' })
      keyVersion!: string;
      @Column({ name: 'migration_status', type: 'varchar' })
      migrationStatus!: string;
      @Column({ name: 'display_name', type: 'text' })
      displayName!: string;
    `;

    assert.deepEqual(
      entityColumnMetadata(entity).map(({ property, column }) => [property, column]),
      [
        ['encryptedBody', 'body_ciphertext'],
        ['keyVersion', 'key_version'],
        ['migrationStatus', 'migration_status'],
        ['displayName', 'display_name'],
      ],
    );
    assert.deepEqual(
      encryptedColumns(entity).map(({ property }) => property),
      ['encryptedBody', 'keyVersion', 'migrationStatus'],
    );
    assert.deepEqual(
      encryptedColumns(`
        @Column({ type: 'text', transformer: encryptedTransformer })
        privateNote!: string;
      `).map(({ property }) => property),
      ['privateNote'],
    );
    assert.deepEqual(
      encryptedColumns(`
        @Column({ name: 'email_encrypted', type: 'text' })
        emailEncrypted!: string;
        @Column({ name: 'email_iv', type: 'varchar' })
        emailIv!: string;
        @Column({ name: 'email_tag', type: 'varchar' })
        emailTag!: string;
      `).map(({ property }) => property),
      ['emailEncrypted', 'emailIv', 'emailTag'],
    );
    assert.deepEqual(
      encryptedColumns(`
        @Column({ type: 'text' })
        content!: string;
        @Column({ default: true })
        isEncrypted!: boolean;
        @Column({ type: 'text', nullable: true })
        replyContent!: string | null;
      `).map(({ property }) => property),
      ['content', 'replyContent'],
    );
  });

  it('accepts registered encrypted fields with key-version policy and migration coverage', () => {
    const entityPath = 'xconfess-backend/src/example/entities/note.entity.ts';
    const entity = `
      @Entity('notes')
      @Column({ name: 'note_ciphertext', type: 'text' })
      noteCiphertext!: string;
      @Column({ name: 'key_version', type: 'varchar' })
      keyVersion!: string;
    `;
    const migration = `
      ALTER TABLE "notes" ADD COLUMN "note_ciphertext" text;
      ALTER TABLE "notes" ADD COLUMN "key_version" varchar;
    `;
    const entry = {
      owner: 'notes',
      fields: { noteCiphertext: 'sensitive', keyVersion: 'operational' },
      encryption: {
        fields: ['noteCiphertext', 'keyVersion'],
        keyVersionField: 'keyVersion',
        keyVersionMode: 'column',
        keyVersionPolicy: 'docs/key-policy.md#key-version-policy',
        migrationCoverage: {
          noteCiphertext: { path: 'add-note-columns.ts', mode: 'schema' },
          keyVersion: { path: 'add-note-columns.ts', mode: 'schema' },
        },
      },
    };

    assert.equal(entityTableName(entity), 'notes');
    assert.equal(migrationAddsColumn(migration, 'note_ciphertext'), true);
    assert.equal(migrationCoversTable(migration, 'notes'), true);
    assert.deepEqual(
      validateEncryptedEntity(entityPath, entity, entry, {
        readPolicy: () => '## Key-version policy\nNew writes use the active key.',
        readMigration: () => migration,
      }),
      [],
    );
  });

  it('requires an existing encrypted field migration to backfill its entity key version', () => {
    const entityPath = 'xconfess-backend/src/example/entities/note.entity.ts';
    const entity = `
      @Entity('notes')
      @Column({ name: 'note_ciphertext', type: 'text' })
      noteCiphertext!: string;
      @Column({ name: 'key_version', type: 'varchar' })
      keyVersion!: string;
    `;
    const migration =
      "UPDATE \"notes\" SET \"key_version\" = 'v1' WHERE \"key_version\" IS NULL;";
    const entry = {
      owner: 'notes',
      fields: { noteCiphertext: 'sensitive', keyVersion: 'operational' },
      encryption: {
        fields: ['noteCiphertext', 'keyVersion'],
        keyVersionField: 'keyVersion',
        keyVersionPolicy: 'docs/key-policy.md#key-version-policy',
        migrationCoverage: {
          noteCiphertext: { path: 'backfill.ts', mode: 'key-version-backfill' },
          keyVersion: { path: 'backfill.ts', mode: 'key-version-backfill' },
        },
      },
    };

    assert.deepEqual(
      validateEncryptedEntity(entityPath, entity, entry, {
        baseSource: entity,
        readPolicy: () => '## Key-version policy',
        readMigration: () => migration,
      }),
      [],
    );
    assert.equal(migrationCoversTable(migration, 'other_table'), false);
  });

  it('allows registered baseline fields only when they already exist in the base entity', () => {
    const entityPath = 'xconfess-backend/src/example/entities/anonymous-user.entity.ts';
    const entity = `
      @Column({ type: 'text', nullable: true })
      encryptedKeyBackup!: string | null;
    `;
    const entry = {
      owner: 'user',
      fields: { encryptedKeyBackup: 'sensitive' },
      encryption: {
        fields: ['encryptedKeyBackup'],
        keyVersionMode: 'external',
        keyVersionPolicy: 'docs/message-e2e-encryption.md#key-version-policy',
        migrationCoverage: {
          encryptedKeyBackup: { mode: 'baseline' },
        },
      },
    };
    const options = {
      baseSource: entity,
      readPolicy: () => '## Key-version policy',
    };

    assert.deepEqual(validateEncryptedEntity(entityPath, entity, entry, options), []);
    assert.ok(
      validateEncryptedEntity(entityPath, entity, entry, { ...options, baseSource: '' }).some(
        (error) => error.includes('baseline coverage cannot cover a new or changed encrypted field'),
      ),
    );
  });

  it('rejects unregistered encrypted fields and missing migration coverage', () => {
    const entityPath = 'xconfess-backend/src/example/entities/note.entity.ts';
    const entity = `
      @Column({ name: 'note_ciphertext', type: 'text' })
      noteCiphertext!: string;
      @Column({ name: 'key_version', type: 'varchar' })
      keyVersion!: string;
    `;
    const errors = validateEncryptedEntity(
      entityPath,
      entity,
      {
        owner: 'notes',
        fields: { keyVersion: 'operational' },
        encryption: {
          fields: ['keyVersion'],
          keyVersionField: 'keyVersion',
          keyVersionMode: 'column',
          keyVersionPolicy: 'docs/key-policy.md',
          migrationCoverage: {
            keyVersion: { path: 'migration.ts', mode: 'schema' },
          },
        },
      },
      {
        readPolicy: () => '',
        readMigration: () => 'ALTER TABLE "notes" ADD COLUMN "key_version" varchar;',
      },
    );

    assert.ok(errors.some((error) => error.includes('noteCiphertext: missing data classification')));
    assert.ok(errors.some((error) => error.includes('noteCiphertext: encrypted field is not registered')));
    assert.ok(errors.some((error) => error.includes('noteCiphertext: missing migration coverage')));
    assert.ok(errors.some((error) => error.includes('documented key-version policy')));
  });

  it('detects changed field definitions as well as added fields', () => {
    const before = `
      @Column({ type: 'text' })
      privateNote!: string;
    `;
    const after = `
      @Column({ type: 'text', select: false })
      privateNote!: string;
      @PrimaryGeneratedColumn('uuid')
      id!: string;
    `;

    assert.deepEqual(changedColumnNames(before, after), [
      'privateNote',
      'id',
    ]);
  });

  it('finds added and created table columns in migration SQL', () => {
    const migration = `
      ALTER TABLE "users" ADD COLUMN "support_flag" boolean;
      CREATE TABLE "sample_cases" (
        "id" uuid PRIMARY KEY,
        "label" varchar(32) NOT NULL,
        CONSTRAINT "sample_cases_pk" PRIMARY KEY ("id")
      );
    `;

    assert.deepEqual(migrationColumns(migration), [
      'support_flag',
      'id',
      'label',
    ]);
  });

  it('requires a non-empty owning module', () => {
    assert.equal(hasOwner({ owner: 'moderation' }), true);
    assert.equal(hasOwner({ owner: ' ' }), false);
    assert.equal(hasOwner(undefined), undefined);
    assert.equal(hasClassification('sensitive'), true);
    assert.equal(hasClassification('uncategorized'), false);
  });
});

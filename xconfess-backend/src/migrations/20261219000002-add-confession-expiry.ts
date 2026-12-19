import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddConfessionExpiry20261219000002
  implements MigrationInterface
{
  name = 'AddConfessionExpiry20261219000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "anonymous_confessions"
      ADD COLUMN IF NOT EXISTS "expiry_policy" varchar(16) NOT NULL DEFAULT 'never',
      ADD COLUMN IF NOT EXISTS "expires_at" timestamptz;
      CREATE INDEX IF NOT EXISTS "IDX_anonymous_confessions_expires_at"
        ON "anonymous_confessions" ("expires_at");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_anonymous_confessions_expires_at";
      ALTER TABLE "anonymous_confessions"
      DROP COLUMN IF EXISTS "expires_at",
      DROP COLUMN IF EXISTS "expiry_policy";
    `);
  }
}

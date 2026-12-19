import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTopicNotificationPreferences20261219000001
  implements MigrationInterface
{
  name = 'AddTopicNotificationPreferences20261219000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "notification_preferences"
      ADD COLUMN IF NOT EXISTS "topic_preferences" jsonb NOT NULL DEFAULT '{}'::jsonb;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "notification_preferences"
      DROP COLUMN IF EXISTS "topic_preferences";
    `);
  }
}

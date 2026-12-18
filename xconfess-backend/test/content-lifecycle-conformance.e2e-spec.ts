import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AnonymousConfession } from '../src/confession/entities/confession.entity';
import { AnonymousUser } from '../src/user/entities/anonymous-user.entity';
import { ConfessionService } from '../src/confession/confession.service';
import { ModerationStatus } from '../src/moderation/ai-moderation.service';
import { ConfigService } from '@nestjs/config';
import { encryptConfession } from '../src/utils/confession-encryption';
import { DataExportService } from '../src/data-export/data-export.service';
import { ExportRequest } from '../src/data-export/entities/export-request.entity';
import { CacheService } from '../src/cache/cache.service';

describe('Content lifecycle conformance (PostgreSQL and Redis e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let confessionService: ConfessionService;
  let dataExportService: DataExportService;
  let confessionId: string | undefined;
  let anonymousUserId: string | undefined;
  let exportId: string | undefined;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = app.get(DataSource);
    confessionService = app.get(ConfessionService);
    dataExportService = app.get(DataExportService);
  }, 30000);

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      if (confessionId && app) {
        const cache = app.get(CacheService);
        await cache.del(
          cache.buildKey('confessions', 'no-cursor', 1, 50, 'all', 'recent', 'anon'),
        );
      }
      if (exportId) await dataSource.getRepository(ExportRequest).delete(exportId);
      if (confessionId) {
        await dataSource.getRepository(AnonymousConfession).delete(confessionId);
      }
      if (anonymousUserId) {
        await dataSource.getRepository(AnonymousUser).delete(anonymousUserId);
      }
    }
    await app?.close();
  });

  it('keeps moderated, archived, deleted, and expired export records out of active views', async () => {
    const config = app.get(ConfigService);
    const anonymousUsers = dataSource.getRepository(AnonymousUser);
    const confessions = dataSource.getRepository(AnonymousConfession);
    const anonymousUser = await anonymousUsers.save(anonymousUsers.create({}));
    anonymousUserId = anonymousUser.id;
    const confession = await confessions.save(
      confessions.create({
        message: encryptConfession(
          'Synthetic lifecycle fixture; no real user content.',
          config.get<string>('app.confessionAesKey', ''),
        ),
        anonymousUserId: anonymousUser.id,
        anonymousUser,
        moderationStatus: ModerationStatus.APPROVED,
        isDeleted: false,
        isHidden: false,
      }),
    );
    confessionId = confession.id;

    const initialFeed = await confessionService.getConfessions({
      page: 1,
      limit: 50,
    });
    expect(initialFeed.data.some((item) => item.id === confession.id)).toBe(true);

    await confessionService.updateModerationStatus(
      confession.id,
      ModerationStatus.REJECTED,
      'synthetic-moderator',
    );
    const moderatedFeed = await confessionService.getConfessions({
      page: 1,
      limit: 50,
    });
    expect(moderatedFeed.data.some((item) => item.id === confession.id)).toBe(false);

    await confessionService.updateModerationStatus(
      confession.id,
      ModerationStatus.APPROVED,
      'synthetic-moderator',
    );
    const approvedFeed = await confessionService.getConfessions({
      page: 1,
      limit: 50,
    });
    expect(approvedFeed.data.some((item) => item.id === confession.id)).toBe(true);

    await confessionService.remove(confession.id, 'synthetic-test');
    const archive = await confessionService.getDeletedConfessions(1, 50, {
      role: 'admin',
    });
    expect(archive.data.some((item) => item.id === confession.id)).toBe(true);

    const activeFeed = await confessionService.getConfessions({
      page: 1,
      limit: 50,
    });
    expect(activeFeed.data.some((item) => item.id === confession.id)).toBe(false);

    await confessionService.restore(confession.id, { role: 'admin' });
    const restoredFeed = await confessionService.getConfessions({
      page: 1,
      limit: 50,
    });
    expect(restoredFeed.data.some((item) => item.id === confession.id)).toBe(true);

    const exportRepository = dataSource.getRepository(ExportRequest);
    const expiredExport = await exportRepository.save(
      exportRepository.create({
        userId: 'synthetic-lifecycle-user',
        status: 'READY',
        downloadTokenHash: null,
      }),
    );
    exportId = expiredExport.id;
    await exportRepository.update(expiredExport.id, {
      createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
    });
    const history = await dataExportService.getExportHistory(
      'synthetic-lifecycle-user',
    );
    expect(history.find((item) => item.id === expiredExport.id)?.status).toBe(
      'EXPIRED',
    );
  }, 30000);
});

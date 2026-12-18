import { DataExportService } from '../src/data-export/data-export.service';
import { User } from '../src/user/entities/user.entity';
import { createDataExportOwnershipFixture } from './utils/data-export-ownership.factory';

describe('data export ownership fixtures', () => {
  it('exports only owner-linked records and keeps third-party relationships out', async () => {
    const fixture = createDataExportOwnershipFixture();
    const queryBuilders: Record<string, { where: jest.Mock }> = {};

    const createQueryBuilder = (
      key: string,
      records: Record<string, any>[],
      ownerPredicate: (record: Record<string, any>, ownerId: string) => boolean,
    ) => {
      const builder = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getMany: jest.fn(async () => records.filter((record) =>
          ownerPredicate(record, fixture.owner.id),
        )),
      };
      queryBuilders[key] = builder;
      return builder;
    };

    const repositories = new Map<unknown, { findOne?: jest.Mock; createQueryBuilder?: jest.Mock }>([
      [User, { findOne: jest.fn().mockResolvedValue(fixture.owner) }],
      [
        'AnonymousConfession',
        {
          createQueryBuilder: jest.fn(() =>
            createQueryBuilder(
              'confessions',
              fixture.records.confessions,
              (record, ownerId) =>
                record.anonymousUser.userLinks.some(
                  (link: { userId: number }) => String(link.userId) === ownerId,
                ),
            ),
          ),
        },
      ],
      [
        'Comment',
        {
          createQueryBuilder: jest.fn(() =>
            createQueryBuilder(
              'comments',
              fixture.records.comments,
              (record, ownerId) =>
                record.anonymousUser.userLinks.some(
                  (link: { userId: number }) => String(link.userId) === ownerId,
                ),
            ),
          ),
        },
      ],
      [
        'Message',
        {
          createQueryBuilder: jest.fn(() =>
            createQueryBuilder(
              'messages',
              fixture.records.messages,
              (record, ownerId) =>
                record.sender.userLinks.some(
                  (link: { userId: number }) => String(link.userId) === ownerId,
                ),
            ),
          ),
        },
      ],
      [
        'Tip',
        {
          createQueryBuilder: jest.fn(() =>
            createQueryBuilder(
              'tips',
              fixture.records.tips,
              (record, ownerId) =>
                record.confession.anonymousUser.userLinks.some(
                  (link: { userId: number }) => String(link.userId) === ownerId,
                ),
            ),
          ),
        },
      ],
      [
        'Report',
        {
          createQueryBuilder: jest.fn(() =>
            createQueryBuilder(
              'reports',
              fixture.records.reports,
              (record, ownerId) =>
                String(record.reporterId) === ownerId ||
                record.anonymousReporter?.userLinks.some(
                  (link: { userId: number }) => String(link.userId) === ownerId,
                ),
            ),
          ),
        },
      ],
      [
        'ModerationLog',
        {
          createQueryBuilder: jest.fn(() =>
            createQueryBuilder(
              'moderationLogs',
              fixture.records.moderationLogs,
              (record, ownerId) => record.userId === ownerId,
            ),
          ),
        },
      ],
    ]);

    const manager = {
      getRepository: jest.fn((entity: unknown) => {
        const repository = repositories.get(entity);
        if (!repository) throw new Error(`Unexpected repository: ${String(entity)}`);
        return repository;
      }),
    };
    const queryRunner = {
      connect: jest.fn(),
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(),
      rollbackTransaction: jest.fn(),
      release: jest.fn(),
      manager,
    };
    const exportRepository = {
      manager: {
        connection: { createQueryRunner: jest.fn(() => queryRunner) },
      },
    };
    const service = new DataExportService(
      exportRepository as never,
      {} as never,
      {} as never,
      { get: jest.fn() } as never,
      { logExportLifecycleEvent: jest.fn() } as never,
    );

    const result = await service.compileUserData(fixture.owner.id);
    const actualExportManifest = Object.fromEntries(
      Object.entries(fixture.expectedExportManifest).map(([category]) => [
        category,
        result[category].map((record: { id: string }) => record.id),
      ]),
    );

    expect(actualExportManifest).toEqual(fixture.expectedExportManifest);
    expect(result.comments.map((record: { id: string }) => record.id)).not.toContain(
      'fixture-foreign-comment',
    );
    expect(result.reports.map((record: { id: string }) => record.id)).not.toContain(
      'fixture-foreign-report',
    );
    const exportedRecordIds = Object.keys(fixture.expectedExportManifest).flatMap(
      (category) =>
        result[category].map((record: { id: string }) => record.id),
    );
    for (const excludedId of fixture.expectedDeletionManifest.foreignRecordIdsToPreserve) {
      expect(exportedRecordIds).not.toContain(excludedId);
    }
    const exportedJson = JSON.stringify(result);
    for (const excludedContent of [
      'Synthetic third-party confession.',
      'Synthetic public confession.',
      'Synthetic third-party comment.',
      'Synthetic third-party private message.',
    ]) {
      expect(exportedJson).not.toContain(excludedContent);
    }
    expect(queryBuilders.confessions.where).toHaveBeenCalledWith(
      'userLinks.userId = :userId',
      { userId: fixture.owner.id },
    );
    expect(queryBuilders.reports.where).toHaveBeenCalledWith(
      'report.reporterId = :userId OR userLinks.userId = :userId',
      { userId: fixture.owner.id },
    );
    expect(queryBuilders.moderationLogs.where).toHaveBeenCalledWith(
      'log.userId = :userId',
      { userId: fixture.owner.id },
    );
    expect(result.tips[0].senderAddress).toBe('[REDACTED]');
    expect(result.reports[0].resolver).toBe('[REDACTED]');
    expect(result.moderationLogs[0].reviewedBy).toBe('[REDACTED]');
  });

});

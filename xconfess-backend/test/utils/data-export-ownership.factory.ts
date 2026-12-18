import { createAnonymousOwnershipFixture } from './anonymous-ownership.factory';

export function createDataExportOwnershipFixture() {
  const ownership = createAnonymousOwnershipFixture();
  const ownerId = String(ownership.ownerUserId);
  const ownerConfession = {
    id: 'fixture-owner-confession',
    message: 'Synthetic owner confession.',
    isDeleted: false,
    isHidden: false,
    moderationStatus: 'approved',
    created_at: new Date('2026-01-01T00:00:00.000Z'),
    view_count: 1,
    isAnchored: false,
    anonymousUser: ownership.ownerLinkedAnon,
  };
  const otherConfession = {
    ...ownerConfession,
    id: 'fixture-other-confession',
    message: 'Synthetic third-party confession.',
    anonymousUser: ownership.otherLinkedAnon,
  };
  const publicConfession = {
    ...ownerConfession,
    id: 'fixture-public-confession',
    message: 'Synthetic public confession.',
    anonymousUser: ownership.publicAnon,
  };

  const ownerComment = {
    id: 'fixture-owner-comment',
    content: 'Synthetic owner comment.',
    isDeleted: false,
    createdAt: new Date('2026-01-02T00:00:00.000Z'),
    confession: ownerConfession,
    anonymousUser: ownership.ownerLinkedAnon,
    parentId: null,
  };
  const foreignCommentOnOwnerContent = {
    ...ownerComment,
    id: 'fixture-foreign-comment',
    content: 'Synthetic third-party comment.',
    anonymousUser: ownership.otherLinkedAnon,
  };

  const ownerMessage = {
    id: 'fixture-owner-message',
    content: 'Synthetic private message.',
    replyContent: null,
    createdAt: new Date('2026-01-03T00:00:00.000Z'),
    repliedAt: null,
    sender: ownership.ownerLinkedAnon,
  };
  const otherMessage = {
    ...ownerMessage,
    id: 'fixture-other-message',
    content: 'Synthetic third-party private message.',
    sender: ownership.otherLinkedAnon,
  };

  const ownerReport = {
    id: 'fixture-owner-report',
    reporterId: ownership.ownerUserId,
    reporter: { id: ownership.ownerUserId },
    anonymousReporter: null,
    confessionId: otherConfession.id,
    type: 'abuse',
    reason: 'Synthetic report reason.',
    status: 'pending',
    createdAt: new Date('2026-01-04T00:00:00.000Z'),
    resolvedAt: null,
    resolutionNotes: null,
    resolvedBy: 'fixture-moderator',
  };
  const foreignReportOfOwnerContent = {
    ...ownerReport,
    id: 'fixture-foreign-report',
    reporterId: ownership.otherUserId,
    reporter: { id: ownership.otherUserId },
    confessionId: ownerConfession.id,
  };

  const ownerModerationLog = {
    id: 'fixture-owner-moderation-log',
    userId: ownerId,
    confessionId: ownerConfession.id,
    moderationScore: 0.2,
    moderationFlags: [],
    moderationStatus: 'approved',
    createdAt: new Date('2026-01-05T00:00:00.000Z'),
    reviewedAt: null,
    reviewNotes: null,
    reviewedBy: 'fixture-moderator',
  };
  const otherModerationLog = {
    ...ownerModerationLog,
    id: 'fixture-other-moderation-log',
    userId: String(ownership.otherUserId),
    confessionId: otherConfession.id,
  };

  const ownerTip = {
    id: 'fixture-tip-on-owner-content',
    amount: '1.0000000',
    verificationStatus: 'verified',
    confessionId: ownerConfession.id,
    createdAt: new Date('2026-01-06T00:00:00.000Z'),
    senderAddress: 'synthetic-counterparty-address',
    confession: ownerConfession,
  };

  return {
    owner: { id: ownerId, is_active: true },
    ownership,
    records: {
      confessions: [ownerConfession, otherConfession, publicConfession],
      comments: [ownerComment, foreignCommentOnOwnerContent],
      messages: [ownerMessage, otherMessage],
      tips: [ownerTip],
      reports: [ownerReport, foreignReportOfOwnerContent],
      moderationLogs: [ownerModerationLog, otherModerationLog],
    },
    expectedExportManifest: {
      confessions: [ownerConfession.id],
      comments: [ownerComment.id],
      messages: [ownerMessage.id],
      tips: [ownerTip.id],
      reports: [ownerReport.id],
      moderationLogs: [ownerModerationLog.id],
    },
    expectedDeletionManifest: {
      userIdsToRemove: [ownerId],
      anonymousLinksToRemove: [ownership.ownerLinkedAnonId],
      anonymousIdsToPreserve: [
        ownership.otherLinkedAnonId,
        ownership.publicAnonId,
      ],
      foreignRecordIdsToPreserve: [
        otherConfession.id,
        publicConfession.id,
        foreignCommentOnOwnerContent.id,
        otherMessage.id,
        foreignReportOfOwnerContent.id,
        otherModerationLog.id,
      ],
    },
  };
}

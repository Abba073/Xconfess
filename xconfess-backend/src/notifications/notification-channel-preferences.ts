import { NotificationType } from './entities/notification.entity';

export interface NotificationChannelPreferences {
  inApp: boolean;
  email: boolean;
  push: boolean;
}

export function getNotificationCategoryKey(
  type: NotificationType,
): string | null {
  switch (type) {
    case NotificationType.NEW_MESSAGE:
    case NotificationType.MESSAGE_BATCH:
      return 'messages';
    case NotificationType.MENTION:
      return 'mentions';
    case NotificationType.COMMENT_REPLY:
      return 'comments';
    case NotificationType.SYSTEM:
      return 'system';
    default:
      return null;
  }
}

export function getNotificationChannelPreferences(
  preferences: Record<string, unknown> | null | undefined,
  type: NotificationType,
): NotificationChannelPreferences | null {
  const category = getNotificationCategoryKey(type);
  if (!category || !preferences) return null;

  const saved =
    preferences[category] ??
    (category === 'messages' ? preferences.message : undefined);
  if (saved === undefined) return null;
  if (typeof saved === 'boolean') {
    return { inApp: saved, email: saved, push: saved };
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    throw new Error(`Invalid notification preferences for ${category}`);
  }

  const channels = saved as Record<string, unknown>;
  const isEnabled = (channel: string): boolean => {
    const value = channels[channel];
    if (value === undefined) return true;
    if (typeof value !== 'boolean') {
      throw new Error(
        `Invalid ${channel} notification preference for ${category}`,
      );
    }
    return value;
  };
  return {
    inApp: isEnabled('inApp'),
    email: isEnabled('email'),
    push: isEnabled('push'),
  };
}

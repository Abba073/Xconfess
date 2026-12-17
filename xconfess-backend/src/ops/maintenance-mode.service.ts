import { Injectable } from '@nestjs/common';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';

const MAINTENANCE_FLAG = 'ops.maintenance';

export interface MaintenanceModeStatus {
  enabled: boolean;
  changedAt: string | null;
}

@Injectable()
export class MaintenanceModeService {
  constructor(private readonly featureFlags: FeatureFlagsService) {}

  async getStatus(): Promise<MaintenanceModeStatus> {
    const flag = await this.featureFlags.findOne(MAINTENANCE_FLAG);
    return {
      enabled: Boolean(flag?.enabled && flag.percentage === 100),
      changedAt: flag?.lastChangedAt?.toISOString() ?? null,
    };
  }

  async setEnabled(
    enabled: boolean,
    actorId: string,
  ): Promise<MaintenanceModeStatus> {
    const flag = await this.featureFlags.findOne(MAINTENANCE_FLAG);
    if (flag) {
      await this.featureFlags.update(
        MAINTENANCE_FLAG,
        {
          enabled,
          percentage: enabled ? 100 : 0,
          userIds: [],
          lastChangedBy: actorId,
        },
        actorId,
      );
    } else {
      await this.featureFlags.create({
        name: MAINTENANCE_FLAG,
        description: 'Application-wide maintenance mode policy',
        enabled,
        percentage: enabled ? 100 : 0,
        userIds: [],
        lastChangedBy: actorId,
      }, actorId);
    }
    return this.getStatus();
  }
}

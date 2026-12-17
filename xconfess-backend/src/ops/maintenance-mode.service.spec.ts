import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { MaintenanceModeService } from './maintenance-mode.service';

describe('MaintenanceModeService', () => {
  let featureFlags: jest.Mocked<FeatureFlagsService>;
  let service: MaintenanceModeService;

  beforeEach(() => {
    featureFlags = {
      findOne: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    } as unknown as jest.Mocked<FeatureFlagsService>;
    service = new MaintenanceModeService(featureFlags);
  });

  it('reads maintenance state only when the persistent flag is fully enabled', async () => {
    featureFlags.findOne.mockResolvedValue({
      enabled: true,
      percentage: 50,
      lastChangedAt: new Date('2026-01-01T00:00:00.000Z'),
    } as never);
    await expect(service.getStatus()).resolves.toEqual({
      enabled: false,
      changedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('persists an enabled state for all users through audited feature-flag updates', async () => {
    featureFlags.findOne
      .mockResolvedValueOnce({ name: 'ops.maintenance' } as never)
      .mockResolvedValueOnce({
        enabled: true,
        percentage: 100,
        lastChangedAt: new Date('2026-01-01T00:00:00.000Z'),
      } as never);
    featureFlags.update.mockResolvedValue({} as never);

    await service.setEnabled(true, 'admin-1');

    expect(featureFlags.update).toHaveBeenCalledWith(
      'ops.maintenance',
      expect.objectContaining({ enabled: true, percentage: 100, userIds: [] }),
      'admin-1',
    );
  });
});

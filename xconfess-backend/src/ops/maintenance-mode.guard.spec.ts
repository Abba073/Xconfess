import { ExecutionContext, ServiceUnavailableException } from '@nestjs/common';
import { MaintenanceModeGuard } from './maintenance-mode.guard';
import { MaintenanceModeService } from './maintenance-mode.service';

describe('MaintenanceModeGuard', () => {
  let status: { enabled: boolean; changedAt: string | null };
  let service: jest.Mocked<MaintenanceModeService>;
  let guard: MaintenanceModeGuard;

  const contextFor = (method: string, url: string) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ method, originalUrl: url }),
      }),
    }) as ExecutionContext;

  beforeEach(() => {
    status = { enabled: true, changedAt: null };
    service = {
      getStatus: jest.fn().mockImplementation(async () => status),
      setEnabled: jest.fn(),
    } as unknown as jest.Mocked<MaintenanceModeService>;
    guard = new MaintenanceModeGuard(service);
  });

  it('keeps safe reads available without querying the policy', async () => {
    await expect(guard.canActivate(contextFor('GET', '/api/confessions'))).resolves.toBe(true);
    expect(service.getStatus).not.toHaveBeenCalled();
  });

  it('blocks mutations during maintenance with a user-safe 503', async () => {
    await expect(guard.canActivate(contextFor('POST', '/api/confessions')))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(service.getStatus).toHaveBeenCalledTimes(1);
  });

  it('allows recovery endpoints through to route-level validation', async () => {
    await expect(guard.canActivate(contextFor('POST', '/api/ops/maintenance'))).resolves.toBe(true);
    await expect(guard.canActivate(contextFor('POST', '/api/auth/logout'))).resolves.toBe(true);
    await expect(guard.canActivate(contextFor('POST', '/api/auth/reset-password'))).resolves.toBe(true);
    expect(service.getStatus).not.toHaveBeenCalled();
  });
});

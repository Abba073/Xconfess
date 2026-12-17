import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MaintenanceModeService } from './maintenance-mode.service';

const RECOVERY_MUTATIONS = new Set([
  'POST /auth/login',
  'POST /auth/logout',
  'POST /auth/refresh',
  'POST /auth/forgot-password',
  'POST /auth/reset-password',
  'POST /auth/email-change/rollback',
  'POST /ops/maintenance',
]);

@Injectable()
export class MaintenanceModeGuard implements CanActivate {
  constructor(private readonly maintenanceMode: MaintenanceModeService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<{
      method: string;
      originalUrl?: string;
      url?: string;
    }>();
    const method = request.method.toUpperCase();
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;

    const requestUrl = new URL(
      request.originalUrl || request.url || '/',
      'http://localhost',
    );
    const route =
      requestUrl.pathname.replace(/^\/api(?=\/)/, '').replace(/\/+$/, '') || '/';
    const recoveryMutation = `${method} ${route}`;
    if (RECOVERY_MUTATIONS.has(recoveryMutation)) return true;

    const status = await this.maintenanceMode.getStatus();
    if (!status.enabled) return true;

    throw new ServiceUnavailableException({
      statusCode: 503,
      error: 'Service Unavailable',
      code: 'MAINTENANCE_MODE',
      message: 'This action is temporarily unavailable while the service is in read-only mode.',
    });
  }
}

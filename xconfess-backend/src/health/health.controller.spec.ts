import { Test, TestingModule } from '@nestjs/testing';
import { HealthCheckService } from '@nestjs/terminus';
import { ConfigService } from '@nestjs/config';
import { HealthController } from './health.controller';
import { RedisHealthIndicator } from './redis.health';
import { SchemaReadinessHealthIndicator } from './schema-readiness.health';
import { QueueHealthIndicator } from './queue.health';
import { PostgresHealthIndicator } from './postgres.health';
import { ReplicaLagHealthIndicator } from './replica-lag.health';
import { ContractReadHealthIndicator } from './contract-read.health';

const UP = (key: string, extra?: Record<string, unknown>) => ({
  [key]: { status: 'up', ...extra },
});

describe('HealthController', () => {
  let controller: HealthController;
  let configService: { get: jest.Mock };

  const healthService = {
    check: jest
      .fn()
      .mockImplementation((checks: Array<() => Promise<unknown>>) =>
        Promise.all(checks.map((fn) => fn())).then((results) => ({
          status: 'ok',
          info: Object.assign({}, ...results),
          error: {},
          details: Object.assign({}, ...results),
        })),
      ),
  };
  const dbIndicator = {
    isHealthy: jest.fn().mockResolvedValue(
      UP('database', { latencyMs: 2, version: 'PostgreSQL 16.3', activeConnections: 5, maxConnections: 100 }),
    ),
  };
  const redisIndicator = {
    isHealthy: jest.fn().mockResolvedValue(
      UP('redis', { host: 'localhost', port: 6379, latencyMs: 1, version: '7.2.0', connectedClients: 3 }),
    ),
  };
  const schemaIndicator = {
    isHealthy: jest.fn().mockResolvedValue(UP('schema')),
  };
  const queueIndicator = {
    isHealthy: jest.fn().mockResolvedValue(UP('queues')),
  };
  const replicaLagIndicator = {
    isHealthy: jest.fn().mockResolvedValue(UP('replica_lag', { lagBytes: 0, lagRating: 'ok', replicaReachable: true })),
  };
  const contractReadIndicator = {
    isHealthy: jest.fn().mockResolvedValue({
      contract_read: { status: 'up', mode: 'read_only' },
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    configService = { get: jest.fn().mockReturnValue('false') };
    dbIndicator.isHealthy.mockResolvedValue(
      UP('database', { latencyMs: 2, version: 'PostgreSQL 16.3', activeConnections: 5, maxConnections: 100 }),
    );
    redisIndicator.isHealthy.mockResolvedValue(
      UP('redis', { host: 'localhost', port: 6379, latencyMs: 1, version: '7.2.0', connectedClients: 3 }),
    );
    schemaIndicator.isHealthy.mockResolvedValue(UP('schema'));
    queueIndicator.isHealthy.mockResolvedValue(UP('queues'));
    contractReadIndicator.isHealthy.mockResolvedValue({
      contract_read: { status: 'up', mode: 'read_only' },
    });
    emailIndicator.isHealthy.mockResolvedValue(
      UP('email', { host: 'smtp.example.com', port: 587, latencyMs: 10 }),
    );
    healthService.check.mockImplementation((checks: Array<() => Promise<unknown>>) =>
      Promise.all(checks.map((fn) => fn())).then((results) => ({
        status: 'ok',
        info: Object.assign({}, ...results),
        error: {},
        details: Object.assign({}, ...results),
      })),
    );

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: HealthCheckService, useValue: healthService },
        { provide: PostgresHealthIndicator, useValue: dbIndicator },
        { provide: RedisHealthIndicator, useValue: redisIndicator },
        { provide: SchemaReadinessHealthIndicator, useValue: schemaIndicator },
        { provide: QueueHealthIndicator, useValue: queueIndicator },
        { provide: EmailHealthIndicator, useValue: emailIndicator },
        { provide: ConfigService, useValue: configService },
        { provide: ReplicaLagHealthIndicator, useValue: replicaLagIndicator },
        { provide: ContractReadHealthIndicator, useValue: contractReadIndicator },
      ],
    }).compile();

    controller = module.get(HealthController);
  });

  describe('GET /health/live', () => {
    it('returns {status: ok} without calling any indicator', () => {
      const result = controller.liveness();
      expect(result).toEqual({ status: 'ok' });
      expect(healthService.check).not.toHaveBeenCalled();
    });
  });

  describe('GET /health/ready', () => {
    it('delegates to HealthCheckService', async () => {
      await controller.readiness();
      expect(healthService.check).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.any(Function),
          expect.any(Function),
          expect.any(Function),
          expect.any(Function),
        ]),
      );
    });

    it('calls all four indicators', async () => {
      await controller.readiness();
      expect(dbIndicator.isHealthy).toHaveBeenCalledWith('database');
      expect(redisIndicator.isHealthy).toHaveBeenCalledWith('redis');
      expect(queueIndicator.isHealthy).toHaveBeenCalledWith('queues');
      expect(schemaIndicator.isHealthy).toHaveBeenCalledWith('schema');
    });

    it('includes backgroundJobMode in readiness response', async () => {
      configService.get.mockReturnValue('false');
      const result = await controller.readiness();
      expect(result).toHaveProperty('backgroundJobMode', 'disabled');
    });

    it('reports backgroundJobMode as enabled when ENABLE_BACKGROUND_JOBS=true', async () => {
      configService.get.mockReturnValue('true');
      const result = await controller.readiness();
      expect(result).toHaveProperty('backgroundJobMode', 'enabled');
    });

    it('includes subsystems summary array', async () => {
      const result = await controller.readiness();
      expect(result.subsystems).toEqual(
        expect.arrayContaining([
          { name: 'database', status: 'up' },
          { name: 'redis', status: 'up' },
          { name: 'queues', status: 'up' },
          { name: 'schema', status: 'up' },
        ]),
      );
    });

    it('reports optional Stellar read degradation without failing core readiness', async () => {
      contractReadIndicator.isHealthy.mockResolvedValue({
        contract_read: {
          status: 'degraded',
          mode: 'read_only',
          reason: 'rpc_unavailable',
        },
      });

      const result = await controller.readiness();

      expect(result.status).toBe('ok');
      expect(result.contractRead).toEqual({
        status: 'degraded',
        mode: 'read_only',
        reason: 'rpc_unavailable',
      });
      expect(result.subsystems).toContainEqual({
        name: 'contract_read',
        status: 'degraded',
      });
    });

    it('marks disabled subsystems in the summary', async () => {
      redisIndicator.isHealthy.mockResolvedValue({
        redis: { status: 'up', mode: 'disabled', reason: 'test', severity: 'info' },
      });

      const result = await controller.readiness();
      const redisSub = result.subsystems.find(
        (s: { name: string }) => s.name === 'redis',
      );
      expect(redisSub).toEqual({ name: 'redis', status: 'disabled' });
    });

    it('marks queue subsystem degraded when nested queue details are degraded', async () => {
      queueIndicator.isHealthy.mockResolvedValue({
        queues: {
          status: 'down',
          notifications: { status: 'degraded', latencyMs: 300 },
          'notifications-dlq': { status: 'up', latencyMs: 10 },
        },
      });

      const result = await controller.readiness();
      const queueSub = result.subsystems.find(
        (s: { name: string }) => s.name === 'queues',
      );
      expect(queueSub).toEqual({ name: 'queues', status: 'degraded' });
    });
  });

  describe('GET /health (backward-compat alias)', () => {
    it('calls the same four indicators as /health/ready', async () => {
      await controller.check();
      expect(dbIndicator.isHealthy).toHaveBeenCalledWith('database');
      expect(redisIndicator.isHealthy).toHaveBeenCalledWith('redis');
      expect(queueIndicator.isHealthy).toHaveBeenCalledWith('queues');
      expect(schemaIndicator.isHealthy).toHaveBeenCalledWith('schema');
    });

    it('includes backgroundJobMode in check response', async () => {
      configService.get.mockReturnValue('false');
      const result = await controller.check();
      expect(result).toHaveProperty('backgroundJobMode', 'disabled');
    });

    it('includes subsystems summary in check response', async () => {
      const result = await controller.check();
      expect(result.subsystems).toContainEqual({
        name: 'contract_read',
        status: 'up',
      });
    });
  });

  describe('GET /health/status', () => {
    it('returns state "ready" when all checks pass', async () => {
      const result = await controller.status();
      expect(result.state).toBe('ready');
      expect(result.timestamp).toBeDefined();
      expect(result.checks.database.status).toBe('up');
      expect(result.checks.redis.status).toBe('up');
      expect(result.checks.queues.status).toBe('up');
      expect(result.checks.schema.status).toBe('up');
    });

    it('surfaces optional Stellar read degradation without marking core checks down', async () => {
      contractReadIndicator.isHealthy.mockResolvedValue({
        contract_read: {
          status: 'degraded',
          mode: 'read_only',
          reason: 'rpc_unavailable',
        },
      });

      const result = await controller.status();

      expect(result.state).toBe('degraded');
      expect(result.checks.database.status).toBe('up');
      expect(result.checks.contractRead).toEqual({
        status: 'degraded',
        mode: 'read_only',
        reason: 'rpc_unavailable',
      });
    });

    it('returns state "down" when database is down', async () => {
      healthService.check.mockImplementationOnce(() =>
        Promise.reject({
          response: {
            status: 'error',
            error: { database: { status: 'down' } },
            details: { database: { status: 'down' } },
          },
        }),
      );

      const result = await controller.status();
      expect(result.state).toBe('down');
    });

    it('returns state "down" when schema is down', async () => {
      healthService.check.mockImplementationOnce(() =>
        Promise.reject({
          response: {
            status: 'error',
            error: { schema: { status: 'down' } },
            details: { schema: { status: 'down' } },
          },
        }),
      );

      const result = await controller.status();
      expect(result.state).toBe('down');
    });

    it('returns state "disabled" when Redis and queues are disabled but core is up', async () => {
      healthService.check.mockResolvedValueOnce({
        status: 'ok',
        details: {
          database: { status: 'up' },
          redis: { status: 'up', mode: 'disabled' },
          queues: { status: 'up', mode: 'disabled' },
          schema: { status: 'up' },
        },
      });

      const result = await controller.status();
      expect(result.state).toBe('disabled');
      expect(result.checks.redis.mode).toBe('disabled');
      expect(result.checks.queues.mode).toBe('disabled');
    });

    it('returns state "degraded" when queues are down but core is up', async () => {
      // NestJS Terminus rejects with { response: { error: { <failed> }, details: { <all> } } }
      healthService.check.mockImplementationOnce(() =>
        Promise.reject({
          response: {
            status: 'error',
            error: { queues: { status: 'down' } },
            details: {
              database: { status: 'up' },
              redis: { status: 'up' },
              queues: { status: 'down' },
              schema: { status: 'up' },
            },
          },
        }),
      );

      const result = await controller.status();
      expect(result.state).toBe('degraded');
    });

    it('returns state "degraded" when Redis is down but core is up', async () => {
      healthService.check.mockImplementationOnce(() =>
        Promise.reject({
          response: {
            status: 'error',
            error: { redis: { status: 'down' } },
            details: {
              database: { status: 'up' },
              redis: { status: 'down' },
              queues: { status: 'up' },
              schema: { status: 'up' },
            },
          },
        }),
      );

      const result = await controller.status();
      expect(result.state).toBe('degraded');
    });
  });
});

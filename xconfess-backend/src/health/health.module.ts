import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { BullModule } from '@nestjs/bullmq';
import { HealthController } from './health.controller';
import { RedisHealthIndicator } from './redis.health';
import { SchemaReadinessHealthIndicator } from './schema-readiness.health';
import { QueueHealthIndicator } from './queue.health';
import { PostgresHealthIndicator } from './postgres.health';
import { ReplicaLagHealthIndicator } from './replica-lag.health';
import { ContractReadHealthIndicator } from './contract-read.health';
import { DatabaseModule } from '../database/database.module';

// Inlined to keep the health module self-contained and avoid importing from
// feature-module internals.
const MONITORED_QUEUES = [
  'notifications',
  'notifications-dlq',
  'export-queue',
  'confession-draft-publisher',
];

@Module({
  imports: [
    TerminusModule,
    DatabaseModule,
    ...MONITORED_QUEUES.map((name) => BullModule.registerQueue({ name })),
  ],
  controllers: [HealthController],
  providers: [
    PostgresHealthIndicator,
    RedisHealthIndicator,
    SchemaReadinessHealthIndicator,
    QueueHealthIndicator,
    ReplicaLagHealthIndicator, // Issue #107: observable read replica lag
    ContractReadHealthIndicator,
  ],
  exports: [CircuitBreakerService],
})
export class HealthModule {}

import { Module, Global } from '@nestjs/common';
import { QueryAnalyzer } from './query-analyzer';
import { MigrationVerificationService } from './migration-verification.service';
import { DatabasePoolObservabilityService } from './database-pool-observability.service';
import { RequestTransactionService } from './request-transaction/request-transaction.service';

@Global()
@Module({
  providers: [
    QueryAnalyzer,
    MigrationVerificationService,
    DatabasePoolObservabilityService,
    RequestTransactionService,
  ],
  exports: [
    QueryAnalyzer,
    MigrationVerificationService,
    DatabasePoolObservabilityService,
    RequestTransactionService,
  ],
})
export class DatabaseModule {}


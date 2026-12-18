import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JourneyOperationEntity } from './entities/journey-operation.entity';
import { JourneyReliabilityService } from './journey-reliability.service';
import { OpsController } from './ops.controller';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { MaintenanceModeService } from './maintenance-mode.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([JourneyOperationEntity]),
    FeatureFlagsModule,
  ],
  controllers: [OpsController],
  providers: [JourneyReliabilityService, MaintenanceModeService],
  exports: [JourneyReliabilityService, MaintenanceModeService],
})
export class OpsModule {}

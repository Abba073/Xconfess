import { Module } from '@nestjs/common';
import { ApiVersioningController } from './api-versioning.controller';

@Module({
  controllers: [ApiVersioningController],
})
export class ApiVersioningModule {}

import { Controller, Get, Version } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('API versioning')
@Controller()
export class ApiVersioningController {
  @Get('version')
  @Version('1')
  @ApiOperation({ summary: 'Get the supported API version policy' })
  getVersionPolicy() {
    return {
      currentVersion: '1',
      supportedVersions: ['1'],
      selection: 'URI',
      versionedRoutePrefix: '/api/v1',
      legacyRoutePrefix: '/api',
    };
  }
}

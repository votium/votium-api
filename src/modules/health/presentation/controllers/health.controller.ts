import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { HealthService } from '../../application/health.service';
import { HealthResponseDto } from '../dtos/health-response.dto';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({
    summary: 'Check server health',
    description:
      'Returns the server status together with database and Fabric connectivity checks. ' +
      'Responds with 503 when any dependency is down. Excluded from the /api/v1 prefix.',
  })
  @ApiResponse({
    status: 200,
    description: 'All dependencies are up.',
    type: HealthResponseDto,
  })
  @ApiResponse({
    status: 503,
    description: 'At least one dependency is down.',
    type: HealthResponseDto,
  })
  async check(@Res({ passthrough: true }) response: Response): Promise<HealthResponseDto> {
    const result = await this.healthService.check();

    if (result.status === 'down') {
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
    }

    return result;
  }
}

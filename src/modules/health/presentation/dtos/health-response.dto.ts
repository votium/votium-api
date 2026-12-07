import { ApiProperty } from '@nestjs/swagger';

export class HealthInfoDto {
  @ApiProperty({ example: 3600, description: 'Process uptime in seconds.' })
  uptimeSeconds!: number;

  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  database!: 'up' | 'down';

  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  fabric!: 'up' | 'down';
}

export class HealthResponseDto {
  @ApiProperty({ enum: ['up', 'down'], example: 'up' })
  status!: 'up' | 'down';

  @ApiProperty({ type: HealthInfoDto })
  info!: HealthInfoDto;

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  timestamp!: string;
}

import { ApiProperty } from '@nestjs/swagger';
import { ReportElectionSummaryDto } from './report-election-summary.dto';

export class ParticipationStatsDto {
  @ApiProperty({ example: 120, description: 'Electores habilitados en el censo.' })
  enabled!: number;

  @ApiProperty({ example: 90 })
  voted!: number;

  @ApiProperty({ example: 30 })
  notVoted!: number;

  @ApiProperty({ example: 75, description: 'Porcentaje (0-100, dos decimales).' })
  participationRate!: number;

  @ApiProperty({ example: 25, description: 'Porcentaje (0-100, dos decimales).' })
  abstentionRate!: number;

  constructor(partial: Partial<ParticipationStatsDto>) {
    Object.assign(this, partial);
  }
}

export class ParticipationReportResponseDto extends ParticipationStatsDto {
  @ApiProperty({ type: ReportElectionSummaryDto })
  election!: ReportElectionSummaryDto;

  constructor(partial: Partial<ParticipationReportResponseDto>) {
    super({});
    Object.assign(this, partial);
  }
}

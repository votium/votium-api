import { ApiProperty } from '@nestjs/swagger';
import { ParticipationStatsDto } from './participation-report-response.dto';
import { ReportElectionSummaryDto } from './report-election-summary.dto';

export class ProgramParticipationDto extends ParticipationStatsDto {
  @ApiProperty({ example: 'SIS' })
  programCode!: string;

  constructor(partial: Partial<ProgramParticipationDto>) {
    super({});
    Object.assign(this, partial);
  }
}

export class ParticipationByProgramReportResponseDto {
  @ApiProperty({ type: ReportElectionSummaryDto })
  election!: ReportElectionSummaryDto;

  @ApiProperty({ type: ProgramParticipationDto, isArray: true })
  programs!: ProgramParticipationDto[];

  constructor(partial: Partial<ParticipationByProgramReportResponseDto>) {
    Object.assign(this, partial);
  }
}

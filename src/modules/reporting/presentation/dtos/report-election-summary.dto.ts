import { ApiProperty } from '@nestjs/swagger';

export class ReportElectionSummaryDto {
  @ApiProperty({ example: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Consejo estudiantil 2026' })
  name!: string;

  @ApiProperty({ example: 'EL-0001' })
  electionCode!: string;

  @ApiProperty({ example: 'CLOSED' })
  status!: string;

  constructor(partial: Partial<ReportElectionSummaryDto>) {
    Object.assign(this, partial);
  }
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ReportElectionSummaryDto } from './report-election-summary.dto';

export class LifecycleElectionDto extends ReportElectionSummaryDto {
  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ nullable: true, type: Date })
  startedAt!: Date | null;

  @ApiProperty({ nullable: true, type: Date })
  closedAt!: Date | null;

  @ApiProperty({ nullable: true, type: Date })
  publishedAt!: Date | null;

  @ApiProperty({ nullable: true, type: Date })
  canceledAt!: Date | null;

  constructor(partial: Partial<LifecycleElectionDto>) {
    super({});
    Object.assign(this, partial);
  }
}

export class TransitionActorDto {
  @ApiProperty({ enum: ['USER', 'SYSTEM'] })
  type!: 'USER' | 'SYSTEM';

  @ApiPropertyOptional({ example: 'uuid' })
  id?: string;

  @ApiPropertyOptional({ example: 'Ana Pérez' })
  name?: string;

  constructor(partial: Partial<TransitionActorDto>) {
    Object.assign(this, partial);
  }
}

export class LifecycleTransitionDto {
  @ApiProperty({ example: 'ACTIVE' })
  fromStatus!: string;

  @ApiProperty({ example: 'CLOSED' })
  toStatus!: string;

  @ApiProperty()
  changedAt!: Date;

  @ApiProperty({ type: TransitionActorDto })
  actor!: TransitionActorDto;

  constructor(partial: Partial<LifecycleTransitionDto>) {
    Object.assign(this, partial);
  }
}

export class LifecycleReportResponseDto {
  @ApiProperty({ type: LifecycleElectionDto })
  election!: LifecycleElectionDto;

  @ApiProperty({ type: LifecycleTransitionDto, isArray: true })
  transitions!: LifecycleTransitionDto[];

  constructor(partial: Partial<LifecycleReportResponseDto>) {
    Object.assign(this, partial);
  }
}

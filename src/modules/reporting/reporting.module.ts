import { Module } from '@nestjs/common';
import { AuthModule } from 'src/modules/auth/auth.module';
import { IamModule } from 'src/modules/iam/iam.module';
import { GetElectionLifecycleReportUseCase } from './application/use-cases/get-election-lifecycle-report.use-case';
import { GetElectionParticipationByProgramReportUseCase } from './application/use-cases/get-election-participation-by-program-report.use-case';
import { GetElectionParticipationReportUseCase } from './application/use-cases/get-election-participation-report.use-case';
import {
  ELECTION_REPORT_REPOSITORY,
  type ElectionReportRepository,
} from './domain/repositories/election-report.repository.interface';
import { PrismaElectionReportRepository } from './infrastructure/repositories/prisma-election-report.repository';
import { ElectionReportsController } from './presentation/controllers/election-reports.controller';

@Module({
  imports: [IamModule, AuthModule],
  controllers: [ElectionReportsController],
  providers: [
    { provide: ELECTION_REPORT_REPOSITORY, useClass: PrismaElectionReportRepository },
    {
      provide: GetElectionParticipationReportUseCase,
      useFactory: (reports: ElectionReportRepository) =>
        new GetElectionParticipationReportUseCase(reports),
      inject: [ELECTION_REPORT_REPOSITORY],
    },
    {
      provide: GetElectionParticipationByProgramReportUseCase,
      useFactory: (reports: ElectionReportRepository) =>
        new GetElectionParticipationByProgramReportUseCase(reports),
      inject: [ELECTION_REPORT_REPOSITORY],
    },
    {
      provide: GetElectionLifecycleReportUseCase,
      useFactory: (reports: ElectionReportRepository) =>
        new GetElectionLifecycleReportUseCase(reports),
      inject: [ELECTION_REPORT_REPOSITORY],
    },
  ],
})
export class ReportingModule {}

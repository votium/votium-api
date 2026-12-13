import type {
  ElectionReportRepository,
  ReportElectionRow,
} from '../../domain/repositories/election-report.repository.interface';

export function mockReportRepository(): jest.Mocked<ElectionReportRepository> {
  return {
    findElection: jest.fn(),
    countParticipation: jest.fn(),
    countParticipationByProgram: jest.fn(),
    findStatusHistory: jest.fn(),
  };
}

export function reportElection(overrides: Partial<ReportElectionRow> = {}): ReportElectionRow {
  return {
    id: 'e-1',
    name: 'Consejo estudiantil',
    electionCode: 'EL-0001',
    status: 'CLOSED',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    startedAt: new Date('2026-01-02T08:00:00Z'),
    closedAt: new Date('2026-01-02T18:00:00Z'),
    publishedAt: null,
    canceledAt: null,
    ...overrides,
  };
}

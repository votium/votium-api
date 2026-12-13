import { ConflictException } from 'src/shared/exceptions/base/conflict.exception';

export class ElectionReportNotAvailableError extends ConflictException {
  constructor() {
    super(
      'El reporte solo está disponible cuando la elección ha finalizado (cerrada o publicada).',
      'ELECTION_REPORT_NOT_AVAILABLE',
    );
  }
}

import { Controller, Get, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from 'src/modules/auth/presentation/guards/jwt-auth.guard';
import { Roles } from 'src/modules/auth/presentation/guards/roles.decorator';
import { RolesGuard } from 'src/modules/auth/presentation/guards/roles.guard';
import { RoleName } from 'src/modules/iam/domain/value-objects/role-name.vo';
import { GetElectionLifecycleReportUseCase } from '../../application/use-cases/get-election-lifecycle-report.use-case';
import { GetElectionParticipationByProgramReportUseCase } from '../../application/use-cases/get-election-participation-by-program-report.use-case';
import { GetElectionParticipationReportUseCase } from '../../application/use-cases/get-election-participation-report.use-case';
import { LifecycleReportResponseDto } from '../dtos/lifecycle-report-response.dto';
import { ParticipationByProgramReportResponseDto } from '../dtos/participation-by-program-report-response.dto';
import { ParticipationReportResponseDto } from '../dtos/participation-report-response.dto';
import { ElectionReportPresenter } from '../presenters/election-report.presenter';

@ApiTags('reports')
@ApiCookieAuth()
@ApiParam({ name: 'electionId', description: 'Identificador de la elección.', example: 'uuid' })
@ApiResponse({ status: 400, description: 'Identificador de elección inválido.' })
@ApiResponse({ status: 401, description: 'Se requiere autenticación.' })
@ApiResponse({ status: 403, description: 'Requiere rol ADMINISTRATOR o AUDITOR.' })
@ApiResponse({ status: 404, description: 'Elección no encontrada.' })
@Controller('reports/elections')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleName.ADMINISTRATOR, RoleName.AUDITOR)
export class ElectionReportsController {
  constructor(
    private readonly getParticipation: GetElectionParticipationReportUseCase,
    private readonly getParticipationByProgram: GetElectionParticipationByProgramReportUseCase,
    private readonly getLifecycle: GetElectionLifecycleReportUseCase,
  ) {}

  @Get(':electionId/participation')
  @ApiOperation({
    summary: 'Reporte de participación / abstención (R2)',
    description:
      'Electores habilitados, votantes, no votantes y porcentajes. Disponible en cualquier estado, ' +
      'incluso durante la jornada. Nunca revela por quién votó cada elector.',
  })
  @ApiResponse({ status: 200, type: ParticipationReportResponseDto })
  async participation(@Param('electionId', ParseUUIDPipe) electionId: string) {
    return ElectionReportPresenter.toParticipation(
      await this.getParticipation.execute({ electionId }),
    );
  }

  @Get(':electionId/participation/programs')
  @ApiOperation({
    summary: 'Reporte de participación por programa académico (R3)',
    description: 'Participación agrupada por programa, ordenada de mayor a menor participación.',
  })
  @ApiResponse({ status: 200, type: ParticipationByProgramReportResponseDto })
  async participationByProgram(@Param('electionId', ParseUUIDPipe) electionId: string) {
    return ElectionReportPresenter.toParticipationByProgram(
      await this.getParticipationByProgram.execute({ electionId }),
    );
  }

  @Get(':electionId/lifecycle')
  @ApiOperation({
    summary: 'Reporte de trazabilidad del ciclo de vida (R8)',
    description:
      'Fechas de cada hito y la línea de tiempo de transiciones de estado, indicando si las hizo ' +
      'un usuario o el sistema.',
  })
  @ApiResponse({ status: 200, type: LifecycleReportResponseDto })
  async lifecycle(@Param('electionId', ParseUUIDPipe) electionId: string) {
    return ElectionReportPresenter.toLifecycle(await this.getLifecycle.execute({ electionId }));
  }
}

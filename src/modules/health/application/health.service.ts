import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from 'src/shared/database/prisma.service';
import { FABRIC_HEALTH_CHECKER, type FabricHealthChecker } from './ports/fabric-health.port';

export type HealthStatus = 'up' | 'down';

export interface HealthCheckResult {
  status: HealthStatus;
  info: {
    uptimeSeconds: number;
    database: HealthStatus;
    fabric: HealthStatus;
  };
  timestamp: string;
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(FABRIC_HEALTH_CHECKER) private readonly fabricHealth: FabricHealthChecker,
  ) {}

  async check(): Promise<HealthCheckResult> {
    const [database, fabric] = await Promise.all([this.checkDatabase(), this.checkFabric()]);

    return {
      status: database === 'up' && fabric === 'up' ? 'up' : 'down',
      info: {
        uptimeSeconds: Math.floor(process.uptime()),
        database,
        fabric,
      },
      timestamp: new Date().toISOString(),
    };
  }

  private async checkDatabase(): Promise<HealthStatus> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return 'up';
    } catch {
      return 'down';
    }
  }

  private async checkFabric(): Promise<HealthStatus> {
    try {
      const health = await this.fabricHealth.check();
      return health.ok ? 'up' : 'down';
    } catch {
      return 'down';
    }
  }
}

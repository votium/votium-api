import { Module } from '@nestjs/common';
import { FabricHealthService, FabricModule } from 'src/fabric';
import { HealthService } from './application/health.service';
import { FABRIC_HEALTH_CHECKER } from './application/ports/fabric-health.port';
import { HealthController } from './presentation/controllers/health.controller';

@Module({
  imports: [FabricModule],
  controllers: [HealthController],
  providers: [
    HealthService,
    {
      provide: FABRIC_HEALTH_CHECKER,
      useExisting: FabricHealthService,
    },
  ],
})
export class HealthModule {}

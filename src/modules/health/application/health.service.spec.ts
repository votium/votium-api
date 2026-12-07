import type { PrismaService } from 'src/shared/database/prisma.service';
import { HealthService } from './health.service';

describe('HealthService', () => {
  const prisma = { $queryRaw: jest.fn() };
  const fabricHealth = { check: jest.fn() };

  const service = new HealthService(prisma as unknown as PrismaService, fabricHealth);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('HS-01: reports up when database and Fabric are reachable', async () => {
    prisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    fabricHealth.check.mockResolvedValue({ ok: true, profiles: [] });

    const result = await service.check();

    expect(result.status).toBe('up');
    expect(result.info.database).toBe('up');
    expect(result.info.fabric).toBe('up');
    expect(typeof result.info.uptimeSeconds).toBe('number');
    expect(result.timestamp).toEqual(expect.any(String));
  });

  it('HS-02: reports down when the database check fails', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('connection refused'));
    fabricHealth.check.mockResolvedValue({ ok: true, profiles: [] });

    const result = await service.check();

    expect(result.status).toBe('down');
    expect(result.info.database).toBe('down');
    expect(result.info.fabric).toBe('up');
  });

  it('HS-03: reports down when Fabric is unhealthy', async () => {
    prisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    fabricHealth.check.mockResolvedValue({ ok: false, profiles: [] });

    const result = await service.check();

    expect(result.status).toBe('down');
    expect(result.info.database).toBe('up');
    expect(result.info.fabric).toBe('down');
  });

  it('HS-04: reports down when the Fabric check throws', async () => {
    prisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    fabricHealth.check.mockRejectedValue(new Error('peer unavailable'));

    const result = await service.check();

    expect(result.status).toBe('down');
    expect(result.info.fabric).toBe('down');
  });
});

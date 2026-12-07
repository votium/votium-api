export const FABRIC_HEALTH_CHECKER = Symbol('FABRIC_HEALTH_CHECKER');

export interface FabricHealthChecker {
  check(maxAgeMs?: number): Promise<{ ok: boolean }>;
}

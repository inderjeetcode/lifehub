import { AndroidHealthConnectProvider } from './android-health-connect.ts';
import { AppleHealthProvider } from './apple-health.ts';
import type { StepHealthProvider } from './types.ts';
import type { StepSource } from '../../shared/types.ts';

/**
 * Precedence order when multiple step sources exist for the same calendar date.
 * Android Health Connect is the primary source; manual entries are retained separately
 * and used only when no native synced record exists for that date.
 */
export const STEP_SOURCE_PRIORITY: readonly StepSource[] = [
  'health_connect',
  'apple_health',
  'manual',
] as const;

export const healthConnectProvider = new AndroidHealthConnectProvider();
export const appleHealthProvider = new AppleHealthProvider();

export function getPrimaryStepProvider(): StepHealthProvider {
  return healthConnectProvider;
}

export function getAllStepProviders(): StepHealthProvider[] {
  return [healthConnectProvider, appleHealthProvider];
}

export function getStepProviderById(id: string): StepHealthProvider | null {
  return getAllStepProviders().find((p) => p.id === id) ?? null;
}

export function formatStepSourceLabel(source: StepSource | null | undefined): string {
  switch (source) {
    case 'health_connect':
      return 'Android Health Connect';
    case 'apple_health':
      return 'Apple Health';
    case 'manual':
      return 'Manual entry';
    default:
      return 'No records yet';
  }
}

export * from './types.ts';

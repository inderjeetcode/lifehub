import type { HealthPermissionState, StepSource } from '../../shared/types.ts';

/**
 * Only read-step permissions are allowed anywhere in Life Hub.
 * Adding unrelated health scopes (heart rate, sleep, location, write access) is forbidden.
 */
export const ALLOWED_READ_STEP_PERMISSIONS: Record<'health_connect' | 'apple_health', string[]> = {
  health_connect: ['android.permission.health.READ_STEPS'],
  apple_health: ['HKQuantityTypeIdentifierStepCount'],
};

/**
 * Standard heuristic used when native Health Connect / HealthKit does not
 * directly provide distance or active calories for a daily step bucket.
 * Always labeled clearly as "estimated" in the UI.
 */
export const DEFAULT_STRIDE_METERS = 0.76;
export const DEFAULT_KCAL_PER_STEP = 0.04;

export function estimateStepMetrics(steps: number): {
  distanceMeters: number;
  distanceKm: number;
  estimatedCalories: number;
} {
  const safeSteps = Math.max(0, Math.round(steps));
  const distanceMeters = Math.round(safeSteps * DEFAULT_STRIDE_METERS);
  const distanceKm = Number((distanceMeters / 1000).toFixed(2));
  const estimatedCalories = Math.round(safeSteps * DEFAULT_KCAL_PER_STEP);
  return { distanceMeters, distanceKm, estimatedCalories };
}

export interface StepSyncPayloadItem {
  recordDate: string; // YYYY-MM-DD
  steps: number;
  distanceMeters?: number;
  estimatedCalories?: number;
  sourceAppPackage?: string | null;
  externalRecordId?: string | null;
}

export interface ProviderAvailability {
  available: boolean;
  reason?:
    | 'ANDROID_NATIVE_BRIDGE_REQUIRED'
    | 'HEALTH_CONNECT_NOT_INSTALLED'
    | 'HEALTH_CONNECT_UPDATE_REQUIRED'
    | 'IOS_NATIVE_BRIDGE_NOT_IMPLEMENTED'
    | 'DEVICE_UNSUPPORTED'
    | 'UNKNOWN';
  message: string;
  sdkVersion?: string;
}

export interface PermissionResult {
  granted: boolean;
  state: HealthPermissionState;
  grantedScopes: string[];
  historyDaysAllowed: number;
  message?: string;
}

export interface FetchStepsResult {
  ok: boolean;
  records: StepSyncPayloadItem[];
  historyDaysAllowed: number;
  dateFrom: string;
  dateTo: string;
  errorCode?: string;
  errorMessage?: string;
  permissionRevoked?: boolean;
}

/**
 * Modular interface implemented by Android Health Connect today and
 * Apple HealthKit (iOS) in a future release.
 */
export interface StepHealthProvider {
  readonly id: Exclude<StepSource, 'manual'>;
  readonly displayName: string;
  readonly platformLabel: string;
  readonly requiredPermissions: readonly string[];
  readonly isNativeOnly: boolean;

  checkAvailability(): Promise<ProviderAvailability>;
  getPermissionStatus(): Promise<PermissionResult>;
  requestStepPermission(): Promise<PermissionResult>;
  fetchDailySteps(options: { startDate: string; endDate: string }): Promise<FetchStepsResult>;
  disconnect(): Promise<{ ok: boolean; message?: string }>;
}

export interface NativeAndroidHealthBridge {
  checkAvailability(): string | Promise<string>;
  getPermissionStatus(): string | Promise<string>;
  requestReadStepsPermission(): string | Promise<string>;
  readDailySteps(startDate: string, endDate: string): string | Promise<string>;
  openHealthConnectSettings?(): void;
  disconnect?(): string | Promise<string>;
}

declare global {
  interface Window {
    LifeHubHealthBridge?: NativeAndroidHealthBridge;
    LifeHubAppleHealthBridge?: unknown;
  }
}

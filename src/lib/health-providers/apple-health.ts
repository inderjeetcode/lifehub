import {
  ALLOWED_READ_STEP_PERMISSIONS,
  type FetchStepsResult,
  type PermissionResult,
  type ProviderAvailability,
  type StepHealthProvider,
} from './types.ts';

/**
 * Modular placeholder adapter for future iOS Apple Health (HealthKit) integration.
 * Uses the exact same StepHealthProvider contract so it can be enabled without
 * refactoring Life Hub's sync API, database schema, or Health UI.
 */
export class AppleHealthProvider implements StepHealthProvider {
  readonly id = 'apple_health' as const;
  readonly displayName = 'Apple Health';
  readonly platformLabel = 'iOS HealthKit bridge (planned)';
  readonly requiredPermissions = ALLOWED_READ_STEP_PERMISSIONS.apple_health;
  readonly isNativeOnly = true;

  async checkAvailability(): Promise<ProviderAvailability> {
    return {
      available: false,
      reason: 'IOS_NATIVE_BRIDGE_NOT_IMPLEMENTED',
      message:
        'Apple Health (HealthKit) requires a future iOS native wrapper. The modular backend sync contract and database schema are already compatible.',
    };
  }

  async getPermissionStatus(): Promise<PermissionResult> {
    return {
      granted: false,
      state: 'unknown',
      grantedScopes: [],
      historyDaysAllowed: 30,
      message: 'Apple Health bridge is not yet enabled.',
    };
  }

  async requestStepPermission(): Promise<PermissionResult> {
    return {
      granted: false,
      state: 'unknown',
      grantedScopes: [],
      historyDaysAllowed: 30,
      message: 'Apple Health integration is planned for a future iOS companion release.',
    };
  }

  async fetchDailySteps(options: { startDate: string; endDate: string }): Promise<FetchStepsResult> {
    return {
      ok: false,
      records: [],
      historyDaysAllowed: 30,
      dateFrom: options.startDate,
      dateTo: options.endDate,
      errorCode: 'IOS_NATIVE_BRIDGE_NOT_IMPLEMENTED',
      errorMessage: 'Apple HealthKit bridge is not available in this build.',
    };
  }

  async disconnect(): Promise<{ ok: boolean; message?: string }> {
    return { ok: true };
  }
}

import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  ALLOWED_READ_STEP_PERMISSIONS,
  type FetchStepsResult,
  type NativeAndroidHealthBridge,
  type PermissionResult,
  type ProviderAvailability,
  type StepHealthProvider,
} from './types.ts';

interface LifeHubHealthPlugin {
  checkAvailability(): Promise<ProviderAvailability>;
  getPermissionStatus(): Promise<PermissionResult>;
  requestStepPermission(): Promise<PermissionResult>;
  readDailySteps(options: { startDate: string; endDate: string }): Promise<FetchStepsResult>;
  openSettings(): Promise<void>;
}

const nativeHealth = registerPlugin<LifeHubHealthPlugin>('LifeHubHealth');

function parseBridgeResponse<T>(raw: string | T): T {
  if (typeof raw === 'string') {
    return JSON.parse(raw) as T;
  }
  return raw;
}

function getAndroidBridge(): NativeAndroidHealthBridge | null {
  if (typeof window === 'undefined') return null;
  if (Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('LifeHubHealth')) {
    return {
      checkAvailability: async () => JSON.stringify(await nativeHealth.checkAvailability()),
      getPermissionStatus: async () => JSON.stringify(await nativeHealth.getPermissionStatus()),
      requestReadStepsPermission: async () => JSON.stringify(await nativeHealth.requestStepPermission()),
      readDailySteps: async (startDate, endDate) =>
        JSON.stringify(await nativeHealth.readDailySteps({ startDate, endDate })),
      openHealthConnectSettings: () => { void nativeHealth.openSettings().catch(() => {}); },
      disconnect: () => JSON.stringify({ ok: true }),
    };
  }
  const bridge = window.LifeHubHealthBridge;
  if (!bridge || typeof bridge.readDailySteps !== 'function') {
    return null;
  }
  return bridge;
}

/**
 * Android Health Connect provider adapter.
 *
 * Strictly delegates to the native Android WebView / wrapper bridge
 * (`window.LifeHubHealthBridge`). In a standard web browser, this adapter
 * honestly reports that native Android integration is required and never
 * fabricates step measurements.
 */
export class AndroidHealthConnectProvider implements StepHealthProvider {
  readonly id = 'health_connect' as const;
  readonly displayName = 'Android Health Connect';
  readonly platformLabel = 'Android native companion bridge';
  readonly requiredPermissions = ALLOWED_READ_STEP_PERMISSIONS.health_connect;
  readonly isNativeOnly = true;

  async checkAvailability(): Promise<ProviderAvailability> {
    const bridge = getAndroidBridge();
    if (!bridge) {
      return {
        available: false,
        reason: 'ANDROID_NATIVE_BRIDGE_REQUIRED',
        message:
          'Android Health Connect requires the Life Hub Android companion app or native WebView wrapper. Standard web browsers cannot read Health Connect directly.',
      };
    }

    try {
      const raw = await bridge.checkAvailability();
      return parseBridgeResponse<ProviderAvailability>(raw);
    } catch (err) {
      return {
        available: false,
        reason: 'UNKNOWN',
        message: err instanceof Error ? err.message : 'Unable to check Health Connect availability.',
      };
    }
  }

  async getPermissionStatus(): Promise<PermissionResult> {
    const bridge = getAndroidBridge();
    if (!bridge) {
      return {
        granted: false,
        state: 'unknown',
        grantedScopes: [],
        historyDaysAllowed: 30,
        message: 'Native Android bridge not detected in this browser.',
      };
    }

    try {
      const raw = await bridge.getPermissionStatus();
      const parsed = parseBridgeResponse<PermissionResult>(raw);
      // Enforce least-privilege client-side guard as well
      const allowed = new Set(this.requiredPermissions);
      return {
        ...parsed,
        grantedScopes: (parsed.grantedScopes || []).filter((scope) => allowed.has(scope)),
      };
    } catch (err) {
      return {
        granted: false,
        state: 'unknown',
        grantedScopes: [],
        historyDaysAllowed: 30,
        message: err instanceof Error ? err.message : 'Unable to verify step permission status.',
      };
    }
  }

  async requestStepPermission(): Promise<PermissionResult> {
    const bridge = getAndroidBridge();
    if (!bridge) {
      return {
        granted: false,
        state: 'unknown',
        grantedScopes: [],
        historyDaysAllowed: 30,
        message:
          'Open Life Hub inside the Android native wrapper to grant android.permission.health.READ_STEPS.',
      };
    }

    try {
      const raw = await bridge.requestReadStepsPermission();
      const parsed = parseBridgeResponse<PermissionResult>(raw);
      const allowed = new Set(this.requiredPermissions);
      return {
        ...parsed,
        grantedScopes: (parsed.grantedScopes || []).filter((scope) => allowed.has(scope)),
      };
    } catch (err) {
      return {
        granted: false,
        state: 'denied',
        grantedScopes: [],
        historyDaysAllowed: 30,
        message: err instanceof Error ? err.message : 'Step permission request failed.',
      };
    }
  }

  async fetchDailySteps(options: { startDate: string; endDate: string }): Promise<FetchStepsResult> {
    const bridge = getAndroidBridge();
    if (!bridge) {
      return {
        ok: false,
        records: [],
        historyDaysAllowed: 30,
        dateFrom: options.startDate,
        dateTo: options.endDate,
        errorCode: 'ANDROID_NATIVE_BRIDGE_REQUIRED',
        errorMessage:
          'Health Connect step data can only be read from the Android native wrapper, not a standard web browser.',
      };
    }

    try {
      const raw = await bridge.readDailySteps(options.startDate, options.endDate);
      return parseBridgeResponse<FetchStepsResult>(raw);
    } catch (err) {
      return {
        ok: false,
        records: [],
        historyDaysAllowed: 30,
        dateFrom: options.startDate,
        dateTo: options.endDate,
        errorCode: 'NATIVE_READ_FAILED',
        errorMessage: err instanceof Error ? err.message : 'Failed to read daily steps from Health Connect.',
      };
    }
  }

  openSystemSettings(): boolean {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.openHealthConnectSettings === 'function') {
      bridge.openHealthConnectSettings();
      return true;
    }
    return false;
  }

  async disconnect(): Promise<{ ok: boolean; message?: string }> {
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.disconnect === 'function') {
      try {
        const raw = await bridge.disconnect();
        return parseBridgeResponse<{ ok: boolean; message?: string }>(raw);
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to disconnect native bridge.',
        };
      }
    }
    return { ok: true };
  }
}

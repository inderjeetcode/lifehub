import test from 'node:test';
import assert from 'node:assert/strict';
import { AndroidHealthConnectProvider } from '../src/lib/health-providers/android-health-connect.ts';

const provider = new AndroidHealthConnectProvider();

test('browser without a native bridge reports unavailable and returns no steps', async () => {
  delete globalThis.window;
  assert.equal((await provider.checkAvailability()).available, false);
  const result = await provider.fetchDailySteps({ startDate: '2026-01-01', endDate: '2026-01-02' });
  assert.equal(result.ok, false);
  assert.deepEqual(result.records, []);
});

test('denied permission remains denied', async () => {
  globalThis.window = {
    LifeHubHealthBridge: {
      readDailySteps: () => '{}',
      requestReadStepsPermission: () => JSON.stringify({
        granted: false, state: 'denied', grantedScopes: [], historyDaysAllowed: 30,
      }),
    },
  };
  const result = await provider.requestStepPermission();
  assert.equal(result.granted, false);
  assert.equal(result.state, 'denied');
  delete globalThis.window;
});

test('native records are returned without creating missing days', async () => {
  const records = [{ recordDate: '2026-01-02', steps: 1234 }];
  globalThis.window = {
    LifeHubHealthBridge: {
      readDailySteps: (startDate, endDate) => JSON.stringify({
        ok: true, records, dateFrom: startDate, dateTo: endDate, historyDaysAllowed: 30,
      }),
    },
  };
  const result = await provider.fetchDailySteps({ startDate: '2026-01-01', endDate: '2026-01-02' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.records, records);
  delete globalThis.window;
});

test('native read failures return an error without invented records', async () => {
  globalThis.window = {
    LifeHubHealthBridge: {
      readDailySteps: () => { throw new Error('Read failed'); },
    },
  };
  const result = await provider.fetchDailySteps({ startDate: '2026-01-01', endDate: '2026-01-02' });
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, 'NATIVE_READ_FAILED');
  assert.deepEqual(result.records, []);
  delete globalThis.window;
});


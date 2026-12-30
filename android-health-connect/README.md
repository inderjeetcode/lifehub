# Android Health Connect Native Wrapper

Life Hub's web interface **cannot** access Android Health Connect directly from a standard web browser. Use this modular Android companion/WebView module to grant strictly minimal step-read permission (`android.permission.health.READ_STEPS`), aggregate daily step totals via the official Health Connect SDK, and synchronize them with Life Hub's PostgreSQL backend (`POST /api/v1/health/steps/sync`).

## Files Included

- `AndroidManifest.permissions.xml` — Minimal permission declaration (`READ_STEPS` only) + required Health Connect privacy rationale intent filters for Android 13 and Android 14+.
- `build.gradle.kts` — Gradle dependency snippet for `androidx.health.connect:connect-client` and `WorkManager`.
- `HealthConnectStepManager.kt` — Kotlin helper that checks availability, verifies/requests **only** `READ_STEPS`, aggregates daily totals via `aggregateGroupByPeriod` (avoiding double-counting overlapping phone + watch samples), handles revoked permissions & historical range limits, and exposes `LifeHubHealthWebBridge` (`@JavascriptInterface`) matching `src/lib/health-providers/android-health-connect.ts`.
- `StepSyncWorker.kt` — Optional `CoroutineWorker` for periodic background synchronization while the app is closed.

## Permission Guarantee

This integration requests **only**:

```
android.permission.health.READ_STEPS
```

It never requests write permissions, heart rate, sleep, nutrition, location, or unrelated health scopes. Life Hub's backend (`POST /api/v1/health/steps/sync`) also rejects any payload containing unexpected permission scopes with HTTP `422`.

## Integration Steps (Android Studio)

1. Set `minSdk = 26` and `compileSdk = 34` (or higher) in your Android app module.
2. Add the dependencies from `build.gradle.kts`.
3. Merge the declarations in `AndroidManifest.permissions.xml` into your app's `AndroidManifest.xml`.
4. Implement a Privacy Policy Rationale activity explaining that Life Hub only reads daily step totals to track your step goal inside your personal account.
5. Attach `LifeHubHealthWebBridge` to your WebView **only for trusted Life Hub origins (HTTPS)**:
   ```kotlin
   webView.settings.javaScriptEnabled = true
   webView.addJavascriptInterface(
       LifeHubHealthWebBridge(
           context = this,
           scope = lifecycleScope,
           webView = webView,
           allowedOrigin = "https://your-lifehub-domain.com",
           onRequestPermission = { permissionLauncher.launch(it) },
       ),
       "LifeHubHealthBridge"
   )
   ```
6. Inside your `ActivityResultContracts` launcher (`PermissionController.createRequestPermissionResultContract()`), invoke `LifeHubHealthWebBridge.onPermissionResult(granted)` so the web UI updates immediately.
7. Optionally schedule `StepSyncWorker` via `WorkManager` with the user's session Bearer token stored securely in `EncryptedSharedPreferences`.

## Future iOS (Apple Health / HealthKit) Parity

The web adapter contract (`src/lib/health-providers/types.ts`) and backend endpoint (`POST /api/v1/health/steps/sync`) accept `provider: "apple_health"` with `HKQuantityTypeIdentifierStepCount` only. Add a Swift `WKScriptMessageHandler` bridge matching the same JSON payload shape to enable Apple Health without changing the database schema or Health UI.

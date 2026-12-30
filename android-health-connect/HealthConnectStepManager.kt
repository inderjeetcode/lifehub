package com.lifehub.healthconnect

import android.content.Context
import android.content.Intent
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.Period
import kotlin.math.roundToInt

/**
 * Manages strictly minimal READ_STEPS access to Android Health Connect.
 *
 * - Never requests write permissions or unrelated health scopes.
 * - Uses aggregateGroupByPeriod(Period.ofDays(1)) so overlapping phone and
 *   wearable step samples are deduplicated by Health Connect itself.
 * - Handles SDK unavailability, revoked permissions, and 30-day history limits honestly.
 */
class HealthConnectStepManager(private val context: Context) {

    companion object {
        const val READ_STEPS_PERMISSION_STRING = "android.permission.health.READ_STEPS"
        const val DEFAULT_HISTORY_DAYS_LIMIT = 30
        const val MAX_SYNC_RANGE_DAYS = 90
        private const val DEFAULT_STRIDE_METERS = 0.76
        private const val DEFAULT_KCAL_PER_STEP = 0.04

        val REQUIRED_PERMISSIONS: Set<String> = setOf(
            HealthPermission.getReadPermission(StepsRecord::class)
        )
    }

    private val client: HealthConnectClient? by lazy {
        val status = HealthConnectClient.getSdkStatus(context)
        if (status == HealthConnectClient.SDK_AVAILABLE) {
            HealthConnectClient.getOrCreate(context)
        } else {
            null
        }
    }

    fun checkAvailability(): JSONObject {
        val status = HealthConnectClient.getSdkStatus(context)
        return JSONObject().apply {
            when (status) {
                HealthConnectClient.SDK_AVAILABLE -> {
                    put("available", true)
                    put("message", "Android Health Connect is available.")
                }
                HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                    put("available", false)
                    put("reason", "HEALTH_CONNECT_UPDATE_REQUIRED")
                    put("message", "Update the Health Connect app from Google Play to sync steps.")
                }
                else -> {
                    put("available", false)
                    put("reason", "HEALTH_CONNECT_NOT_INSTALLED")
                    put("message", "Android Health Connect is not installed or supported on this device.")
                }
            }
        }
    }

    suspend fun getPermissionStatus(): JSONObject {
        val hc = client ?: return JSONObject().apply {
            put("granted", false)
            put("state", "unknown")
            put("grantedScopes", JSONArray())
            put("historyDaysAllowed", DEFAULT_HISTORY_DAYS_LIMIT)
            put("message", "Health Connect is unavailable on this device.")
        }

        return try {
            val granted = hc.permissionController.getGrantedPermissions()
            val hasReadSteps = granted.containsAll(REQUIRED_PERMISSIONS)
            val filteredScopes = JSONArray().apply {
                if (hasReadSteps) put(READ_STEPS_PERMISSION_STRING)
            }
            JSONObject().apply {
                put("granted", hasReadSteps)
                put("state", if (hasReadSteps) "granted" else "revoked")
                put("grantedScopes", filteredScopes)
                put("historyDaysAllowed", DEFAULT_HISTORY_DAYS_LIMIT)
                if (!hasReadSteps) {
                    put("message", "Step read permission has not been granted or was revoked.")
                }
            }
        } catch (e: SecurityException) {
            JSONObject().apply {
                put("granted", false)
                put("state", "revoked")
                put("grantedScopes", JSONArray())
                put("historyDaysAllowed", DEFAULT_HISTORY_DAYS_LIMIT)
                put("message", "Health Connect permission was revoked in system settings.")
            }
        } catch (e: Exception) {
            JSONObject().apply {
                put("granted", false)
                put("state", "unknown")
                put("grantedScopes", JSONArray())
                put("historyDaysAllowed", DEFAULT_HISTORY_DAYS_LIMIT)
                put("message", e.message ?: "Unable to query permission status.")
            }
        }
    }

    /**
     * Reads daily step totals between [startDate] and [endDate] (YYYY-MM-DD inclusive).
     * Never fabricates missing days; only returns days actually recorded by Health Connect.
     */
    suspend fun readDailySteps(startDate: LocalDate, endDate: LocalDate): JSONObject {
        val hc = client ?: return JSONObject().apply {
            put("ok", false)
            put("records", JSONArray())
            put("dateFrom", startDate.toString())
            put("dateTo", endDate.toString())
            put("historyDaysAllowed", DEFAULT_HISTORY_DAYS_LIMIT)
            put("errorCode", "HEALTH_CONNECT_NOT_INSTALLED")
            put("errorMessage", "Health Connect is not available on this device.")
        }

        val status = getPermissionStatus()
        if (!status.optBoolean("granted", false)) {
            return JSONObject().apply {
                put("ok", false)
                put("records", JSONArray())
                put("dateFrom", startDate.toString())
                put("dateTo", endDate.toString())
                put("historyDaysAllowed", DEFAULT_HISTORY_DAYS_LIMIT)
                put("permissionRevoked", true)
                put("errorCode", "PERMISSION_REVOKED")
                put("errorMessage", "Step read permission is missing or was revoked.")
            }
        }

        return try {
            val safeEnd = if (endDate.isAfter(LocalDate.now())) LocalDate.now() else endDate
            val earliestAllowed = LocalDate.now().minusDays(MAX_SYNC_RANGE_DAYS.toLong())
            val safeStart = if (startDate.isBefore(earliestAllowed)) earliestAllowed else startDate

            val request = AggregateGroupByPeriodRequest(
                metrics = setOf(StepsRecord.COUNT_TOTAL),
                timeRangeFilter = TimeRangeFilter.between(
                    LocalDateTime.of(safeStart, LocalTime.MIDNIGHT),
                    LocalDateTime.of(safeEnd.plusDays(1), LocalTime.MIDNIGHT)
                ),
                timeRangeSlicer = Period.ofDays(1)
            )

            val buckets = hc.aggregateGroupByPeriod(request)
            val recordsJson = JSONArray()

            for (bucket in buckets) {
                val count = bucket.result[StepsRecord.COUNT_TOTAL] ?: continue
                if (count < 0L) continue
                val dateKey = bucket.startTime.toLocalDate().toString()
                val origins = bucket.result.dataOrigins
                val originPkg = origins.firstOrNull()?.packageName

                val stepsInt = count.toInt()
                val estDistanceMeters = (stepsInt * DEFAULT_STRIDE_METERS).roundToInt()
                val estCalories = (stepsInt * DEFAULT_KCAL_PER_STEP).roundToInt()

                recordsJson.put(
                    JSONObject().apply {
                        put("recordDate", dateKey)
                        put("steps", stepsInt)
                        put("distanceMeters", estDistanceMeters)
                        put("estimatedCalories", estCalories)
                        if (originPkg != null) put("sourceAppPackage", originPkg)
                        put("externalRecordId", "hc:$dateKey")
                    }
                )
            }

            JSONObject().apply {
                put("ok", true)
                put("records", recordsJson)
                put("dateFrom", safeStart.toString())
                put("dateTo", safeEnd.toString())
                put("historyDaysAllowed", DEFAULT_HISTORY_DAYS_LIMIT)
            }
        } catch (e: SecurityException) {
            JSONObject().apply {
                put("ok", false)
                put("records", JSONArray())
                put("dateFrom", startDate.toString())
                put("dateTo", endDate.toString())
                put("historyDaysAllowed", DEFAULT_HISTORY_DAYS_LIMIT)
                put("permissionRevoked", true)
                put("errorCode", "PERMISSION_REVOKED")
                put("errorMessage", "Health Connect revoked READ_STEPS access during sync.")
            }
        } catch (e: Exception) {
            JSONObject().apply {
                put("ok", false)
                put("records", JSONArray())
                put("dateFrom", startDate.toString())
                put("dateTo", endDate.toString())
                put("historyDaysAllowed", DEFAULT_HISTORY_DAYS_LIMIT)
                put("errorCode", "HEALTH_CONNECT_READ_ERROR")
                put("errorMessage", e.message ?: "Failed to aggregate daily steps.")
            }
        }
    }

    fun openSettingsIntent(): Intent {
        return Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }
}

/**
 * WebView JavaScript bridge exposed as `window.LifeHubHealthBridge`.
 * Verify the WebView URL matches your trusted HTTPS origin before returning data.
 */
class LifeHubHealthWebBridge(
    private val context: Context,
    private val scope: CoroutineScope,
    private val webView: WebView,
    private val allowedOrigin: String,
    private val onRequestPermission: (Set<String>) -> Unit,
) {
    private val manager = HealthConnectStepManager(context)

    private fun isTrustedOrigin(): Boolean {
        var current = ""
        val latch = java.util.concurrent.CountDownLatch(1)
        webView.post {
            current = webView.url ?: ""
            latch.countDown()
        }
        latch.await()
        return current.startsWith(allowedOrigin)
    }

    @JavascriptInterface
    fun checkAvailability(): String {
        if (!isTrustedOrigin()) {
            return JSONObject().put("available", false).put("message", "Untrusted origin.").toString()
        }
        return manager.checkAvailability().toString()
    }

    @JavascriptInterface
    fun getPermissionStatus(): String {
        if (!isTrustedOrigin()) {
            return JSONObject().put("granted", false).put("state", "unknown").toString()
        }
        return kotlinx.coroutines.runBlocking(Dispatchers.IO) {
            manager.getPermissionStatus().toString()
        }
    }

    @JavascriptInterface
    fun requestReadStepsPermission(): String {
        if (!isTrustedOrigin()) {
            return JSONObject().put("granted", false).put("state", "denied").toString()
        }
        scope.launch(Dispatchers.Main) {
            onRequestPermission(HealthConnectStepManager.REQUIRED_PERMISSIONS)
        }
        return kotlinx.coroutines.runBlocking(Dispatchers.IO) {
            manager.getPermissionStatus().toString()
        }
    }

    @JavascriptInterface
    fun readDailySteps(startDate: String, endDate: String): String {
        if (!isTrustedOrigin()) {
            return JSONObject()
                .put("ok", false)
                .put("errorCode", "UNTRUSTED_ORIGIN")
                .put("errorMessage", "Origin not allowed to read Health Connect.")
                .toString()
        }
        return kotlinx.coroutines.runBlocking(Dispatchers.IO) {
            val start = runCatching { LocalDate.parse(startDate) }.getOrElse { LocalDate.now().minusDays(29) }
            val end = runCatching { LocalDate.parse(endDate) }.getOrElse { LocalDate.now() }
            manager.readDailySteps(start, end).toString()
        }
    }

    @JavascriptInterface
    fun openHealthConnectSettings() {
        if (!isTrustedOrigin()) return
        context.startActivity(manager.openSettingsIntent())
    }

    @JavascriptInterface
    fun disconnect(): String {
        return JSONObject().put("ok", true).toString()
    }
}

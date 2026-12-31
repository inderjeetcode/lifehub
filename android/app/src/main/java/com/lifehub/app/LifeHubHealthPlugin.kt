package com.lifehub.app

import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResultLauncher
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.Period

@CapacitorPlugin(name = "LifeHubHealth")
class LifeHubHealthPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val readSteps = HealthPermission.getReadPermission(StepsRecord::class)
    private lateinit var permissionLauncher: ActivityResultLauncher<Set<String>>
    private var pendingPermission: PluginCall? = null

    override fun load() {
        permissionLauncher = activity.registerForActivityResult(
            PermissionController.createRequestPermissionResultContract()
        ) { granted ->
            pendingPermission?.resolve(permissionResult(granted.contains(readSteps)))
            pendingPermission = null
        }
    }

    private fun permissionResult(granted: Boolean): JSObject = JSObject().apply {
        put("granted", granted)
        put("state", if (granted) "granted" else "denied")
        put("grantedScopes", JSONArray().apply { if (granted) put(readSteps) })
        put("historyDaysAllowed", 30)
    }

    private fun available(): Boolean =
        HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE

    @PluginMethod
    fun checkAvailability(call: PluginCall) {
        val status = HealthConnectClient.getSdkStatus(context)
        call.resolve(JSObject().apply {
            put("available", status == HealthConnectClient.SDK_AVAILABLE)
            put("message", when (status) {
                HealthConnectClient.SDK_AVAILABLE -> "Health Connect is available."
                HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "Install or update Health Connect to sync steps."
                else -> "Health Connect is unavailable on this device."
            })
            if (status != HealthConnectClient.SDK_AVAILABLE) {
                put("reason", if (status == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED)
                    "HEALTH_CONNECT_UPDATE_REQUIRED" else "DEVICE_UNSUPPORTED")
            }
        })
    }

    @PluginMethod
    fun getPermissionStatus(call: PluginCall) {
        scope.launch {
            try {
                val granted = available() && HealthConnectClient.getOrCreate(context)
                    .permissionController.getGrantedPermissions().contains(readSteps)
                call.resolve(permissionResult(granted))
            } catch (e: Exception) {
                call.reject("Unable to check step permission.", e)
            }
        }
    }

    @PluginMethod
    fun requestStepPermission(call: PluginCall) {
        activity.runOnUiThread {
            if (!available()) {
                call.resolve(permissionResult(false))
                return@runOnUiThread
            }
            if (pendingPermission != null) {
                call.reject("A permission request is already open.")
                return@runOnUiThread
            }
            try {
                pendingPermission = call
                permissionLauncher.launch(setOf(readSteps))
            } catch (e: Exception) {
                pendingPermission = null
                call.reject("Unable to request step permission.", e)
            }
        }
    }

    @PluginMethod
    fun readDailySteps(call: PluginCall) {
        scope.launch {
            try {
                val start = LocalDate.parse(requireNotNull(call.getString("startDate")))
                val end = LocalDate.parse(requireNotNull(call.getString("endDate")))
                val today = LocalDate.now()
                require(!start.isAfter(end) && !end.isAfter(today) && !start.isBefore(today.minusDays(29)))
                if (!available()) {
                    call.reject("Health Connect is unavailable.")
                    return@launch
                }
                val client = HealthConnectClient.getOrCreate(context)
                if (!client.permissionController.getGrantedPermissions().contains(readSteps)) {
                    call.resolve(JSObject().apply {
                        put("ok", false)
                        put("records", JSONArray())
                        put("dateFrom", start.toString())
                        put("dateTo", end.toString())
                        put("historyDaysAllowed", 30)
                        put("permissionRevoked", true)
                        put("errorCode", "PERMISSION_REVOKED")
                        put("errorMessage", "Step read permission is missing.")
                    })
                    return@launch
                }
                val buckets = client.aggregateGroupByPeriod(AggregateGroupByPeriodRequest(
                    metrics = setOf(StepsRecord.COUNT_TOTAL),
                    timeRangeFilter = TimeRangeFilter.between(
                        start.atTime(LocalTime.MIDNIGHT), end.plusDays(1).atTime(LocalTime.MIDNIGHT)
                    ),
                    timeRangeSlicer = Period.ofDays(1)
                ))
                val records = JSONArray()
                for (bucket in buckets) {
                    val count = bucket.result[StepsRecord.COUNT_TOTAL] ?: continue
                    val date = bucket.startTime.toLocalDate().toString()
                    records.put(JSONObject().apply {
                        put("recordDate", date)
                        put("steps", count)
                        put("externalRecordId", "hc:$date")
                    })
                }
                call.resolve(JSObject().apply {
                    put("ok", true)
                    put("records", records)
                    put("dateFrom", start.toString())
                    put("dateTo", end.toString())
                    put("historyDaysAllowed", 30)
                })
            } catch (e: Exception) {
                call.reject("Unable to read daily steps.", e)
            }
        }
    }

    @PluginMethod
    fun openSettings(call: PluginCall) {
        try {
            activity.startActivity(Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS))
            call.resolve()
        } catch (e: Exception) {
            call.reject("Unable to open Health Connect settings.", e)
        }
    }

    override fun handleOnDestroy() {
        scope.cancel()
        pendingPermission?.reject("Activity closed.")
        pendingPermission = null
        super.handleOnDestroy()
    }
}

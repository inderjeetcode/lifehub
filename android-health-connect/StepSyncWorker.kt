package com.lifehub.healthconnect

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate

/**
 * Optional periodic background worker that reads the last 7 days of daily step
 * totals from Health Connect and uploads them to Life Hub's idempotent sync API:
 *   POST /api/v1/health/steps/sync
 *
 * Provide `apiBaseUrl` and the user's Bearer session token from EncryptedSharedPreferences
 * via WorkManager inputData. Never hardcode credentials or tokens in source code.
 */
class StepSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters,
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        val apiBaseUrl = inputData.getString("apiBaseUrl") ?: return Result.failure()
        val authToken = inputData.getString("authToken") ?: return Result.failure()
        val manager = HealthConnectStepManager(applicationContext)

        val end = LocalDate.now()
        val start = end.minusDays(6)
        val readResult = manager.readDailySteps(start, end)

        if (readResult.optBoolean("permissionRevoked", false)) {
            postProviderStatus(
                apiBaseUrl = apiBaseUrl,
                authToken = authToken,
                status = "permission_revoked",
                permissionState = "revoked",
                errorCode = "PERMISSION_REVOKED",
                errorMessage = readResult.optString("errorMessage", "READ_STEPS permission revoked."),
            )
            return Result.success()
        }

        if (!readResult.optBoolean("ok", false)) {
            postProviderStatus(
                apiBaseUrl = apiBaseUrl,
                authToken = authToken,
                status = "error",
                permissionState = "unknown",
                errorCode = readResult.optString("errorCode", "SYNC_ERROR"),
                errorMessage = readResult.optString("errorMessage", "Unable to read steps."),
            )
            return Result.retry()
        }

        val payload = JSONObject().apply {
            put("provider", "health_connect")
            put("triggerType", "background")
            put("requestedPermissions", JSONArray().put(HealthConnectStepManager.READ_STEPS_PERMISSION_STRING))
            put("historyDaysAllowed", readResult.optInt("historyDaysAllowed", 30))
            put("dateFrom", readResult.optString("dateFrom"))
            put("dateTo", readResult.optString("dateTo"))
            put("records", readResult.optJSONArray("records") ?: JSONArray())
        }

        return try {
            val statusCode = postJson(
                urlStr = "${apiBaseUrl.trimEnd('/')}/api/v1/health/steps/sync",
                authToken = authToken,
                body = payload.toString(),
            )
            if (statusCode in 200..299) Result.success() else Result.retry()
        } catch (e: Exception) {
            Result.retry()
        }
    }

    private fun postProviderStatus(
        apiBaseUrl: String,
        authToken: String,
        status: String,
        permissionState: String,
        errorCode: String,
        errorMessage: String,
    ) {
        runCatching {
            val body = JSONObject().apply {
                put("status", status)
                put("permissionState", permissionState)
                put("errorCode", errorCode)
                put("errorMessage", errorMessage)
            }.toString()
            postJson(
                urlStr = "${apiBaseUrl.trimEnd('/')}/api/v1/health/integrations/health_connect/status",
                authToken = authToken,
                body = body,
            )
        }
    }

    private fun postJson(urlStr: String, authToken: String, body: String): Int {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 15000
            readTimeout = 15000
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Authorization", "Bearer $authToken")
            setRequestProperty("X-Requested-With", "LifeHub")
        }
        conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        return conn.responseCode
    }
}

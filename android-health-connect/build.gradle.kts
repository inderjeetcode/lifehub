// Add to your Android app module's build.gradle.kts
android {
    compileSdk = 35
    defaultConfig {
        minSdk = 26 // Required by Health Connect SDK
        targetSdk = 35
    }
}

dependencies {
    // Official Android Health Connect client
    implementation("androidx.health.connect:connect-client:1.1.0-alpha11")

    // Coroutines & Lifecycle for safe async queries
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")

    // Optional background step sync
    implementation("androidx.work:work-runtime-ktx:2.10.0")
}

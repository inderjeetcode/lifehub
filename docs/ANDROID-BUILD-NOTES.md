# Android build notes

The Capacitor 7 Android project uses application ID `com.lifehub.app` and
version name `1.0` with version code `1`.

From the repository root, install dependencies with
`npm ci --legacy-peer-deps`, run `npm run build` and `npm run lint`,
then run `npx cap sync android`. The legacy peer option is needed for the
existing Vite and esbuild peer dependency combination.

With a compatible JDK and Android SDK installed, run
`android/gradlew assembleDebug` on macOS or Linux, or
`android\gradlew.bat assembleDebug` on Windows, from the repository root.
The debug APK is written under `android/app/build/outputs/apk/debug/`.

Launcher and splash artwork can be regenerated on Windows with
`scripts/generate-android-art.ps1`.

The web build, TypeScript check and Capacitor sync have been verified.
Android compilation and device behavior still require verification with the
Android toolchain and a device or emulator.

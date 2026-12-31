# Android build pipeline

This setup uses a JSON Capacitor configuration (to avoid TypeScript config-loader compatibility issues) and a GitHub Actions debug-APK build. The workflow uses Node 24 to match the engine requirements of the locked Firebase packages.

## What happens
- A push to `main` (or manual workflow dispatch) builds the Vite frontend.
- GitHub Actions installs Capacitor, creates/synchronizes the Android wrapper, builds a debug APK, and uploads it as a 14-day workflow artifact.
- This does **not** publish to Netlify, modify Neon, or deploy an app update to devices.

## Important limitations before production release
- The first APK is a debug build, not a signed release APK.
- Android package updates require a stable application ID and the same signing certificate. Create and securely store a release keystore outside the repository before distributing a release APK.
- This pipeline does not yet implement in-app update detection/installation. A later step must add an update manifest/checker and Android package-installer flow (user confirmation is required by Android). Native plugin/permission changes still require a new APK.
- Firebase Google sign-in currently uses `signInWithPopup`; validate this on a real Android device and implement native OAuth if required.
- Health Connect integration must be separately wired to a Capacitor native plugin and tested on-device.

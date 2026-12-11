# Attendance app for iPhone and Android (no server needed)

An unofficial student app that runs entirely on the phone and talks straight to the college SIS.

## Files
- `www/api.js`: college data only (login, SIS requests, OD apply).
- `www/app.js`, `www/app.css`: the screens. `www/demo.js`: sample data.
- `scripts/`: what the builds change in the generated iOS and Android projects.
- `PRIVACY.md`: privacy policy. `APPSTORE.md`: what store submission still needs.

## Build
Push to `main`, or run the workflow from **Actions**.

- **iPhone:** *Build iOS IPA*, download `attendance-unsigned-ipa`, install with Sideloadly. A free Apple ID signature lasts 7 days.
- **Android:** *Build Android APK*, download `attendance-apk`, unzip, open `attendance.apk` on the phone and allow installing from that source.

## Android signing key
Add two repository secrets (**Settings > Secrets and variables > Actions**): `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`. Without them each APK is signed with a one-time key, so the old app must be removed before installing a newer one. Keep a copy of the keystore; never commit it.

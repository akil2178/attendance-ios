# Attendance iOS app (no server needed)

A small attendance app that runs entirely on the phone. It talks straight to the college SIS.

## Files
- `www/api.js`: college data only (login, SIS requests, OD apply).
- `www/app.js`, `www/app.css`: the screens. No framework, no downloaded fonts.
- The roll number and password are saved in the iOS Keychain. The last numbers are kept on the phone so the app opens at once, then refreshes.
- **Log out** deletes both.

## Build
Push to `main`, or run **Actions > Build iOS IPA**. Download `attendance-unsigned-ipa`, then sign and install it with Sideloadly.

A free Apple ID signature lasts 7 days. A paid developer account lasts about a year.

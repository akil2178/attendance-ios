# Attendance iOS app (no server needed)

The Laudea attendance web app, running entirely on the phone. It talks straight to the college SIS, so no Render server is involved.

## How it works
- `www/` is the web build. `www/local-engine.js` does the job of the old `server/server.cjs` inside the app.
- After the first successful login, the roll number and password are saved in the iOS Keychain and the app signs in by itself on each launch.
- **Forget saved login** on the login screen deletes them.
- The admin portal is not available in this version.

## Build
Push to `main`, or run **Actions > Build iOS IPA**. Download `attendance-unsigned-ipa`, then sign and install it with Sideloadly.

A free Apple ID signature lasts 7 days. A paid developer account lasts about a year.

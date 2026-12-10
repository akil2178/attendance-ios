# Attendance iOS wrapper (passcode lock)

A Capacitor app that opens `https://attendance-1-1qds.onrender.com/` after a passcode check.
The first launch asks you to create a passcode; later launches ask you to enter it.

## Important limits
- An `.ipa` can only be built and signed on a Mac with Xcode. Windows cannot produce one directly.
- Installing on a real iPhone outside the App Store needs an Apple Developer account (about $99/year), or use a free account for 7-day test builds.
- The passcode is checked inside the app only. The real login stays on the portal. Anyone with the unlocked phone can still reach the site, so this is a convenience lock, not strong security.

## Steps on a Mac
1. Install Node.js LTS, then in this folder run:
   ```
   npm install
   npx cap add ios
   npx cap sync ios
   npx cap open ios
   ```
2. In Xcode: select the **App** target, set **Signing & Capabilities > Team** to your Apple ID or developer team, and change the Bundle Identifier from `com.example.attendance` to one you own.
3. Pick **Any iOS Device (arm64)** as the destination, then **Product > Archive**.
4. In the Organizer window, click **Distribute App > Ad Hoc** (or **Development**) and export the `.ipa`.

## No Mac?
Cloud Mac builders such as Codemagic or EAS Build can run the same steps from this folder and produce the `.ipa` for you.

## Notes
- Edit `PORTAL_URL` in `www/index.html` if the site address changes.
- After any change to `www/`, run `npx cap sync ios` again.

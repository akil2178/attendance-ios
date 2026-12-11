# Putting this app on the App Store

Nobody can promise approval. The code side is ready; three things below need you.

## Blockers only you can clear
1. **Written permission from PSG iTech.** The app signs in to the college system and shows its crest. Guidelines 5.2.1 and 5.2.2 require permission, and Apple can ask to see it. Without it, expect rejection.
2. **Apple Developer Program** (US$99 a year). A free Apple ID cannot submit.
3. **Upload and store page.** Sign the build with your paid account and upload it to App Store Connect.

## Already handled in the build
| Rule | What the app does |
|---|---|
| Xcode 26 / iOS 26 SDK for uploads | Built on `macos-26`; the build fails otherwise |
| 2.1 reviewer access | "Try with sample data" on the login screen |
| 4.2 more than a website | Own screens, offline copy, secure saved login |
| 4.8 login services | Not needed: existing education account only |
| 5.1.1 privacy policy | In the app, and `PRIVACY.md` |
| Privacy manifest, encryption question | `PrivacyInfo.xcprivacy`, `ITSAppUsesNonExemptEncryption = false` |
| Bundle ID | `io.github.akil2178.attendance` |

## Letter to send the college
> Subject: Permission to publish a student attendance app
>
> Sir/Madam, I am a student and have made an app that lets students see their own attendance, marks and timetable and apply for OD, using their existing login on the college system. Passwords go only to the college servers. I request written permission to (1) let the app use the college system and (2) use the college name and crest, to publish it on the App Store and Google Play. I can show the app and its source code.

## Store page text
- Name: pick one that is free in App Store Connect, for example "iTech Attendance" (needs the permission above).
- Subtitle: Attendance, OD and marks
- Category: Education
- Privacy policy URL: https://github.com/akil2178/attendance-ios/blob/main/PRIVACY.md
- Support URL: https://github.com/akil2178/attendance-ios/issues
- Description: See your attendance with and without OD, subject by subject, how many hours you can skip or need to attend, your assessment marks and timetable, and apply for OD. Unofficial student app; needs your college login.
- Screenshots: take them in sample mode, so no real student data appears.

## App Review notes
> This app is for students of PSG Institute of Technology and Applied Research who already have a college account. Accounts are not created in the app. Real accounts belong to students, so we cannot share one. Tap "Try with sample data" on the first screen to use every feature with made-up data. Permission from the college is attached.

Apple wants **prior approval** to use a sample mode instead of a demo account. Ask in App Store Connect (Contact Us, App Review) before submitting, or ask the college for a test account.

## App Privacy answers
Data collection: the developer collects nothing. No tracking. If Apple considers the college a third party that receives data for you, declare User ID and Other User Content, linked to the user, for app functionality only.

## Later
Apple has announced that from April 2027 uploads need the iOS 27 SDK and iOS 15 or later. Revisit the build then.

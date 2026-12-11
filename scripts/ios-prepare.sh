#!/usr/bin/env bash
# Run after `npx cap add ios`: art, status bar, encryption answer, privacy manifest.
set -euo pipefail
ASSETS=ios/App/App/Assets.xcassets
PLIST=ios/App/App/Info.plist

test -f "$ASSETS/AppIcon.appiconset/AppIcon-512@2x.png"
cp native/icon-1024.png "$ASSETS/AppIcon.appiconset/AppIcon-512@2x.png"
for f in "$ASSETS"/Splash.imageset/*.png; do cp native/splash.png "$f"; done

# White status bar text over the indigo header
plutil -replace UIViewControllerBasedStatusBarAppearance -bool false "$PLIST"
plutil -replace UIStatusBarStyle -string UIStatusBarStyleLightContent "$PLIST"
# Only standard HTTPS: no export compliance paperwork
plutil -replace ITSAppUsesNonExemptEncryption -bool false "$PLIST"

cp native/PrivacyInfo.xcprivacy ios/App/App/PrivacyInfo.xcprivacy
ruby -e 'require "xcodeproj"' 2>/dev/null || gem install xcodeproj --no-document
ruby <<'RUBY'
require "xcodeproj"
project = Xcodeproj::Project.open("ios/App/App.xcodeproj")
target = project.targets.find { |t| t.name == "App" } or abort("App target not found")
file = project.main_group["App"].new_file("PrivacyInfo.xcprivacy")
target.resources_build_phase.add_file_reference(file)
project.save
RUBY

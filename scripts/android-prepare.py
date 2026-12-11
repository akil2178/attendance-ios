# Run after `npx cap add android`: art, backup off, no cleartext, status bar colour, version.
import os, re, shutil
from pathlib import Path

app = Path("android/app")
res = app / "src/main/res"
shutil.copytree("native/android-res", res, dirs_exist_ok=True)

def edit(path, old, new):
    text = path.read_text(encoding="utf-8")
    if old not in text:
        raise SystemExit(f"{path}: expected text not found: {old}")
    path.write_text(text.replace(old, new, 1), encoding="utf-8")

manifest = app / "src/main/AndroidManifest.xml"
# The saved login must never be copied to a cloud backup.
text = manifest.read_text(encoding="utf-8")
text = re.sub(r'\s+android:allowBackup="\w+"', "", text)
manifest.write_text(text, encoding="utf-8")
edit(manifest, "<application", '<application\n        android:allowBackup="false"\n        android:fullBackupContent="false"\n        android:usesCleartextTraffic="false"')

edit(res / "values/styles.xml", '<item name="windowNoTitle">true</item>',
     '<item name="windowNoTitle">true</item>\n        <item name="android:statusBarColor">#362d84</item>')

gradle = app / "build.gradle"
text = gradle.read_text(encoding="utf-8")
text, a = re.subn(r"versionCode \d+", f"versionCode {int(os.environ.get('BUILD_NUMBER', '1'))}", text)
text, b = re.subn(r'versionName "[^"]*"', f'versionName "{os.environ.get("APP_VERSION", "1.1.0")}"', text)
if not (a and b):
    raise SystemExit("version lines not found")
gradle.write_text(text, encoding="utf-8")

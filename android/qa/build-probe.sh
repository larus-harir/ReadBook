#!/usr/bin/env bash
# One-use instrumentation package. Never signed with the tablet key.
set -eu
out=$(mktemp -d)
cp "$(dirname "$0")/InputProbe.java" "$out/"
cd "$out"
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"
cat > AndroidManifest.xml <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="io.readbook.probe">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
  <application android:label="Readbook input probe"/>
  <instrumentation android:name=".InputProbe" android:targetPackage="io.readbook.probe"/>
</manifest>
XML
javac -source 11 -target 11 -classpath "$sdk" InputProbe.java
d8 --min-api 26 --lib "$sdk" InputProbe.class
aapt package -f -M AndroidManifest.xml -I "$sdk" -F app.apk
aapt add app.apk classes.dex
zipalign -f 4 app.apk aligned.apk
pass=$(openssl rand -hex 20)
keytool -genkeypair -keystore probe.p12 -alias qa -storepass "$pass" -keyalg RSA -dname CN=Emulator -validity 1
apksigner sign --ks probe.p12 --ks-pass pass:"$pass" --out /tmp/probe.apk aligned.apk

#!/bin/sh
# Build the signed Android APK:  sh android/build_apk.sh
# Needs the Android SDK build-tools 35 and a JDK (set ANDROID_ROOT to a folder holding sdk/ and jdk/), and your OWN signing key
# in keys-private/ (exvius-save-forge-release.jks + keystore-password.txt; both are git-ignored and created on first run).
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd); A=$ROOT/android; KEYS=$ROOT/keys-private; mkdir -p $KEYS; AR=${ANDROID_ROOT:-/opt/android}
export JAVA_HOME=$AR/jdk PATH=$AR/jdk/bin:$PATH
BT=$AR/sdk/build-tools/35.0.0; AJ=$AR/sdk/platforms/android-35/android.jar
if [ -z "$OUT" ]; then OUT=$ROOT/ExviusSaveForge.apk; fi
cd $A && rm -rf build && mkdir -p build/classes build/assets
python3 $ROOT/tools/build_web.py build/assets/site >/dev/null
rm -f build/assets/site/sw.js build/assets/site/_headers
$BT/aapt2 compile --dir res -o build/res.zip
$BT/aapt2 link -o build/base.apk -I $AJ --manifest AndroidManifest.xml -A build/assets build/res.zip --min-sdk-version 26 --target-sdk-version 34 --version-code 12 --version-name 1.0.11
javac -source 11 -target 11 -classpath $AJ -d build/classes $(find src -name '*.java') 2>&1 | grep -v "bootstrap\|warning" || true
$BT/d8 --min-api 26 --lib $AJ --output build $(find build/classes -name '*.class')
cp build/base.apk build/unsigned.apk && python3 -c "import zipfile;z=zipfile.ZipFile('build/unsigned.apk','a');z.write('build/classes.dex','classes.dex');z.close()"
$BT/zipalign -f -p 4 build/unsigned.apk build/aligned.apk
PW=$(cat $KEYS/keystore-password.txt)
[ -f $KEYS/exvius-save-forge-release.jks ] || keytool -genkeypair -keystore $KEYS/exvius-save-forge-release.jks -alias forge -keyalg RSA -keysize 3072 -validity 10000 -storepass "$PW" -keypass "$PW" -dname "CN=Exvius Save Forge, O=Exvius Save Forge" >/dev/null 2>&1
$BT/apksigner sign --ks $KEYS/exvius-save-forge-release.jks --ks-key-alias forge --ks-pass pass:$PW --key-pass pass:$PW --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --out $OUT build/aligned.apk
rm -f $OUT.idsig
$BT/apksigner verify --print-certs $OUT | head -4
$BT/aapt2 dump badging $OUT | head -3
ls -la $OUT; sha256sum $OUT

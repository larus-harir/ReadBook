#!/bin/bash
set -eu
adb install -r "$(find android/build/outputs/apk/debug -name '*.apk' |head -1)"
adb install -r "$(find android/build/outputs/apk/androidTest -name '*.apk' |head -1)"
result=$(adb shell am instrument -w io.readbook.reader.development.test/io.readbook.InkComparison)
echo "$result"
echo "::notice::$(echo "$result" |tr '\n' ' ' |head -c 2000)"
echo "$result" |grep -q 'examples='

#!/bin/bash
# Retries the Android release build until the APK exists (the network to Maven Central drops connections now and then; Gradle keeps what it already downloaded).
S=C:/Users/mores/AppData/Local/Temp/claude/s/800258865456/scratchpad
export JAVA_HOME="C:/Program Files/Android/Android Studio/jbr" ANDROID_HOME="C:/Users/mores/AppData/Local/Android/Sdk" APP_VARIANT=development EXPO_PUBLIC_API_URL="http://192.168.1.11:5122/api" EXPO_PUBLIC_DEFAULT_COMPANY=AOPL NODE_ENV=production
export GRADLE_OPTS="-Djava.net.preferIPv4Stack=true -Dorg.gradle.internal.http.connectionTimeout=180000 -Dorg.gradle.internal.http.socketTimeout=180000 -Dorg.gradle.internal.repository.max.retries=12 -Dorg.gradle.internal.repository.initial.backoff=2000"
cd /x/mobile/android || exit 1
for i in 1 2 3 4 5 6 7 8; do
  echo "attempt $i" >> ../gradle-attempts.log
  $S/gradle-dist/gradle-9.4.1/bin/gradle.bat assembleRelease --no-daemon -PreactNativeArchitectures=arm64-v8a > ../gradle-build.log 2>&1
  ls app/build/outputs/apk/release/*.apk >/dev/null 2>&1 && { echo "done" >> ../gradle-attempts.log; exit 0; }
  grep -m1 -A1 "Could not\|went wrong" ../gradle-build.log >> ../gradle-attempts.log
done
echo "gave up" >> ../gradle-attempts.log

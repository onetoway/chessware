#!/usr/bin/env bash
# Ставит APK на запущенный эмулятор и проверяет его изнутри через отладку WebView.
#   run.sh <новый APK> [<прошлая сборка для проверки обновления поверх>]
set -uo pipefail
APK=${1:?путь к APK}
OLD=${2:-}
PKG=com.khaos.maiachess

# запускает приложение и пробрасывает порт отладки WebView; ждёт, пока сокет появится
start_app() {
  adb shell am start -W -n "$PKG/.MainActivity"
  PID=""
  for _ in $(seq 1 60); do
    PID=$(adb shell pidof "$PKG" | tr -d '\r')
    if [ -n "$PID" ] && adb shell cat /proc/net/unix | grep -q "webview_devtools_remote_$PID"; then break; fi
    sleep 1
  done
  [ -n "$PID" ] || { echo "приложение не запустилось"; adb logcat -d | tail -80; return 1; }
  adb forward tcp:9222 "localabstract:webview_devtools_remote_$PID"
}

adb install -r "$APK" || exit 1
adb logcat -c
start_app || exit 1

node tools/emulator/cdp_test.js
STATUS=$?
echo "=== проверки Android: кнопка Назад, сворачивание, звук, файлы, замеры, падение WebView"
node tools/emulator/android_test.js || STATUS=1
echo "=== надёжность: смерть процесса, часы, повторные падения WebView, память в фоне, Назад при двух видах навигации"
node tools/emulator/reliability_test.js || STATUS=1

echo "=== Build 12: название приложения в APK, внешний вид, наборы фигур и доски, лицензии"
AAPT=$(ls -d "${ANDROID_HOME:-/usr/local/lib/android/sdk}"/build-tools/*/aapt2 2>/dev/null | sort -V | tail -1)
if [ -n "$AAPT" ]; then
  LABEL=$("$AAPT" dump badging "$APK" | grep "^application-label:")
  if "$AAPT" dump badging "$APK" | grep -q "^application-icon-.*ic_launcher"; then echo "ok   значок приложения в APK на месте"; else echo "FAIL в APK нет значка"; STATUS=1; fi
  if [ "$LABEL" = "application-label:'Chessware'" ]; then echo "ok   название приложения в APK: Chessware"; else echo "FAIL название приложения в APK: $LABEL"; STATUS=1; fi
else
  echo "НЕ ПРОВЕРЕНО название в APK: в образе нет aapt2"
fi
start_app || exit 1
node tools/emulator/look_test.js || STATUS=1

adb logcat -d -s AndroidRuntime:E DEBUG:F libc:F | grep -v '^--------- beginning' > /tmp/crash.log
if [ -s /tmp/crash.log ]; then echo "--- падения в logcat"; tail -60 /tmp/crash.log; STATUS=1; fi

echo "=== копирование модели: прерванное копирование и нехватка места"
node tools/emulator/model_test.js || STATUS=1

if [ -n "$OLD" ]; then
  echo "=== подпись APK: прошлая и новая сборки должны быть подписаны одним ключом"
  APKSIGNER=$(ls -d "${ANDROID_HOME:-/usr/local/lib/android/sdk}"/build-tools/*/apksigner 2>/dev/null | sort -V | tail -1)
  if [ -n "$APKSIGNER" ]; then
    OLD_CERT=$("$APKSIGNER" verify --print-certs "$OLD" | grep -i "certificate SHA-256 digest" | head -1)
    NEW_CERT=$("$APKSIGNER" verify --print-certs "$APK" | grep -i "certificate SHA-256 digest" | head -1)
    echo "прошлая: $OLD_CERT"
    echo "новая:   $NEW_CERT"
    if [ -n "$OLD_CERT" ] && [ "$OLD_CERT" = "$NEW_CERT" ]; then echo "ok   ключ подписи совпадает"; else echo "FAIL ключ подписи отличается или не прочитан"; STATUS=1; fi
  else
    echo "НЕ ПРОВЕРЕНО подпись: в образе нет apksigner"
  fi

  echo "=== обновление поверх предыдущей сборки"
  adb uninstall "$PKG" >/dev/null
  adb install -r "$OLD" || STATUS=1
  start_app || exit 1
  node tools/emulator/update_test.js seed || STATUS=1
  adb install -r "$APK" || { echo "FAIL новая сборка не встала поверх прежней"; STATUS=1; }
  start_app || exit 1
  node tools/emulator/update_test.js verify || STATUS=1

  echo "=== сравнение скорости и памяти: Build 11 и Build 12 по очереди на одном эмуляторе"
  node tools/emulator/perf_compare.js "build11=$OLD" "build12=$APK" 3 || STATUS=1
fi

if [ "$STATUS" -ne 0 ]; then
  echo "--- процессы приложения и системы по logcat (запуск, смерть, нехватка памяти)"
  adb logcat -d -b all | grep -E "maiachess|lmkd|am_kill|am_proc_died|am_anr|ANR in|Low on memory" | tail -80
  adb shell cat /proc/meminfo | head -4
  echo "--- logcat"; adb logcat -d | tail -150
fi
exit $STATUS

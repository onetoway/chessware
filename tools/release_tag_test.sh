#!/usr/bin/env bash
# Проверяет release_tag.sh на временном репозитории, чтобы не зависеть от настоящих тегов.
set -u
SCRIPT=$(cd "$(dirname "$0")" && pwd)/release_tag.sh
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
git init -q --bare "$TMP/origin.git"
git init -q "$TMP/work"; cd "$TMP/work"
git -c user.name=t -c user.email=t@t commit -q --allow-empty -m one
git remote add origin "$TMP/origin.git"
git tag build-12 && git push -q origin refs/tags/build-12 2>/dev/null
gradle() { printf '        versionCode = %s\n        versionName = "%s"\n' "$1" "$2" > gradle.kts; }
FAILED=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; FAILED=1; fi; }

gradle 14 2.0.13
ok "новая версия 2.0.13 даёт тег build-13" '[ "$(bash "$SCRIPT" gradle.kts 2>/dev/null)" = build-13 ]'
gradle 13 2.0.12
ok "уже выпущенный тег останавливает релиз" '! bash "$SCRIPT" gradle.kts >/dev/null 2>&1'
gradle 15 3.0
ok "непонятная версия останавливает релиз" '! bash "$SCRIPT" gradle.kts >/dev/null 2>&1'
git remote set-url origin "$TMP/нет-такого.git"
gradle 14 2.0.13
ok "если список тегов не получить, релиз не идёт" '! bash "$SCRIPT" gradle.kts >/dev/null 2>&1'
exit $FAILED

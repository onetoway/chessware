#!/usr/bin/env bash
# Печатает тег релиза по versionName (2.0.N -> build-N). Номер запуска CI не используется.
# Останавливается, если такой тег уже есть: выпущенный релиз не перезаписывается.
set -euo pipefail
GRADLE=${1:-app/build.gradle.kts}
N=$(sed -nE 's/^ *versionName *= *"2\.0\.([0-9]+)".*/\1/p' "$GRADLE")
[ -n "$N" ] || { echo "в $GRADLE нет versionName вида 2.0.N" >&2; exit 1; }
EXISTING=$(git ls-remote --tags origin "refs/tags/build-$N")
[ -z "$EXISTING" ] || { echo "тег build-$N уже есть: поднимите версию" >&2; exit 1; }
echo "build-$N"

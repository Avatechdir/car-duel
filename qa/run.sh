#!/bin/sh
# Запуск сценария физики без браузера: qa/run.sh sim/<файл>.ts [аргументы]
# Собирает сценарий вместе с src/sim через rolldown из проекта и запускает в Node.
set -e
cd "$(dirname "$0")"
f="$1"; shift
out=".build/$(basename "$f" .ts).mjs"
mkdir -p .build
../node_modules/.bin/rolldown "$f" --file "$out" --format esm --platform node --log-level silent >/dev/null
node "$out" "$@"

#!/usr/bin/env bash
# The API and the web app on a throwaway local database, so nothing you click touches real data:
# no cron, no push, no WhatsApp, no AI, and no uploads (the real storage bucket is switched off). Same ports as `pnpm dev` (API 4000, web 3001).
#
#   scripts/dev-local.sh          start Mongo (docker), the API and the web app
#   scripts/dev-local.sh seed     add the test team (API must be running)
#   scripts/dev-local.sh reset    wipe the local database
set -euo pipefail
cd "$(dirname "$0")/.."

DB=mongodb://127.0.0.1:27299/vk
NAME=vk-local-mongo
export MONGO_URI=$DB PORT=4000 NODE_ENV=development API_ORIGIN=http://localhost:4000 \
  ENABLE_CRON=false PUSH_ENABLED=false WHATSAPP_OUTBOUND_ENABLED=false OPENAI_API_KEY= \
  OTP_DEV_MODE=true SALARYBOX_API_KEY= CLOUDINARY_URL= CLOUDINARY_API_KEY= \
  CLOUDINARY_API_SECRET= CLOUDINARY_CLOUD_NAME= \
  S3_BUCKET= S3_REGION= AWS_ACCESS_KEY_ID= AWS_SECRET_ACCESS_KEY= \
  CORS_ORIGINS=http://localhost:3001,http://localhost:8081

mongo_up() {
  if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then docker start "$NAME" >/dev/null
  else docker run -d --name "$NAME" -p 127.0.0.1:27299:27017 -v vk-local-mongo:/data/db mongo:7 >/dev/null; fi
}

# Never run against anything but the local database, whatever apps/api/.env says.
guard() {
  local got
  got=$(cd apps/api && npx tsx -e "import('@/config/env.js').then(m=>console.log(m.env.MONGO_URI))" 2>/dev/null | tail -1)
  [ "$got" = "$DB" ] || { echo "refusing: the API would use $got, not the local database"; exit 1; }
}

case "${1:-up}" in
  reset) docker rm -f "$NAME" >/dev/null 2>&1 || true; docker volume rm vk-local-mongo >/dev/null 2>&1 || true; echo "local database wiped" ;;
  seed)  guard; pnpm --filter @vastu/api seed:e2e-team ;;
  up)
    mongo_up; guard
    trap 'kill 0' EXIT INT TERM
    pnpm --filter @vastu/api dev &
    pnpm --filter @vastu/web exec next dev --webpack -p 3001 &
    wait ;;
  *) echo "usage: $0 [up|seed|reset]"; exit 1 ;;
esac

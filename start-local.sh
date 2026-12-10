#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
command -v docker >/dev/null || { printf 'Instalează Docker / Install Docker first.\n'; exit 1; }
if [ ! -f .env ]; then
  command -v openssl >/dev/null || { printf 'OpenSSL este necesar / OpenSSL is required.\n'; exit 1; }
  umask 077
  db_secret=$(openssl rand -hex 32)
  admin_secret="Aa1!$(openssl rand -base64 30)"
  printf 'DATABASE_PASSWORD=%s\nADMIN_USERNAME=administrator\nADMIN_EMAIL=admin@localhost.invalid\nADMIN_PASSWORD=%s\n' "$db_secret" "$admin_secret" > .env
fi
# Rebuild from the current checkout, reusing cached layers and data volumes.
revision=unknown
if command -v git >/dev/null && git_head=$(git rev-parse --verify HEAD 2>/dev/null); then
  revision="$git_head"
  changes=$(git status --porcelain --untracked-files=normal)
  if [ -n "$changes" ]; then
    revision="$revision-dirty"
    printf 'Warning: local changes are present; build differs from the GitHub commit.\n' >&2
  fi
fi
printf 'Construire versiune locala / Building revision: %s\n' "$revision"
docker compose --parallel 1 --profile setup build --build-arg "BUILD_REVISION=$revision" web init
docker compose --parallel 1 build ocr
docker compose up -d db scanner
docker compose --profile setup run --rm init
docker compose up -d --no-build web
docker compose ps
if command -v curl >/dev/null; then
  running=''
  for attempt in $(seq 1 30); do
    running=$(curl --fail --silent --max-time 3 http://127.0.0.1:5080/health/version || true)
    [ "$running" = "$revision" ] && break
    sleep 2
  done
  if [ "$running" != "$revision" ]; then
    printf 'Running version not confirmed. Expected %s; received %s. Check docker compose logs --tail 80 web.\n' "$revision" "$running" >&2
    exit 1
  fi
  printf 'Versiune confirmata prin HTTP / Running revision: %s\n' "$running"
else
  running=$(docker compose exec -T web printenv EXPENSE_BUILD_REVISION)
  [ "$running" = "$revision" ] || { printf 'Running container version not confirmed.\n' >&2; exit 1; }
  printf 'Container revision: %s. Confirm HTTP version in the browser at /health/version.\n' "$running"
fi
printf '\nDeschide / Open http://localhost:5080\nDatele contului sunt în / Credentials are in .env\nSchimbă parola la prima autentificare / Change password on first login.\n'

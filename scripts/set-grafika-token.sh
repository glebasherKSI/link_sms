#!/bin/sh
# Sets GRAFIKA_TOKEN in .env (the key Графика uses to call this service), pulls the code and restarts the app.
# Run on the server from the project folder:
#   sh scripts/set-grafika-token.sh            generate a new token
#   sh scripts/set-grafika-token.sh <token>    use a token you already have (24+ chars: a-z A-Z 0-9 _ -)
# Prints the token at the end: put the same value into LINKS_API_TOKEN in Графика.
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || { echo ".env не найден в $(pwd)" >&2; exit 1; }

token=${1:-$(openssl rand -hex 32)}
# a safe alphabet keeps the sed below and the .env syntax simple
printf '%s' "$token" | grep -Eq '^[A-Za-z0-9_-]{24,}$' \
  || { echo "Токен: не короче 24 символов, только латиница, цифры, _ и -" >&2; exit 1; }

cp -p .env ".env.bak.$(date +%Y%m%d-%H%M%S)"
if grep -q '^GRAFIKA_TOKEN=' .env; then
  sed -i "s/^GRAFIKA_TOKEN=.*/GRAFIKA_TOKEN=$token/" .env
else
  printf '\nGRAFIKA_TOKEN=%s\n' "$token" >> .env
fi

git pull -q
docker compose up -d --build app

# the token must open the service methods and nothing without it
sleep 5
check() { docker compose exec -T app wget -qS -O /dev/null "$@" http://localhost:3000/api/projects 2>&1 | awk '/HTTP\//{print $2; exit}'; }
with=$(check --header="Authorization: Bearer $token" || true)
without=$(check || true)
echo "Проверка: с токеном ${with:-нет ответа} (нужно 200), без токена ${without:-нет ответа} (нужно 401)"
[ "$with" = 200 ] && [ "$without" = 401 ] || { echo "Что-то не так: смотрите docker compose logs app" >&2; exit 1; }

echo
echo "GRAFIKA_TOKEN=$token"
echo "Тот же токен вставьте в «Графику» как LINKS_API_TOKEN. Старый .env сохранён рядом как .env.bak.*"

#!/usr/bin/env bash
# 오라클 인스턴스에서 처음 한 번 돌린다: .env 만들기 → 백엔드 띄우기 → 클럽 만들기 → 생성 통로 닫기.
# 다시 돌려도 이미 끝난 일은 건너뛴다. 이후 배포는 태그를 푸시하면 워크플로가 한다.
set -euo pipefail

cd "$(dirname "$0")/.."
export COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
CONTAINER=ledger-prod-backend
CERTS=../reservation/certs

if [ ! -e "$CERTS/origin.pem" ] || [ ! -e "$CERTS/origin.key" ]; then
  echo "인증서가 없어요: $CERTS/origin.pem, origin.key"
  echo "reservation을 먼저 배포했는지 확인해 주세요. 같은 주소(court-api.splits.kr)의 인증서를 같이 써요."
  exit 1
fi

wait_healthy() {
  echo "==> 백엔드 기동 대기"
  for _ in $(seq 1 40); do
    # 컨테이너 안에서는 인증서 이름이 localhost와 달라 검증을 끈다.
    if docker exec "$CONTAINER" curl -fsSk https://localhost:8443/api/v1/health >/dev/null 2>&1; then
      echo "==> 정상 응답"
      return 0
    fi
    sleep 3
  done
  docker logs --tail 60 "$CONTAINER"
  return 1
}

# JSON 문자열에 넣을 수 있게 역슬래시와 큰따옴표를 막는다.
escape() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

if [ ! -f .env ]; then
  (
    umask 077
    cat > .env <<ENV
MYSQL_ROOT_PASSWORD=$(openssl rand -hex 24)
MYSQL_DATABASE=ledger
MYSQL_USER=ledger
MYSQL_PASSWORD=$(openssl rand -hex 24)
ADMIN_TOKEN_SECRET=$(openssl rand -hex 32)
BOOTSTRAP_SECRET=$(openssl rand -hex 24)
ENV
  )
  echo "==> .env를 만들었어요 (비밀값은 난수로 채웠어요)"
fi

docker compose up -d --build
wait_healthy

secret=$(grep '^BOOTSTRAP_SECRET=' .env | cut -d= -f2-)
if [ -z "$secret" ]; then
  echo "클럽 생성 통로가 이미 닫혀 있어요. 클럽을 만든 적이 있다는 뜻이에요."
  exit 0
fi

read -r -p "클럽 이름: " club_name
read -r -s -p "임원 PIN (4자 이상, 화면에 보이지 않아요): " admin_pin
echo

body=$(printf '{"name":"%s","adminPin":"%s"}' "$(escape "$club_name")" "$(escape "$admin_pin")")
response=$(docker exec -i "$CONTAINER" curl -sSk -X POST https://localhost:8443/api/v1/bootstrap/clubs \
  -H 'Content-Type: application/json' -H "X-Bootstrap-Secret: $secret" --data-binary @- <<<"$body")
token=$(printf '%s' "$response" | sed -n 's/.*"accessToken":"\([0-9a-f]*\)".*/\1/p')
if [ -z "$token" ]; then
  echo "클럽을 만들지 못했어요: $response"
  echo "고친 뒤 이 스크립트를 다시 돌려 주세요."
  exit 1
fi

# 클럽을 만들었으니 생성 통로를 닫는다.
sed -i 's/^BOOTSTRAP_SECRET=.*/BOOTSTRAP_SECRET=/' .env
docker compose up -d backend
wait_healthy

echo
echo "끝났어요. 아래 링크가 참석자용 링크예요. 다시 보여주지 않으니 지금 적어 두세요."
echo "  https://rink.splits.kr/g/$token"
echo "임원 화면은 같은 링크로 들어간 뒤 '임원'을 눌러 PIN을 넣어요."

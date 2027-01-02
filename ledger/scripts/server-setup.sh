#!/usr/bin/env bash
# 오라클 인스턴스에서 처음 한 번 돌린다: 인증서 준비 → .env 만들기 → 백엔드 띄우기 → 클럽 만들기 → 생성 통로 닫기.
# 다시 돌려도 이미 끝난 일은 건너뛴다. 클럽이 이미 있으면 하나 더 만들지 물어본다.
# 이후 배포는 워크플로가 한다.
set -euo pipefail

cd "$(dirname "$0")/.."
export COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
CONTAINER=ledger-prod-backend
API_HOST=rink-api.splits.kr
SHARED_CERTS=../reservation/certs

SUDO=""
if [ "$(id -u)" != 0 ]; then SUDO=sudo; fi

# 인증서는 ledger/certs 에 따로 둔다. reservation 인증서가 이 주소까지 덮으면(*.splits.kr) 복사해서 쓴다.
if ! $SUDO test -e certs/origin.pem || ! $SUDO test -e certs/origin.key; then
  if $SUDO test -e "$SHARED_CERTS/origin.pem" && $SUDO test -e "$SHARED_CERTS/origin.key" \
    && $SUDO cat "$SHARED_CERTS/origin.pem" | openssl x509 -noout -checkhost "$API_HOST" | grep -q 'does match'; then
    $SUDO mkdir -p certs
    $SUDO cp "$SHARED_CERTS/origin.pem" "$SHARED_CERTS/origin.key" certs/
    echo "==> reservation 인증서가 $API_HOST 도 덮어서 복사했어요"
  else
    echo "$API_HOST 에 쓸 인증서가 없어요."
    echo "Cloudflare의 SSL/TLS > Origin Server 에서 인증서를 만들어(호스트 이름은 기본값 *.splits.kr, splits.kr 그대로)"
    echo "인증서를 $(pwd)/certs/origin.pem, 개인 키를 $(pwd)/certs/origin.key 로 저장한 뒤 다시 돌려 주세요."
    exit 1
  fi
fi
# 컨테이너 사용자(UID 1001)만 읽게 한다.
$SUDO chown -R 1001:1001 certs
$SUDO chmod 600 certs/origin.key

if ! getent hosts "$API_HOST" >/dev/null; then
  echo "주의: $API_HOST 주소가 아직 없어요. Cloudflare DNS에 A 레코드(프록시됨)를 추가해야 화면에서 API가 돼요. 서버 쪽은 계속 진행해요."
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
  echo "클럽 생성 통로가 닫혀 있어요. 클럽을 만든 적이 있다는 뜻이에요."
  read -r -p "클럽을 하나 더 만들까요? (써 보는 용도의 클럽 등) [y/N]: " more
  if [[ ! "$more" =~ ^[yY]$ ]]; then exit 0; fi
  # 통로를 잠깐 열었다가, 클럽을 만든 뒤 아래에서 다시 닫는다.
  secret=$(openssl rand -hex 24)
  grep -q '^BOOTSTRAP_SECRET=' .env || echo 'BOOTSTRAP_SECRET=' >> .env
  sed -i "s/^BOOTSTRAP_SECRET=.*/BOOTSTRAP_SECRET=$secret/" .env
  docker compose up -d backend
  wait_healthy
fi

read -r -p "클럽 이름 (한글도 돼요, 나중에 설정에서 바꿀 수 있어요): " club_name
# 임원 화면은 휴대폰에서 숫자 자판으로 PIN을 받는다. 글자가 섞이면 들어갈 수 없으므로 여기서 막는다.
while true; do
  read -r -s -p "임원 PIN (숫자 4~8자리, 화면에 보이지 않아요. 나중에 설정에서 바꿀 수 있어요): " admin_pin
  echo
  if [[ "$admin_pin" =~ ^[0-9]{4,8}$ ]]; then break; fi
  echo "숫자 4~8자리로 적어 주세요."
done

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

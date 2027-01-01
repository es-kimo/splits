-- 2단계: 요금, 정회원 기간, 통장 거래, 장부.
-- MySQL 8과 H2(MySQL 모드) 양쪽에서 그대로 도는 문법만 쓴다.

-- 총무 PIN. 없으면 임원 PIN이 돈 권한까지 가진다.
ALTER TABLE club ADD COLUMN treasurer_pin_hash VARCHAR(100) NULL;
ALTER TABLE club ADD COLUMN annual_fee INT NOT NULL DEFAULT 30000;
-- 정회원 기간이 지난 뒤: KEEP(정회원가 유지) 또는 GUEST(비회원가)
ALTER TABLE club ADD COLUMN lapse_policy VARCHAR(10) NOT NULL DEFAULT 'KEEP';

-- 요금. 적용 시작일이 회차 날짜보다 늦지 않은 것 중 가장 늦은 줄을 쓴다.
-- 줄이 하나도 없으면 코드의 기본값(정회원 10,000 / 비회원 15,000)을 쓴다.
CREATE TABLE price_rule (
    id             BIGINT      NOT NULL AUTO_INCREMENT,
    club_id        BIGINT      NOT NULL,
    effective_from DATE        NOT NULL,
    member_price   INT         NOT NULL,
    guest_price    INT         NOT NULL,
    created_at     DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_price_rule UNIQUE (club_id, effective_from)
);

-- 대신 내는 사람. 이 사람의 요금과 입금은 그 사람 계정으로 모인다.
ALTER TABLE person ADD COLUMN payer_id BIGINT NULL;

-- 이번 출석만 따로 정한 금액. 동반 인원까지 포함한 전부다.
ALTER TABLE attendance ADD COLUMN override_amount INT NULL;
ALTER TABLE attendance ADD COLUMN override_reason VARCHAR(100) NULL;

-- 정회원 기간. 만들 때의 연회비를 같이 적어 두어, 나중에 연회비가 바뀌어도 지난 기록은 그대로다.
CREATE TABLE membership (
    id         BIGINT      NOT NULL AUTO_INCREMENT,
    club_id    BIGINT      NOT NULL,
    person_id  BIGINT      NOT NULL,
    starts_on  DATE        NOT NULL,
    ends_on    DATE        NOT NULL,
    fee        INT         NOT NULL,
    -- 임원이 정회원을 끝냈다. 끝낸 기간에는 "기간이 지나도 정회원가 유지"가 걸리지 않는다.
    closed     BOOLEAN     NOT NULL,
    created_at DATETIME(6) NOT NULL,
    PRIMARY KEY (id)
);
CREATE INDEX ix_membership_person ON membership (person_id);
CREATE INDEX ix_membership_club ON membership (club_id);

-- 임원이 사람에게 걸어 둔 예외 금액(자녀 무료, 학생 요금 같은 것).
CREATE TABLE fee_exception (
    id         BIGINT       NOT NULL AUTO_INCREMENT,
    club_id    BIGINT       NOT NULL,
    person_id  BIGINT       NOT NULL,
    amount     INT          NOT NULL,
    reason     VARCHAR(100) NOT NULL,
    starts_on  DATE         NOT NULL,
    ends_on    DATE         NULL,
    created_at DATETIME(6)  NOT NULL,
    PRIMARY KEY (id)
);
CREATE INDEX ix_fee_exception_club ON fee_exception (club_id);

-- 장부를 손으로 맞추는 줄. 양수는 낸 것으로, 음수는 더 받을 것으로 친다.
CREATE TABLE adjustment (
    id          BIGINT       NOT NULL AUTO_INCREMENT,
    club_id     BIGINT       NOT NULL,
    person_id   BIGINT       NOT NULL,
    amount      INT          NOT NULL,
    reason      VARCHAR(100) NOT NULL,
    occurred_on DATE         NOT NULL,
    created_at  DATETIME(6)  NOT NULL,
    PRIMARY KEY (id)
);
CREATE INDEX ix_adjustment_club ON adjustment (club_id);

-- 통장 거래. 파일에서 온 것(FILE)과 임원이 손으로 찍은 입금 확인(MANUAL)이 있다.
CREATE TABLE bank_tx (
    id            BIGINT       NOT NULL AUTO_INCREMENT,
    club_id       BIGINT       NOT NULL,
    occurred_at   DATETIME(6)  NOT NULL,
    -- 적요. 입금이면 보낸 사람이 적은 이름이다.
    summary       VARCHAR(100) NOT NULL,
    summary_key   VARCHAR(100) NOT NULL,
    -- 입금은 양수, 출금은 음수.
    amount        INT          NOT NULL,
    balance_after BIGINT       NULL,
    bank          VARCHAR(40)  NULL,
    memo          VARCHAR(200) NULL,
    source        VARCHAR(10)  NOT NULL,
    -- PENDING(사람이 봐야 함) 또는 DONE
    status        VARCHAR(10)  NOT NULL,
    category      VARCHAR(20)  NULL,
    person_id     BIGINT       NULL,
    -- 서비스가 스스로 맞췄으면 참.
    auto          BOOLEAN      NOT NULL,
    -- 같은 거래를 두 번 올려도 한 번만 들어가게 하는 값.
    dedupe_key    VARCHAR(64)  NOT NULL,
    created_at    DATETIME(6)  NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_bank_tx UNIQUE (club_id, dedupe_key)
);
CREATE INDEX ix_bank_tx_club_time ON bank_tx (club_id, occurred_at);
CREATE INDEX ix_bank_tx_person ON bank_tx (person_id);

-- 임원이 "다음에도 이렇게"라고 한 적요. 사람 이름과 다르게 찍히는 입금자명을 기억한다.
CREATE TABLE bank_rule (
    id          BIGINT       NOT NULL AUTO_INCREMENT,
    club_id     BIGINT       NOT NULL,
    summary_key VARCHAR(100) NOT NULL,
    person_id   BIGINT       NULL,
    category    VARCHAR(20)  NULL,
    created_at  DATETIME(6)  NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_bank_rule UNIQUE (club_id, summary_key)
);

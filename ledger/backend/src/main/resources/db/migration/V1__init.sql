-- MySQL 8과 H2(MySQL 모드) 양쪽에서 그대로 도는 문법만 쓴다.

CREATE TABLE club (
    id             BIGINT        NOT NULL AUTO_INCREMENT,
    name           VARCHAR(60)   NOT NULL,
    access_token   VARCHAR(64)   NOT NULL,
    admin_pin_hash VARCHAR(100)  NOT NULL,
    -- 체크인한 사람에게 보여주는 입금 안내. 1단계에서는 임원이 적은 글을 그대로 보여준다.
    notice         VARCHAR(2000) NULL,
    -- 복사 버튼이 넣어주는 계좌 한 줄.
    account        VARCHAR(100)  NULL,
    created_at     DATETIME(6)   NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_club_access_token UNIQUE (access_token)
);

-- 사람. 이름은 유일하지 않다(동명이인은 메모로 구분한다).
CREATE TABLE person (
    id             BIGINT      NOT NULL AUTO_INCREMENT,
    club_id        BIGINT      NOT NULL,
    name           VARCHAR(40) NOT NULL,
    -- 공백을 빼고 소문자로 바꾼 이름. 검색과 중복 확인에 쓴다.
    name_key       VARCHAR(40) NOT NULL,
    note           VARCHAR(60) NULL,
    active         BOOLEAN     NOT NULL,
    -- 다른 사람에게 합쳐졌으면 그 사람. 기기에 남은 예전 번호가 새 번호로 이어진다.
    merged_into_id BIGINT      NULL,
    -- SELF(본인이 등록) 또는 OFFICER(임원이 등록)
    created_by     VARCHAR(10) NOT NULL,
    created_at     DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_person_club FOREIGN KEY (club_id) REFERENCES club (id),
    CONSTRAINT fk_person_merged_into FOREIGN KEY (merged_into_id) REFERENCES person (id)
);

CREATE INDEX ix_person_club_name ON person (club_id, name_key);

-- 대관 한 번이 한 회차다.
CREATE TABLE rink_session (
    id            BIGINT      NOT NULL AUTO_INCREMENT,
    club_id       BIGINT      NOT NULL,
    play_date     DATE        NOT NULL,
    start_time    TIME        NOT NULL,
    place         VARCHAR(60) NULL,
    -- 임원이 직접 열었으면 그 시각. 시간과 상관없이 체크인을 받는다.
    opened_at     DATETIME(6) NULL,
    -- 임원이 인원을 확인하고 마감한 시각.
    closed_at     DATETIME(6) NULL,
    -- 현황이 바뀔 때마다 1씩 오른다. 폴링하는 화면이 바뀐 게 없으면 204를 받는다.
    board_version BIGINT      NOT NULL,
    created_at    DATETIME(6) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_rink_session_time UNIQUE (club_id, play_date, start_time),
    CONSTRAINT fk_rink_session_club FOREIGN KEY (club_id) REFERENCES club (id)
);

CREATE TABLE attendance (
    id           BIGINT      NOT NULL AUTO_INCREMENT,
    session_id   BIGINT      NOT NULL,
    person_id    BIGINT      NOT NULL,
    -- 이름 없이 같이 온 사람 수(아이, 지인).
    companions   INT         NOT NULL,
    -- SELF(본인 체크인) 또는 OFFICER(임원 입력)
    source       VARCHAR(10) NOT NULL,
    -- 살아 있는 출석은 1, 취소되면 NULL. UNIQUE에서 NULL은 서로 겹치지 않으므로
    -- "한 회차에 한 사람은 한 번"을 부분 인덱스 없이 표현한다.
    active_key   INT         NULL,
    created_at   DATETIME(6) NOT NULL,
    cancelled_at DATETIME(6) NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_attendance_person UNIQUE (session_id, person_id, active_key),
    CONSTRAINT fk_attendance_session FOREIGN KEY (session_id) REFERENCES rink_session (id),
    CONSTRAINT fk_attendance_person FOREIGN KEY (person_id) REFERENCES person (id)
);

CREATE INDEX ix_attendance_person ON attendance (person_id);

-- 이름 고르기는 본인 확인이 아니므로, 누가 무엇을 바꿨는지 남긴다.
CREATE TABLE event_log (
    id              BIGINT       NOT NULL AUTO_INCREMENT,
    club_id         BIGINT       NOT NULL,
    session_id      BIGINT       NULL,
    actor_person_id BIGINT       NULL,
    actor_name      VARCHAR(40)  NOT NULL,
    type            VARCHAR(40)  NOT NULL,
    detail          VARCHAR(500) NOT NULL,
    created_at      DATETIME(6)  NOT NULL,
    PRIMARY KEY (id)
);

CREATE INDEX ix_event_log_session ON event_log (session_id, id);

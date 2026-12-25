-- 크루 월 정산 마감: 승인 시점의 금액과 내역을 고정한다. 이후 바뀐 금액(반품, 늦은 공급가)은 다음 달 정산에서 정정
CREATE TABLE model_beauty.crew_closings (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    crew_id     UUID NOT NULL REFERENCES model_beauty.live_crews(id) ON DELETE RESTRICT,
    year_month  TEXT NOT NULL CHECK (year_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    crew_sales  INTEGER NOT NULL,
    fee         INTEGER NOT NULL,          -- 방송 정산금 (세전, 지난 정산 정정 포함)
    tax         INTEGER NOT NULL,          -- 원천세 3.3%
    adjust      INTEGER NOT NULL,          -- 환불·차감 합계
    carry       INTEGER NOT NULL CHECK (carry <= 0),
    net         INTEGER NOT NULL,          -- 지급액, 마이너스면 다음 달로 이월
    lines       JSONB NOT NULL,            -- 방송별 금액
    entries     JSONB NOT NULL,            -- 반영한 환불·차감 기록
    pay_date    DATE NOT NULL,             -- 지급 예정일
    closed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    paid_at     TIMESTAMPTZ,
    UNIQUE (crew_id, year_month),
    CHECK (net = carry + fee - tax + adjust)
);

ALTER TABLE model_beauty.crew_closings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON model_beauty.crew_closings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON model_beauty.crew_closings TO service_role;

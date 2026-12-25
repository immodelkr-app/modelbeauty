-- 환불·차감 기록: 크루 정산금에서 빼거나 더할 금액, 업체 디파짓. 지우지 않고 취소 시각만 남긴다
CREATE TABLE model_beauty.crew_adjustments (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    crew_id     UUID REFERENCES model_beauty.live_crews(id) ON DELETE RESTRICT,
    vendor_id   UUID REFERENCES model_beauty.vendors(id) ON DELETE RESTRICT,
    entry_date  DATE NOT NULL,                       -- 이 날짜가 속한 달의 정산에 반영
    amount      INTEGER NOT NULL CHECK (amount <> 0), -- 크루: 음수 = 차감 / 업체: 양수 = 디파짓 적립, 음수 = 사용
    reason      TEXT NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 300),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    canceled_at TIMESTAMPTZ,
    CHECK (num_nonnulls(crew_id, vendor_id) >= 1)     -- vendor_id가 있으면 업체 디파짓, 이때 crew_id는 어느 크루 방송 몫인지 표시만 (크루 정산에는 미반영)
);
CREATE INDEX idx_crew_adjustments_crew ON model_beauty.crew_adjustments(crew_id, entry_date);

ALTER TABLE model_beauty.crew_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON model_beauty.crew_adjustments FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON model_beauty.crew_adjustments TO service_role;

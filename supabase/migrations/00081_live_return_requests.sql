-- 크루가 올리는 라이브 주문 반품·환불 신청. 금액·매출은 바꾸지 않고, 처리완료 여부는 주문의 canceled_at으로 판단한다
CREATE TABLE model_beauty.live_return_requests (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id      UUID NOT NULL REFERENCES model_beauty.live_form_orders(id) ON DELETE CASCADE,
    crew_id       UUID NOT NULL REFERENCES model_beauty.live_crews(id) ON DELETE RESTRICT, -- 신청한 크루
    reason        TEXT NOT NULL CHECK (reason IN ('defect', 'wrong_item', 'not_as_described', 'change_of_mind', 'etc')),
    detail        TEXT NOT NULL CHECK (char_length(detail) BETWEEN 1 AND 500),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    withdrawn_at  TIMESTAMPTZ,          -- 크루가 신청을 취소한 시각
    rejected_at   TIMESTAMPTZ,
    reject_reason TEXT CHECK (char_length(reject_reason) <= 300)
);
-- 한 주문에 진행 중인 신청은 하나만
CREATE UNIQUE INDEX idx_live_return_requests_open ON model_beauty.live_return_requests(order_id) WHERE withdrawn_at IS NULL AND rejected_at IS NULL;

ALTER TABLE model_beauty.live_return_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON model_beauty.live_return_requests FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON model_beauty.live_return_requests TO service_role;

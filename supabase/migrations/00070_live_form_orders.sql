-- 앱 라이브 주문서 (구글폼 대체 시험용). 고객이 로그인 없이 /live-order/[크루] 에서 작성, 금액은 방송 후 관리자가 입력.
-- 매출은 구글폼 주문(external_live_orders)과 합쳐서 집계한다. external_live_orders는 시트 동기화 때 통째로 교체되므로 표를 따로 둔다.
CREATE TABLE model_beauty.live_form_orders (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    activity_id     UUID NOT NULL REFERENCES model_beauty.crew_external_activities(id) ON DELETE RESTRICT, -- 주문 있는 방송은 삭제 불가
    product_name    TEXT NOT NULL CHECK (char_length(product_name) BETWEEN 1 AND 200),
    option_text     TEXT CHECK (char_length(option_text) <= 200),
    quantity        INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 999),
    customer_name   TEXT NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 50),
    depositor_name  TEXT CHECK (char_length(depositor_name) <= 50),
    phone           TEXT NOT NULL CHECK (phone ~ '^01[0-9]{8,9}$'),
    address         TEXT NOT NULL CHECK (char_length(address) BETWEEN 1 AND 300),
    wants_card      BOOLEAN NOT NULL DEFAULT false,
    consented_at    TIMESTAMPTZ,          -- NULL = 관리자가 대신 입력한 문자 주문
    amount          INTEGER CHECK (amount > 0), -- 실제 받을 금액 (택배비 포함), 관리자 입력
    paid_at         TIMESTAMPTZ,          -- 관리자가 직접 완료 처리한 시각
    paid_method     TEXT CHECK (paid_method IN ('cash', 'card')),
    payment_id      UUID REFERENCES model_beauty.personal_payments(id) ON DELETE SET NULL, -- 카드 링크, 이 결제가 paid면 입금완료
    shipped_at      TIMESTAMPTZ,
    canceled_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_live_form_orders_activity ON model_beauty.live_form_orders(activity_id);
CREATE INDEX idx_live_form_orders_created ON model_beauty.live_form_orders(created_at DESC);
CREATE INDEX idx_live_form_orders_phone ON model_beauty.live_form_orders(phone, created_at);

ALTER TABLE model_beauty.live_form_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON model_beauty.live_form_orders FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON model_beauty.live_form_orders TO service_role;

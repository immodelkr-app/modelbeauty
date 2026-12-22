-- 라이브 주문서 송장: 관리자 또는 방송 크루가 입력하면 고객에게 문자 발송
ALTER TABLE model_beauty.live_form_orders
    ADD COLUMN carrier_code TEXT,
    ADD COLUMN tracking_no TEXT CHECK (char_length(tracking_no) <= 30);

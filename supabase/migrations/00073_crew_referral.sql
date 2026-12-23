-- 크루 추천 링크: 주문 상품마다 추천 크루와 당시 수수료율을 고정 저장, 월 정산에서 추천분을 따로 표시
ALTER TABLE model_beauty.order_items
    ADD COLUMN ref_crew_id UUID REFERENCES model_beauty.live_crews(id) ON DELETE SET NULL,
    ADD COLUMN ref_commission_rate NUMERIC CHECK (ref_commission_rate > 0 AND ref_commission_rate <= 100);
CREATE INDEX idx_order_items_ref_crew ON model_beauty.order_items(ref_crew_id) WHERE ref_crew_id IS NOT NULL;

-- total_settlement에 포함된 금액 중 추천 링크분
ALTER TABLE model_beauty.crew_settlement_history
    ADD COLUMN referral_settlement INTEGER NOT NULL DEFAULT 0;

-- crew_supply = 크루가 적은 상품별 1개 공급가 { prices: [{ name, price }], at }. 정산에는 쓰지 않고, 관리자가 확인해 vendor_payout에 넣어야 반영된다
ALTER TABLE model_beauty.crew_external_activities
    ADD COLUMN crew_supply JSONB;

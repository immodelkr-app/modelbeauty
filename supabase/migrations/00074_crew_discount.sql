-- 크루 직접 구매 할인(우리 부담). 업체 정산에서는 이 금액만큼 되돌려 더한다
ALTER TABLE model_beauty.orders
    ADD COLUMN crew_discount INTEGER NOT NULL DEFAULT 0 CHECK (crew_discount >= 0);

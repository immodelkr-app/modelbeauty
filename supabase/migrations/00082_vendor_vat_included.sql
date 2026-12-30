-- 공급가에 부가세가 포함된 세금계산서 업체: 공급가의 1/11을 공제받는 부가세로 보고, 크루 비율은 계산서 미발급 업체와 같은 방식(이체·카드 구분)을 쓴다
-- solo_card_rate = 단독 방송 카드 주문의 크루 비율(%, 판매가 기준). NULL이면 공통 설정(system_settings.crew_rates)
ALTER TABLE model_beauty.vendors
    ADD COLUMN supply_vat_included BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN solo_card_rate NUMERIC(5,2) CHECK (solo_card_rate BETWEEN 0 AND 100);

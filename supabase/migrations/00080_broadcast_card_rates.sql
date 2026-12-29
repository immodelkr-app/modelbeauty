-- 카드결제 주문에 따로 적용하는 비율(%). 방송을 저장할 때의 설정값을 남겨, 설정을 바꿔도 지난 방송은 다시 계산되지 않는다
-- NULL = 결제수단을 나누지 않는 기존 방식
ALTER TABLE model_beauty.crew_external_activities
    ADD COLUMN card_crew_rate NUMERIC(7,4) CHECK (card_crew_rate BETWEEN 0 AND 100), -- 출연 크루 전체 몫, 판매가 기준
    ADD COLUMN card_fee_rate  NUMERIC(5,2) CHECK (card_fee_rate BETWEEN 0 AND 100);

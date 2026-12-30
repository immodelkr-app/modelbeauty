-- solo_cash_rate = 단독 방송 계좌이체 주문의 크루 비율(%, 판매가 기준). NULL이면 공통 설정(부가세 별도 계산서 업체는 총 수수료의 65%)
ALTER TABLE model_beauty.vendors
    ADD COLUMN solo_cash_rate NUMERIC(5,2) CHECK (solo_cash_rate BETWEEN 0 AND 100);

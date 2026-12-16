-- 방송별 수수료율(%, 총 판매가 기준). 브랜드 거래조건마다 달라 방송 단위로 저장. NULL = 미입력
-- crew_rate = 출연 크루 전체 몫(인원수로 균등 분배), house_rate = 아임모델 몫
ALTER TABLE model_beauty.crew_external_activities
    ADD COLUMN crew_rate  NUMERIC(5,2) CHECK (crew_rate BETWEEN 0 AND 100),
    ADD COLUMN house_rate NUMERIC(5,2) CHECK (house_rate BETWEEN 0 AND 100),
    ADD CONSTRAINT crew_ext_act_rates_max CHECK (COALESCE(crew_rate, 0) + COALESCE(house_rate, 0) <= 100);

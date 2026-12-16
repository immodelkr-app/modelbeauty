-- 총 수수료율 x 크루 비율(예: 27.5% x 65% = 17.875%)이 반올림되지 않도록 소수 자릿수 확대
ALTER TABLE model_beauty.crew_external_activities
    ALTER COLUMN crew_rate  TYPE NUMERIC(7,4),
    ALTER COLUMN house_rate TYPE NUMERIC(7,4);

-- 세금계산서 발급 업체의 방송은 크루 수수료에서 3.3%를 원천징수한다. 방송에 따로 저장해 업체 설정을 바꿔도 지난 정산은 그대로
ALTER TABLE model_beauty.vendors
    ADD COLUMN issues_tax_invoice BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE model_beauty.crew_external_activities
    ADD COLUMN withhold_tax BOOLEAN NOT NULL DEFAULT false;

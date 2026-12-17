-- 크루 방송 신청 시각 (선착순 판단용). 시간을 바꿔 다시 신청하면 그 시각으로 갱신, 관리자 등록 방송은 NULL
ALTER TABLE model_beauty.crew_external_activities ADD COLUMN requested_at TIMESTAMPTZ;
UPDATE model_beauty.crew_external_activities SET requested_at = created_at WHERE status = 'requested';

-- 크루 삭제: 방송·정산 기록이 있는 크루는 행을 지우면 기록까지 CASCADE로 사라지므로 삭제 시각만 남기고 숨긴다
ALTER TABLE model_beauty.live_crews ADD COLUMN deleted_at TIMESTAMPTZ;

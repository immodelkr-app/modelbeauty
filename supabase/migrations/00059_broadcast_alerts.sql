-- 방송 시작 전·시작·종료 앱 알림의 중복 발송 방지 기록 (알림 1건 = key 1행)
-- 호출: pg_cron 'broadcast-alerts' 10분마다 → /api/cron/broadcast-alerts, 앱 라이브는 시작·종료 즉시
CREATE TABLE model_beauty.broadcast_alerts (
    key     TEXT PRIMARY KEY,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE model_beauty.broadcast_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON model_beauty.broadcast_alerts FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON model_beauty.broadcast_alerts TO service_role;

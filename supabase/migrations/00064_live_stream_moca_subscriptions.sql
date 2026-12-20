-- 모카앱 NEXT LIVE 카드에서 신청한 방송 시작 알림. 모카 서버가 서명한 요청만 API가 저장한다 (서비스 롤 전용)
CREATE TABLE model_beauty.live_stream_moca_subscriptions (
    stream_id    UUID NOT NULL REFERENCES model_beauty.live_streams(id) ON DELETE CASCADE,
    moca_user_id UUID NOT NULL,
    nickname     TEXT NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (stream_id, moca_user_id)
);
ALTER TABLE model_beauty.live_stream_moca_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON model_beauty.live_stream_moca_subscriptions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON model_beauty.live_stream_moca_subscriptions TO service_role;

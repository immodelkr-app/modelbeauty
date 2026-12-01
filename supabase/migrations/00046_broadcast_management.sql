-- ============================================================
-- Migration: 00046_broadcast_management
-- 외부 활동 → "방송 1건" 단위 관리: 브랜드(1개), 장소, 종료 시각, 채널별 매출·조회수.
-- 적용 시점 crew_external_activities가 비어 있어 데이터 이전 없음.
-- ============================================================

SET search_path TO model_beauty, public;

ALTER TABLE crew_external_activities
    ADD COLUMN vendor_id       UUID REFERENCES vendors(id) ON DELETE SET NULL,
    ADD COLUMN location_type   TEXT NOT NULL DEFAULT 'studio' CHECK (location_type IN ('studio', 'onsite')),
    ADD COLUMN location_detail TEXT CHECK (char_length(location_detail) <= 200),
    ADD COLUMN ended_at        TIMESTAMPTZ,
    ADD CONSTRAINT crew_ext_act_ended_after_start CHECK (ended_at IS NULL OR ended_at > scheduled_at);

-- 송출 채널은 아래 테이블의 행으로 관리 (동시 송출 = 행 여러 개)
ALTER TABLE crew_external_activities DROP COLUMN platform;

-- 채널별 결과. sales/views NULL = 아직 미입력.
-- platform = 'modelbeauty' 이고 live_stream_id가 있으면 매출·시청자는 앱 주문에서 자동 계산.
CREATE TABLE crew_external_activity_channels (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    activity_id     UUID NOT NULL REFERENCES crew_external_activities(id) ON DELETE CASCADE,
    platform        TEXT NOT NULL CHECK (platform IN ('youtube', 'naver', 'coupang', 'grip', 'modelbeauty', 'tiktok', 'band', 'instagram', 'etc')),
    live_stream_id  UUID REFERENCES live_streams(id) ON DELETE SET NULL,
    sales           INTEGER CHECK (sales >= 0),
    views           INTEGER CHECK (views >= 0),
    UNIQUE (activity_id, platform)
);

CREATE INDEX idx_crew_ext_act_channels_activity ON crew_external_activity_channels(activity_id);

ALTER TABLE crew_external_activity_channels ENABLE ROW LEVEL SECURITY;

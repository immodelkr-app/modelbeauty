-- ============================================================
-- 모델뷰티: 크루 외부 활동(유튜브/틱톡/밴드 등) + 구글시트 주문 미러
-- Migration: 00044_create_crew_external_activities
-- ============================================================
-- crew_external_activities: 관리자가 등록하는 외부 방송 일정.
--   crew_label = 구글폼 "크루선택" 항목 문구(시트 주문과 매칭 키),
--   crew_id    = 등록된 크루(선택). 00045에서 crew_ids(복수, 공동 방송용)로 변경됨.
-- external_live_orders: 원본 구글시트를 Apps Script가 10분마다 통째로 보내는 미러.
--   고객 이름/연락처/주소는 받지 않는다. sync_id로 새 배치 삽입 후 이전 배치 삭제.

SET search_path TO model_beauty, public;

CREATE TABLE crew_external_activities (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    crew_label    TEXT NOT NULL CHECK (char_length(crew_label) BETWEEN 1 AND 100),
    crew_id       UUID REFERENCES live_crews(id) ON DELETE SET NULL,
    platform      TEXT NOT NULL CHECK (platform IN ('youtube', 'tiktok', 'band', 'instagram', 'etc')),
    scheduled_at  TIMESTAMPTZ NOT NULL,
    title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
    url           TEXT,
    status        TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'done', 'canceled')),
    memo          TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_crew_ext_act_scheduled ON crew_external_activities(scheduled_at DESC);

CREATE TRIGGER trigger_crew_ext_act_updated_at
    BEFORE UPDATE ON crew_external_activities
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE external_live_orders (
    id              BIGSERIAL PRIMARY KEY,
    sync_id         UUID NOT NULL,
    submitted_at    TIMESTAMPTZ,
    crew_label      TEXT NOT NULL DEFAULT '',
    broadcast_date  DATE,
    product_name    TEXT,
    quantity_text   TEXT,
    quantity        INTEGER,
    option_text     TEXT,
    unit_price      INTEGER,
    total           INTEGER,
    paid            BOOLEAN NOT NULL DEFAULT false,
    shipped         BOOLEAN NOT NULL DEFAULT false,
    synced_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ext_live_orders_sync ON external_live_orders(sync_id);
CREATE INDEX idx_ext_live_orders_date ON external_live_orders(broadcast_date);

-- 서비스 롤(API 라우트)만 접근
ALTER TABLE crew_external_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE external_live_orders ENABLE ROW LEVEL SECURITY;

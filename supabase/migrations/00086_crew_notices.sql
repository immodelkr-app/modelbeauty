-- 크루 공지: 관리자가 올리면 크루 홈 맨 위에 뜨고, 크루가 확인하면 지난 공지로 옮겨진다
CREATE TABLE model_beauty.crew_notices (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
    body        TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 3000),
    important   BOOLEAN NOT NULL DEFAULT false,
    crew_ids    UUID[] CHECK (cardinality(crew_ids) > 0), -- NULL = 전체 크루 (나중에 들어온 크루도 포함)
    ends_on     DATE,                                     -- 이 날까지 새 공지로 표시. NULL = 계속
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);
CREATE TABLE model_beauty.crew_notice_reads (
    notice_id   UUID NOT NULL REFERENCES model_beauty.crew_notices(id) ON DELETE CASCADE,
    crew_id     UUID NOT NULL REFERENCES model_beauty.live_crews(id) ON DELETE CASCADE,
    read_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (notice_id, crew_id)
);

ALTER TABLE model_beauty.crew_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_beauty.crew_notice_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON model_beauty.crew_notices, model_beauty.crew_notice_reads FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON model_beauty.crew_notices, model_beauty.crew_notice_reads TO service_role;

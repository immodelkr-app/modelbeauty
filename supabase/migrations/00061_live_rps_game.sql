-- 라이브 가위바위보 서바이벌 (숫자 맞추기 대체, 모카TV 라이브 게임과 같은 규칙)
-- 시청자가 먼저 10초 안에 선택 → 마감 후 진행자가 5초 안에 선택 → 5초가 지나면 서버가 무작위로 자동 선택.
-- 이긴 사람만 다음 라운드 진출. 전원 탈락이면 그 라운드는 무효(같은 멤버 재경기).
-- 숫자 맞추기 테이블(live_game_*)은 지난 기록 보존을 위해 남겨 둔다.

CREATE TABLE model_beauty.live_rps_games (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stream_id               UUID NOT NULL REFERENCES model_beauty.live_streams(id) ON DELETE CASCADE,
    prize_label             TEXT NOT NULL,
    coupon_template_id      TEXT,
    winner_target           INTEGER NOT NULL CHECK (winner_target >= 1),
    status                  TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended', 'cancelled')),
    round                   INTEGER NOT NULL DEFAULT 0,
    round_status            TEXT NOT NULL DEFAULT 'idle' CHECK (round_status IN ('idle', 'picking', 'revealed')),
    pick_closes_at          TIMESTAMPTZ,
    host_closes_at          TIMESTAMPTZ,
    host_pick               TEXT CHECK (host_pick IN ('rock', 'paper', 'scissors')),
    host_auto               BOOLEAN NOT NULL DEFAULT false,
    eligible_round          INTEGER NOT NULL DEFAULT 0, -- 이 라운드의 승자만 다음 라운드 참여 (0 = 누구나)
    survivor_count          INTEGER,
    last_round_participants INTEGER,
    last_round_survivors    INTEGER,                    -- 0이면 직전 라운드 무효
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at                TIMESTAMPTZ
);
CREATE INDEX idx_live_rps_games_stream ON model_beauty.live_rps_games(stream_id, created_at DESC);
CREATE UNIQUE INDEX idx_live_rps_games_one_active ON model_beauty.live_rps_games(stream_id) WHERE status = 'active';

CREATE TABLE model_beauty.live_rps_entries (
    game_id             UUID NOT NULL REFERENCES model_beauty.live_rps_games(id) ON DELETE CASCADE,
    round               INTEGER NOT NULL,
    master_user_id      UUID NOT NULL,
    nickname            TEXT NOT NULL,
    pick                TEXT NOT NULL CHECK (pick IN ('rock', 'paper', 'scissors')),
    result              TEXT CHECK (result IN ('win', 'lose', 'tie')),
    coupon_issue_status TEXT NOT NULL DEFAULT 'not_applicable'
        CHECK (coupon_issue_status IN ('not_applicable', 'pending', 'issued', 'failed')),
    picked_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (game_id, round, master_user_id)
);

-- 모든 접근은 API 라우트의 service role로만
ALTER TABLE model_beauty.live_rps_games ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_beauty.live_rps_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON model_beauty.live_rps_games, model_beauty.live_rps_entries FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON model_beauty.live_rps_games, model_beauty.live_rps_entries TO service_role;

CREATE FUNCTION model_beauty.live_rps_start_round(p_game_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SET search_path = model_beauty, public
AS $$
BEGIN
    UPDATE live_rps_games
    SET round = round + 1, round_status = 'picking', host_pick = NULL, host_auto = false,
        pick_closes_at = now() + interval '10 seconds',
        host_closes_at = now() + interval '15 seconds'
    WHERE id = p_game_id AND status = 'active' AND round_status <> 'picking';
    RETURN FOUND;
END;
$$;

-- 시청자 선택: 라운드당 1회, 마감 1초 여유(통신 지연), 생존자만
CREATE FUNCTION model_beauty.live_rps_pick(p_game_id UUID, p_round INTEGER, p_master_user_id UUID, p_nickname TEXT, p_pick TEXT)
RETURNS TEXT
LANGUAGE plpgsql SET search_path = model_beauty, public
AS $$
DECLARE g live_rps_games;
BEGIN
    -- 판정(FOR UPDATE)과 겹치면 기다렸다가 판정 후 상태를 본다: 공개된 손을 보고 내는 것을 차단
    SELECT * INTO g FROM live_rps_games WHERE id = p_game_id FOR SHARE;
    IF g.id IS NULL OR g.status <> 'active' OR g.round_status <> 'picking' OR g.round <> p_round THEN RETURN 'not_open'; END IF;
    IF clock_timestamp() > g.pick_closes_at + interval '1 second' THEN RETURN 'too_late'; END IF;
    IF g.eligible_round > 0 AND NOT EXISTS (
        SELECT 1 FROM live_rps_entries
        WHERE game_id = p_game_id AND round = g.eligible_round AND master_user_id = p_master_user_id AND result = 'win'
    ) THEN RETURN 'eliminated'; END IF;
    INSERT INTO live_rps_entries (game_id, round, master_user_id, nickname, pick)
    VALUES (p_game_id, g.round, p_master_user_id, p_nickname, p_pick)
    ON CONFLICT DO NOTHING;
    RETURN CASE WHEN FOUND THEN 'ok' ELSE 'already' END;
END;
$$;

-- 진행자 손 공개 + 판정. 제한시간(통신 지연 1초 여유)이 지나면 p_host_pick과 무관하게 무작위 선택.
-- p_host_pick이 NULL이면 시간 초과 때만 동작한다.
CREATE FUNCTION model_beauty.live_rps_reveal(p_game_id UUID, p_host_pick TEXT)
RETURNS TEXT
LANGUAGE plpgsql SET search_path = model_beauty, public
AS $$
DECLARE g live_rps_games; v_auto BOOLEAN; v_pick TEXT; v_part INTEGER; v_surv INTEGER;
BEGIN
    SELECT * INTO g FROM live_rps_games WHERE id = p_game_id FOR UPDATE;
    IF g.id IS NULL OR g.status <> 'active' OR g.round_status <> 'picking' THEN RETURN 'not_open'; END IF;
    IF clock_timestamp() < g.pick_closes_at THEN RETURN 'not_closed'; END IF;

    v_auto := clock_timestamp() > g.host_closes_at + interval '1 second';
    IF p_host_pick IS NULL AND NOT v_auto THEN RETURN 'waiting'; END IF;
    v_pick := CASE WHEN v_auto THEN (ARRAY['rock', 'paper', 'scissors'])[1 + floor(random() * 3)::int] ELSE p_host_pick END;

    UPDATE live_rps_entries e
    SET result = CASE
        WHEN e.pick = v_pick THEN 'tie'
        WHEN (e.pick, v_pick) IN (('rock', 'scissors'), ('scissors', 'paper'), ('paper', 'rock')) THEN 'win'
        ELSE 'lose' END
    WHERE e.game_id = p_game_id AND e.round = g.round;

    SELECT count(*), count(*) FILTER (WHERE result = 'win') INTO v_part, v_surv
    FROM live_rps_entries WHERE game_id = p_game_id AND round = g.round;

    UPDATE live_rps_games
    SET round_status = 'revealed', host_pick = v_pick, host_auto = v_auto,
        last_round_participants = v_part, last_round_survivors = v_surv,
        eligible_round = CASE WHEN v_surv > 0 THEN g.round ELSE eligible_round END,
        survivor_count = CASE WHEN v_surv > 0 THEN v_surv ELSE survivor_count END
    WHERE id = p_game_id;
    RETURN CASE WHEN v_auto THEN 'auto' ELSE 'ok' END;
END;
$$;

REVOKE ALL ON FUNCTION model_beauty.live_rps_start_round(UUID), model_beauty.live_rps_pick(UUID, INTEGER, UUID, TEXT, TEXT), model_beauty.live_rps_reveal(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION model_beauty.live_rps_start_round(UUID), model_beauty.live_rps_pick(UUID, INTEGER, UUID, TEXT, TEXT), model_beauty.live_rps_reveal(UUID, TEXT) TO service_role;

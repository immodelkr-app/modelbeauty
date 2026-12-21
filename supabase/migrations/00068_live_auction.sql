-- ============================================================
-- Migration: 00068_live_auction
-- 아임모델 라이브 전용 경매 (모카 경매 연동 /api/moca-auction과 별개)
-- 방송 중 상품 1개를 경매. 낙찰자 수 N(1~5)은 경매마다 운영자가 정한다.
-- 마감 때 최고가를 부른 사람만 낙찰(최대 N명). 최고가 자리가 N명보다 적으면 같은 금액으로 합류할 수 있다.
-- 낙찰자는 각자 30분 안에 결제. 미결제 시 처리(유찰 void / 차순위 넘기기 next)도 경매마다 정한다.
-- 입찰·마감 판정은 DB 함수가 서버 시간으로 한다. 낙찰되면 개인결제 링크(personal_payments)가 생겨
-- 기존 /pay/[id] 결제(포인트+토스 카드), 관리자 개인결제 화면의 문자·환불 버튼을 그대로 쓴다.
-- 테이블은 서버(service role)만 읽고 씀 → 공개 키로 낙찰가를 볼 수 없다.
-- ============================================================

SET search_path TO model_beauty, public;

CREATE TABLE live_auctions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stream_id           UUID NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
    title               TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 60),
    start_price         INTEGER NOT NULL CHECK (start_price >= 100),
    bid_step            INTEGER NOT NULL DEFAULT 500 CHECK (bid_step > 0),
    max_price           INTEGER CHECK (max_price IS NULL OR max_price >= start_price),
    winner_count        INTEGER NOT NULL DEFAULT 1 CHECK (winner_count BETWEEN 1 AND 5),
    point_ratio         INTEGER NOT NULL DEFAULT 0 CHECK (point_ratio BETWEEN 0 AND 100),
    ends_at             TIMESTAMPTZ NOT NULL,
    max_extensions      INTEGER NOT NULL DEFAULT 2 CHECK (max_extensions BETWEEN 0 AND 10),
    extensions_used     INTEGER NOT NULL DEFAULT 0,
    unpaid_policy       TEXT NOT NULL DEFAULT 'void' CHECK (unpaid_policy IN ('void', 'next')),
    current_price       INTEGER,
    top_count           INTEGER NOT NULL DEFAULT 0, -- 현재 최고가를 부른 사람 수
    bid_count           INTEGER NOT NULL DEFAULT 0,
    status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'cancelled', 'archived')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at           TIMESTAMPTZ
);
CREATE INDEX idx_live_auctions_stream ON live_auctions(stream_id, created_at DESC);
CREATE UNIQUE INDEX idx_live_auctions_one_open ON live_auctions(stream_id) WHERE status = 'open';

-- 모든 입찰 기록 (낙찰자·차순위 선정용). 같은 금액은 최고가 합류일 때만 생긴다.
CREATE TABLE live_auction_bids (
    id             BIGSERIAL PRIMARY KEY,
    auction_id     UUID NOT NULL REFERENCES live_auctions(id) ON DELETE CASCADE,
    master_user_id UUID NOT NULL,
    nickname       TEXT NOT NULL,
    amount         INTEGER NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idx_live_auction_bids_auction ON live_auction_bids(auction_id, amount DESC, created_at);

-- 낙찰 = 개인결제 링크 1건. bidder_id: 결제할 수 있는 유일한 회원, pay_due_at: 결제 기한
ALTER TABLE personal_payments
    ADD COLUMN live_auction_id UUID REFERENCES live_auctions(id) ON DELETE SET NULL,
    ADD COLUMN bidder_id       UUID,
    ADD COLUMN pay_due_at      TIMESTAMPTZ;
CREATE UNIQUE INDEX idx_personal_payments_live_auction ON personal_payments(live_auction_id, bidder_id);

ALTER TABLE live_auctions ENABLE ROW LEVEL SECURITY;
ALTER TABLE live_auction_bids ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON live_auctions, live_auction_bids FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON live_auctions, live_auction_bids TO service_role;
GRANT USAGE ON SEQUENCE live_auction_bids_id_seq TO service_role;

-- 마감 확정 (멱등): 마감 시각이 지난 진행 중 경매만 닫고, 최고가 입찰자(입찰 순, 최대 N명)에게 30분 결제 링크.
-- 처음 닫은 호출만 true.
CREATE FUNCTION live_auction_close(p_auction_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql SET search_path = model_beauty, public
AS $$
DECLARE a live_auctions;
BEGIN
    SELECT * INTO a FROM live_auctions WHERE id = p_auction_id FOR UPDATE;
    IF a.id IS NULL OR a.status <> 'open' OR clock_timestamp() < a.ends_at THEN RETURN false; END IF;
    UPDATE live_auctions SET status = 'closed', closed_at = now() WHERE id = a.id;
    INSERT INTO personal_payments (title, amount, point_ratio, live_auction_id, bidder_id, winner_nickname, pay_due_at)
    SELECT '경매 낙찰: ' || a.title, b.amount, a.point_ratio, a.id, b.master_user_id, b.nickname, now() + interval '30 minutes'
    FROM live_auction_bids b
    WHERE b.auction_id = a.id AND b.amount = a.current_price
    ORDER BY b.created_at
    LIMIT a.winner_count;
    RETURN true;
END;
$$;

-- 입찰: 경매 행을 잠근 채 검증·기록·연장을 한 번에.
-- 최고가 자리가 N명보다 적으면 같은 금액으로 합류, 아니면 최고가+입찰단위 이상. 더 높게 부르면 혼자 새 최고가.
-- 이미 최고가에 들어가 있는 사람은 다시 부를 수 없다 (혼자 올려서 같이 들어온 사람을 밀어내지 못하게).
-- 상한가 자리가 N명으로 다 차면 즉시 마감.
CREATE FUNCTION live_auction_bid(p_auction_id UUID, p_master_user_id UUID, p_nickname TEXT, p_amount INTEGER)
RETURNS TEXT
LANGUAGE plpgsql SET search_path = model_beauty, public
AS $$
DECLARE a live_auctions; v_now TIMESTAMPTZ := clock_timestamp(); v_join BOOLEAN; v_top INTEGER; v_extend BOOLEAN; v_full_max BOOLEAN;
BEGIN
    SELECT * INTO a FROM live_auctions WHERE id = p_auction_id FOR UPDATE;
    IF a.id IS NULL OR a.status <> 'open' THEN RETURN 'not_open'; END IF;
    IF v_now >= a.ends_at THEN RETURN 'too_late'; END IF;

    v_join := a.current_price IS NOT NULL AND p_amount = a.current_price;
    IF a.current_price IS NULL THEN
        IF p_amount < a.start_price THEN RETURN 'too_low'; END IF;
    ELSE
        IF EXISTS (SELECT 1 FROM live_auction_bids
                   WHERE auction_id = a.id AND amount = a.current_price AND master_user_id = p_master_user_id) THEN
            RETURN 'already_top';
        END IF;
        IF v_join THEN
            IF a.top_count >= a.winner_count THEN RETURN 'top_full'; END IF;
        ELSIF p_amount < a.current_price + a.bid_step THEN
            RETURN 'too_low';
        END IF;
    END IF;
    IF a.max_price IS NOT NULL AND p_amount > a.max_price THEN RETURN 'over_max'; END IF;

    INSERT INTO live_auction_bids (auction_id, master_user_id, nickname, amount)
    VALUES (a.id, p_master_user_id, p_nickname, p_amount);

    v_top := CASE WHEN v_join THEN a.top_count + 1 ELSE 1 END;
    v_full_max := a.max_price IS NOT NULL AND p_amount = a.max_price AND v_top >= a.winner_count;
    v_extend := NOT v_full_max AND a.ends_at - v_now <= interval '10 seconds' AND a.extensions_used < a.max_extensions;
    UPDATE live_auctions
    SET current_price = p_amount, top_count = v_top, bid_count = bid_count + 1,
        ends_at = CASE WHEN v_full_max THEN v_now WHEN v_extend THEN a.ends_at + interval '10 seconds' ELSE a.ends_at END,
        extensions_used = extensions_used + CASE WHEN v_extend THEN 1 ELSE 0 END
    WHERE id = a.id;

    IF v_full_max THEN
        PERFORM live_auction_close(a.id);
        RETURN 'max';
    END IF;
    RETURN 'ok';
END;
$$;

-- 미결제 처리 (결제 기한이 지난 뒤 운영자 버튼): 링크를 닫고
--   유찰(void): 그 자리는 비워 둔다 → 'voided'
--   차순위(next): 아직 기회를 받지 않은 입찰자 중 최고가 1명에게 그 사람이 부른 금액으로 새 30분 → 'passed' / 없으면 'no_next'
CREATE FUNCTION live_auction_pass(p_payment_id UUID)
RETURNS TEXT
LANGUAGE plpgsql SET search_path = model_beauty, public
AS $$
DECLARE a live_auctions; pp personal_payments;
BEGIN
    SELECT * INTO pp FROM personal_payments WHERE id = p_payment_id;
    IF pp.live_auction_id IS NULL THEN RETURN 'not_found'; END IF;
    -- 같은 경매의 처리를 한 줄로 세워 같은 차순위가 두 번 뽑히지 않게
    SELECT * INTO a FROM live_auctions WHERE id = pp.live_auction_id FOR UPDATE;
    IF pp.pay_due_at > now() THEN RETURN 'not_due'; END IF;
    UPDATE personal_payments SET status = 'canceled' WHERE id = p_payment_id AND status = 'pending';
    IF NOT FOUND THEN RETURN 'not_pending'; END IF;
    IF a.unpaid_policy = 'void' THEN RETURN 'voided'; END IF;

    INSERT INTO personal_payments (title, amount, point_ratio, live_auction_id, bidder_id, winner_nickname, pay_due_at)
    SELECT '경매 낙찰: ' || a.title, b.best, a.point_ratio, a.id, b.master_user_id, b.nickname, now() + interval '30 minutes'
    FROM (
        SELECT DISTINCT ON (master_user_id) master_user_id, nickname, amount AS best, created_at
        FROM live_auction_bids
        WHERE auction_id = a.id
          AND master_user_id NOT IN (SELECT bidder_id FROM personal_payments WHERE live_auction_id = a.id)
        ORDER BY master_user_id, amount DESC, created_at
    ) b
    ORDER BY b.best DESC, b.created_at
    LIMIT 1;
    RETURN CASE WHEN FOUND THEN 'passed' ELSE 'no_next' END;
END;
$$;

REVOKE ALL ON FUNCTION live_auction_close(UUID), live_auction_bid(UUID, UUID, TEXT, INTEGER), live_auction_pass(UUID)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION live_auction_close(UUID), live_auction_bid(UUID, UUID, TEXT, INTEGER), live_auction_pass(UUID)
    TO service_role;

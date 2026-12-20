-- ============================================================
-- Migration: 00066_personal_payments_auction
-- 모카TV 경매가 끝나면 낙찰자 정보로 개인결제 링크가 자동 생성된다 (경매·낙찰자당 1개).
-- link_sent_at: 문자로 링크를 보낸 시각, refunded_at: 카드 취소·포인트 반환을 한 시각
-- ============================================================

SET search_path TO model_beauty, public;

ALTER TABLE personal_payments
    ADD COLUMN moca_auction_id UUID,
    ADD COLUMN moca_user_id    UUID,
    ADD COLUMN winner_nickname TEXT,
    ADD COLUMN winner_phone    TEXT,
    ADD COLUMN link_sent_at    TIMESTAMPTZ,
    ADD COLUMN refunded_at     TIMESTAMPTZ;

CREATE UNIQUE INDEX idx_personal_payments_auction ON personal_payments(moca_auction_id, moca_user_id);

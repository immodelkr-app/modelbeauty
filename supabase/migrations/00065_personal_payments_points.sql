-- ============================================================
-- Migration: 00065_personal_payments_points
-- 개인결제 링크에서 포인트 사용: 링크마다 관리자가 한도(%)를 정하고, 로그인한 본인 포인트만 쓴다.
-- 기존 링크는 한도 0 = 지금처럼 카드 전용.
-- ============================================================

SET search_path TO model_beauty, public;

ALTER TABLE personal_payments
    ADD COLUMN point_ratio    INTEGER NOT NULL DEFAULT 0 CHECK (point_ratio BETWEEN 0 AND 100),
    ADD COLUMN point_amount   INTEGER NOT NULL DEFAULT 0 CHECK (point_amount BETWEEN 0 AND amount),
    ADD COLUMN master_user_id UUID;

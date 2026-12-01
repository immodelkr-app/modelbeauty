-- ============================================================
-- Migration: 00047_crew_auth_link
-- 크루 전용 화면(/crew) 로그인용: 크루 ↔ 모델뷰티 로그인 계정(auth.users) 연결.
-- 관리자가 크루 관리 화면에서 "계정 연결"을 눌러야만 채워진다 (자가 연결 불가).
-- ============================================================

ALTER TABLE model_beauty.live_crews
    ADD COLUMN auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

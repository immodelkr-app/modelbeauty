-- ============================================================
-- Migration: 00050_crew_broadcast_report
-- 크루 방송 후 기재: 특이사항 + 기재 시각, 관리자 확인 시각.
-- 실제 시작·종료는 기존 scheduled_at / ended_at을 크루가 실제 값으로 고쳐 쓴다.
-- ============================================================

ALTER TABLE model_beauty.crew_external_activities
    ADD COLUMN report_note       TEXT CHECK (char_length(report_note) <= 2000),
    ADD COLUMN reported_at       TIMESTAMPTZ,
    ADD COLUMN report_checked_at TIMESTAMPTZ;

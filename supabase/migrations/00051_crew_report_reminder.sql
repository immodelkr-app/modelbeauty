-- ============================================================
-- Migration: 00051_crew_report_reminder
-- 방송 시작 3시간 후에도 크루 기재가 없으면 앱푸시 1회 → 발송 시각 기록.
-- 호출은 Supabase pg_cron(10분마다) → pg_net → /api/cron/crew-report-reminder
-- (Vercel Hobby 요금제는 크론이 하루 1회로 제한되어 DB 쪽 스케줄러를 쓴다).
-- 호출 시크릿은 vault('crew_reminder_secret')에 보관, Vercel 환경변수 CREW_REMINDER_SECRET과 같은 값.
-- ============================================================

ALTER TABLE model_beauty.crew_external_activities ADD COLUMN report_reminded_at TIMESTAMPTZ;

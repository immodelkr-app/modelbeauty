-- 업체 담당자에게 문자로 마지막에 안내한 방송 일정 { vendor_id, scheduled_at, text }. NULL = 안내한 적 없음(또는 취소까지 안내함)
-- 확정/변경/취소 문자를 구분하고 같은 내용을 두 번 보내지 않는 데 쓴다
ALTER TABLE model_beauty.crew_external_activities
    ADD COLUMN vendor_notice JSONB;

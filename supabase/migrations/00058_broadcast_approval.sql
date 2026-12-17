-- 크루 방송 신청 → 관리자 승인: requested(승인 대기) · rejected(반려) 상태와 반려 사유 추가
ALTER TABLE model_beauty.crew_external_activities
    DROP CONSTRAINT crew_external_activities_status_check,
    ADD CONSTRAINT crew_external_activities_status_check
        CHECK (status IN ('requested', 'rejected', 'scheduled', 'done', 'canceled')),
    ADD COLUMN reject_reason TEXT CHECK (char_length(reject_reason) <= 500);

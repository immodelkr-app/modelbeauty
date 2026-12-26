-- 방송별 예치금(디파짓) 사용액. vendor_payout은 원래 공급가 그대로 두고, 실제 보낸 금액 = vendor_payout - deposit_used
-- 예치금 잔액 = crew_adjustments의 업체 디파짓 합계 - 취소·반려되지 않은 방송의 deposit_used 합계
ALTER TABLE model_beauty.crew_external_activities
    ADD COLUMN deposit_used INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT crew_external_activities_deposit_used_check CHECK (deposit_used >= 0 AND deposit_used <= COALESCE(vendor_payout, 0));

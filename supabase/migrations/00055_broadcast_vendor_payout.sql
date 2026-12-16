-- 방송별 업체 지급액(공급가 총액) 수기 입력. NULL = 미입력 → 화면에서 요율로 계산한 예상액 사용
ALTER TABLE model_beauty.crew_external_activities
    ADD COLUMN vendor_payout INTEGER CHECK (vendor_payout >= 0);

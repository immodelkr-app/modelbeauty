-- 입점업체 전용 화면(/partner): 업체 로그인 계정 연결, 업체 등록 상품 승인제, 정산 라이브/쇼핑몰 구분

-- 업체 ↔ 로그인 계정 (관리자가 발급, 크루의 live_crews.auth_user_id와 같은 방식)
ALTER TABLE model_beauty.vendors
    ADD COLUMN auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

-- 업체가 등록한 상품은 pending(비공개)으로 들어오고 관리자가 승인/반려. 기존 상품은 모두 approved
ALTER TABLE model_beauty.products
    ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'
        CHECK (approval_status IN ('pending', 'approved', 'rejected')),
    ADD COLUMN reject_reason TEXT;

-- 월 정산 = 앱 라이브(단독, 카드결제) + 쇼핑몰. 라이브분만 따로 저장하고 쇼핑몰 = 총액 - 라이브
ALTER TABLE model_beauty.vendor_settlement_history
    ADD COLUMN live_sales INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN live_payout INTEGER NOT NULL DEFAULT 0;

-- 크루가 만든 개인결제 링크 구분, 크루 방송 신청의 앱 라이브 커버 사진
ALTER TABLE model_beauty.personal_payments ADD COLUMN crew_id UUID REFERENCES model_beauty.live_crews(id) ON DELETE SET NULL;
ALTER TABLE model_beauty.crew_external_activities ADD COLUMN cover_image_url TEXT;

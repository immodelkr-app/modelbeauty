-- ============================================================
-- 모델뷰티: 체험단 모집을 "모집(체험단·오디션)"으로 확장
-- Migration: 00069_recruit_audition
-- ============================================================
-- 기존 체험단은 form_fields/stages가 NULL인 채로 남아 지금과 똑같이 동작한다.
-- 오디션처럼 신청서를 어드민이 구성하는 모집은 form_fields/stages/settings를 채운다.

SET search_path TO model_beauty, public;

ALTER TABLE trial_campaigns
    ADD COLUMN kind TEXT NOT NULL DEFAULT 'trial' CHECK (kind IN ('trial', 'audition')),
    ADD COLUMN form_fields JSONB,             -- 신청서 항목 구성 (NULL = 기존 체험단 고정 양식)
    ADD COLUMN stages JSONB,                  -- 진행 단계 라벨 배열 (NULL = applied/selected/rejected)
    ADD COLUMN settings JSONB NOT NULL DEFAULT '{}',  -- 참가비·입금계좌·영상 메일·단계별 결과 문구·발표 공지
    ADD COLUMN results_published_at TIMESTAMPTZ;      -- 마지막 결과 발표 시각

CREATE INDEX idx_trial_campaigns_kind ON trial_campaigns(kind);

ALTER TABLE trial_applications
    DROP CONSTRAINT IF EXISTS trial_applications_status_check,  -- 상태는 캠페인 stages 안에서 API가 검증
    ADD COLUMN answers JSONB,                 -- 구성형 신청서 답변
    ADD COLUMN refund_bank TEXT,
    ADD COLUMN refund_account_enc TEXT,       -- 환불 계좌번호 (AES-256-GCM 암호문)
    ADD COLUMN refund_holder TEXT,
    ADD COLUMN deposit_confirmed_at TIMESTAMPTZ,
    ADD COLUMN refunded_at TIMESTAMPTZ,
    ADD COLUMN video_received_at TIMESTAMPTZ,
    ADD COLUMN published_status TEXT,         -- 지원자에게 공개된 결과 (결과 발표 시점의 status 사본)
    ADD COLUMN updated_at TIMESTAMPTZ;

-- 지원 사진 전용 비공개 버킷 (어드민은 서명 URL로만 열람)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('applications', 'applications', false, 10485760,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
ON CONFLICT (id) DO NOTHING;

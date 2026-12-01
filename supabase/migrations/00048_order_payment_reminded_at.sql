-- ============================================================
-- Migration: 00048_order_payment_reminded_at
-- 결제대기 주문 정리 크론(/api/cron/pending-orders): 3일 경과 시 앱푸시 1회 → 발송 시각 기록,
-- 7일 경과 시 삭제.
-- ============================================================

ALTER TABLE model_beauty.orders ADD COLUMN payment_reminded_at TIMESTAMPTZ;

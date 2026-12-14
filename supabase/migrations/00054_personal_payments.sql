-- ============================================================
-- Migration: 00054_personal_payments
-- 개인결제창: 관리자가 결제명·금액을 정해 링크(/pay/{id})를 만들고, 링크를 받은 사람은
-- 회원가입 없이 이름·연락처·배송지를 입력해 토스로 결제. 회원 주문(orders)과 분리된 별도 장부.
-- 서버(service role)만 읽고 씀 — RLS 켜고 정책 없음.
-- ============================================================

SET search_path TO model_beauty, public;

CREATE TABLE personal_payments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title           TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
    amount          INTEGER NOT NULL CHECK (amount >= 100),
    admin_memo      TEXT CHECK (char_length(admin_memo) <= 500),
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'canceled')),
    -- 결제자가 결제 직전에 입력
    customer_name   TEXT CHECK (char_length(customer_name) <= 50),
    customer_phone  TEXT CHECK (char_length(customer_phone) <= 20),
    address         TEXT CHECK (char_length(address) <= 300),
    delivery_memo   TEXT CHECK (char_length(delivery_memo) <= 200),
    -- 토스 결제 결과
    toss_order_id   TEXT UNIQUE,
    payment_key     TEXT,
    payment_method  TEXT,
    paid_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_personal_payments_created ON personal_payments(created_at DESC);

ALTER TABLE personal_payments ENABLE ROW LEVEL SECURITY;

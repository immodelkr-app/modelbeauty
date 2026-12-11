-- 라이브 방송별 외부 주문서(구글폼) 링크. 비어 있으면 시청 화면에 주문서 버튼을 숨김
ALTER TABLE model_beauty.live_streams ADD COLUMN IF NOT EXISTS order_form_url text;

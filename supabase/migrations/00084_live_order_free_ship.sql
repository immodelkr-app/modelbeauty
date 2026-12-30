-- free_ship = 고객에게 택배비를 받지 않은 주문 (크루가 택배비를 직접 부담). 받은 금액 전부가 판매가
ALTER TABLE model_beauty.live_form_orders
    ADD COLUMN free_ship BOOLEAN NOT NULL DEFAULT false;

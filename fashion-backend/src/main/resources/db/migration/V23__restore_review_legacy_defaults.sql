ALTER TABLE product_reviews
    ALTER COLUMN ai_text_verdict SET DEFAULT 'PENDING',
    ALTER COLUMN status SET DEFAULT 'PENDING_ADMIN',
    ALTER COLUMN verified_purchase SET DEFAULT false;

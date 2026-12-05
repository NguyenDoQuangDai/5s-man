ALTER TABLE products ADD COLUMN product_revision bigint NOT NULL DEFAULT 0;
CREATE TABLE product_ai_sync (
 product_id varchar PRIMARY KEY REFERENCES products(id),
 generation bigint NOT NULL DEFAULT 1,
 state varchar NOT NULL,
 detail text,
 updated_at timestamptz NOT NULL DEFAULT now()
);

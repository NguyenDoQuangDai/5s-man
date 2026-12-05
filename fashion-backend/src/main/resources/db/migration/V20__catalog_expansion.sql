-- M2 additive: preserve visibility/sales of every pre-existing row, including out-of-scope legacy.
ALTER TABLE products ADD COLUMN catalog_eligible boolean NOT NULL DEFAULT true;
ALTER TABLE products ADD COLUMN published boolean NOT NULL DEFAULT true;
ALTER TABLE products ADD COLUMN purchasable boolean NOT NULL DEFAULT true;
ALTER TABLE products ADD COLUMN outfit_eligible boolean NOT NULL DEFAULT false;
ALTER TABLE products ALTER COLUMN catalog_eligible SET DEFAULT false;
ALTER TABLE products ALTER COLUMN published SET DEFAULT false;
ALTER TABLE products ALTER COLUMN purchasable SET DEFAULT false;
ALTER TABLE products ADD COLUMN taxonomy_version varchar(40);
ALTER TABLE products ADD COLUMN taxonomy_type varchar(40);
ALTER TABLE products ADD COLUMN category_code varchar(40);
ALTER TABLE products ADD COLUMN gender_code varchar(20);
ALTER TABLE products ADD COLUMN age_group varchar(20);
ALTER TABLE products ADD COLUMN outfit_role varchar(40);
CREATE INDEX products_catalog_page_idx ON products(catalog_eligible,published,id);
CREATE INDEX products_taxonomy_idx ON products(gender_code,category_code,type);
-- Campaign approval binding; zero stock values are still audited in stock_movements.
CREATE TABLE inventory_campaigns (
 campaign_id text PRIMARY KEY,
 policy_hash text NOT NULL,
 plan_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);

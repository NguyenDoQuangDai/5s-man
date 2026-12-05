LOCK TABLE products IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE conflicting_rows bigint;
BEGIN
    SELECT count(*) INTO conflicting_rows FROM products
    WHERE nullif(trim(taxonomy_type), '') IS NOT NULL
      AND nullif(trim(type), '') IS DISTINCT FROM nullif(trim(taxonomy_type), '');
    IF conflicting_rows > 0 THEN
        RAISE EXCEPTION 'Cannot drop taxonomy_type: % products need review', conflicting_rows;
    END IF;
END $$;
ALTER TABLE products DROP COLUMN taxonomy_type;

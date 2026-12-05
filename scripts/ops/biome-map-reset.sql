BEGIN;

UPDATE "user"
SET last_map_id = 'p001',
    last_x = :x,
    last_y = :y;

SELECT last_map_id, last_x, last_y, count(*) FROM "user" GROUP BY 1, 2, 3;

COMMIT;

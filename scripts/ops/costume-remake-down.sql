BEGIN;

CREATE TEMP TABLE costume_remake_map (
  old_id varchar(20) PRIMARY KEY,
  slot varchar(10) NOT NULL,
  costume_id varchar(20) NOT NULL,
  color_a varchar(12)
) ON COMMIT DROP;

INSERT INTO costume_remake_map
SELECT 'skin_' || n, 'skin', 'skin_0001', 'color_' || lpad((n + 1)::text, 4, '0')
FROM generate_series(0, 3) AS n;

INSERT INTO costume_remake_map
SELECT 'm_hair_' || h || '_c' || c, 'hair', 'hair_' || lpad((h + 1)::text, 4, '0'),
       'color_' || lpad((c + 5)::text, 4, '0')
FROM generate_series(0, 2) AS h, generate_series(0, 5) AS c;

INSERT INTO costume_remake_map
SELECT 'f_hair_' || h || '_c' || c, 'hair', 'hair_' || lpad((h + 4)::text, 4, '0'),
       'color_' || lpad((c + 5)::text, 4, '0')
FROM generate_series(0, 1) AS h, generate_series(0, 5) AS c;

ALTER TABLE user_costume ADD COLUMN is_equipped boolean NOT NULL DEFAULT false;

INSERT INTO user_costume (account_id, costume_id, is_equipped)
SELECT u.account_id,
       COALESCE(
         (SELECT m.old_id FROM user_equip e
          JOIN costume_remake_map m
            ON m.slot = e.slot AND m.costume_id = e.costume_id AND m.color_a = e.color_a
          WHERE e.account_id = u.account_id AND e.slot = 'skin'),
         'skin_0'),
       true
FROM "user" u
UNION ALL
SELECT u.account_id,
       COALESCE(
         (SELECT m.old_id FROM user_equip e
          JOIN costume_remake_map m
            ON m.slot = e.slot AND m.costume_id = e.costume_id AND m.color_a = e.color_a
          WHERE e.account_id = u.account_id AND e.slot = 'hair'
            AND m.old_id LIKE CASE WHEN u.gender = 2 THEN 'f\_%' ELSE 'm\_%' END),
         CASE WHEN u.gender = 2 THEN 'f_hair_0_c0' ELSE 'm_hair_0_c0' END),
       true
FROM "user" u
UNION ALL
SELECT u.account_id,
       CASE WHEN u.gender = 2 THEN 'f_outfit_0' ELSE 'm_outfit_0' END,
       true
FROM "user" u
ON CONFLICT (account_id, costume_id) DO UPDATE SET is_equipped = true;

DROP TABLE user_equip;

COMMIT;

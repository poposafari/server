BEGIN;

CREATE TEMP TABLE costume_remake_map (
  old_id varchar(20) PRIMARY KEY,
  slot varchar(10) NOT NULL,
  costume_id varchar(20) NOT NULL,
  color_a varchar(12),
  color_b varchar(12)
) ON COMMIT DROP;

INSERT INTO costume_remake_map
SELECT 'skin_' || n, 'skin', 'skin_0001', 'color_' || lpad((n + 1)::text, 4, '0'), NULL
FROM generate_series(0, 3) AS n;

INSERT INTO costume_remake_map
SELECT 'm_hair_' || h || '_c' || c, 'hair', 'hair_' || lpad((h + 1)::text, 4, '0'),
       'color_' || lpad((c + 5)::text, 4, '0'), NULL
FROM generate_series(0, 2) AS h, generate_series(0, 5) AS c;

INSERT INTO costume_remake_map
SELECT 'f_hair_' || h || '_c' || c, 'hair', 'hair_' || lpad((h + 4)::text, 4, '0'),
       'color_' || lpad((c + 5)::text, 4, '0'), NULL
FROM generate_series(0, 1) AS h, generate_series(0, 5) AS c;

CREATE TEMP TABLE costume_remake_outfit (
  old_id varchar(20) NOT NULL,
  slot varchar(10) NOT NULL,
  costume_id varchar(20) NOT NULL,
  color_a varchar(12),
  color_b varchar(12),
  PRIMARY KEY (old_id, slot)
) ON COMMIT DROP;

INSERT INTO costume_remake_outfit VALUES
  ('m_outfit_0', 'top',    'top_0001',    'color_0011', 'color_0012'),
  ('m_outfit_0', 'bottom', 'bottom_0001', 'color_0013', NULL),
  ('m_outfit_0', 'bag',    'bag_0001',    'color_0012', 'color_0014'),
  ('f_outfit_0', 'top',    'top_0002',    'color_0023', NULL),
  ('f_outfit_0', 'bottom', 'bottom_0002', 'color_0024', NULL),
  ('f_outfit_0', 'bag',    'bag_0002',    'color_0012', 'color_0014');

DO $$
DECLARE
  unknown text;
  dup text;
  missing text;
BEGIN
  SELECT string_agg(DISTINCT uc.costume_id, ', ') INTO unknown
  FROM user_costume uc
  WHERE uc.is_equipped
    AND NOT EXISTS (SELECT 1 FROM costume_remake_map m WHERE m.old_id = uc.costume_id)
    AND NOT EXISTS (SELECT 1 FROM costume_remake_outfit o WHERE o.old_id = uc.costume_id);
  IF unknown IS NOT NULL THEN
    RAISE EXCEPTION 'costume-remake: unmapped equipped ids: %', unknown;
  END IF;

  SELECT string_agg(DISTINCT x.account_id::text, ', ') INTO dup
  FROM (
    SELECT uc.account_id,
           COALESCE(m.slot, 'outfit') AS slot
    FROM user_costume uc
    LEFT JOIN costume_remake_map m ON m.old_id = uc.costume_id
    WHERE uc.is_equipped
    GROUP BY uc.account_id, COALESCE(m.slot, 'outfit')
    HAVING count(*) > 1
  ) x;
  IF dup IS NOT NULL THEN
    RAISE EXCEPTION 'costume-remake: accounts with two equipped items in one slot: %', dup;
  END IF;

  SELECT string_agg(u.account_id::text, ', ') INTO missing
  FROM "user" u
  WHERE (
    SELECT count(DISTINCT COALESCE(m.slot, 'outfit'))
    FROM user_costume uc
    LEFT JOIN costume_remake_map m ON m.old_id = uc.costume_id
    WHERE uc.account_id = u.account_id AND uc.is_equipped
  ) <> 3;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'costume-remake: accounts without skin, hair and outfit equipped: %', missing;
  END IF;
END $$;

CREATE TABLE user_equip (
  account_id integer NOT NULL,
  slot varchar(10) NOT NULL,
  costume_id varchar(20) NOT NULL,
  color_a varchar(12),
  color_b varchar(12),
  CONSTRAINT user_equip_account_id_slot_pk PRIMARY KEY (account_id, slot),
  CONSTRAINT user_equip_account_id_account_id_fk FOREIGN KEY (account_id)
    REFERENCES account(id) ON DELETE CASCADE
);

INSERT INTO user_equip (account_id, slot, costume_id, color_a, color_b)
SELECT uc.account_id, m.slot, m.costume_id, m.color_a, m.color_b
FROM user_costume uc
JOIN costume_remake_map m ON m.old_id = uc.costume_id
WHERE uc.is_equipped
UNION ALL
SELECT uc.account_id, o.slot, o.costume_id, o.color_a, o.color_b
FROM user_costume uc
JOIN costume_remake_outfit o ON o.old_id = uc.costume_id
WHERE uc.is_equipped;

DELETE FROM user_costume;

ALTER TABLE user_costume DROP COLUMN is_equipped;

COMMIT;

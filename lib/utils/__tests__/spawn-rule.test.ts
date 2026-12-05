import {
  ANY_BIOME,
  buildSpawnTable,
  listSpawnCandidates,
  parseTierRows,
  rollSpawn,
  type SpawnRuleRow,
} from '../spawn-rule';

const TIMES = ['dawn', 'day', 'dusk', 'night'];
const WEATHERS = ['sunny', 'rainy'];

const TIER_ROWS = [
  { id: 'common', weight: '600000' },
  { id: 'rare', weight: '300000' },
  { id: 'legendary', weight: '100000' },
];

const POKEMON_TIER: Record<string, string> = {
  '0001': 'common',
  '0002': 'common',
  '0129': 'common',
  '0130': 'rare',
  '0150': 'legendary',
  '0003-mega': 'rare',
  '0999': 'mystery',
};

const row = (
  id: string,
  time: string,
  weather: string,
  biome: string,
  minLevel = '5',
  maxLevel = '10',
): SpawnRuleRow => ({ id, time, weather, biome, minLevel, maxLevel });

const build = (rows: SpawnRuleRow[]) =>
  buildSpawnTable(rows, parseTierRows(TIER_ROWS), TIMES, WEATHERS, (id) => POKEMON_TIER[id]);

const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe('parseTierRows', () => {
  test('합이 1,000,000이면 순서대로 돌려준다', () => {
    expect(parseTierRows(TIER_ROWS).map((t) => t.tier)).toEqual(['common', 'rare', 'legendary']);
  });

  test('합이 1,000,000이 아니면 에러', () => {
    expect(() => parseTierRows([{ id: 'common', weight: '10' }])).toThrow('weights sum to 10');
  });

  test('티어 중복이면 에러', () => {
    expect(() =>
      parseTierRows([
        { id: 'common', weight: '500000' },
        { id: 'common', weight: '500000' },
      ]),
    ).toThrow('duplicated tier');
  });

  test('음수·소수 weight는 에러', () => {
    expect(() => parseTierRows([{ id: 'common', weight: '-1' }])).toThrow('tier.csv line 2');
    expect(() => parseTierRows([{ id: 'common', weight: '1.5' }])).toThrow('tier.csv line 2');
  });
});

describe('buildSpawnTable', () => {
  test('* 는 모든 시간·날씨로 펼치고, | 는 여러 값으로 나눈다', () => {
    const table = build([row('129', '*', 'sunny|rainy', 'lake|pond')]);
    expect(table.byKey.size).toBe(TIMES.length * WEATHERS.length * 2);
    expect(table.byKey.get('night|rainy|pond')?.get('common')).toEqual([
      { pokedexId: '0129', minLevel: 5, maxLevel: 10 },
    ]);
  });

  test('바이옴 * 는 와일드카드 키 하나로 둔다', () => {
    const table = build([row('1', 'day', 'sunny', '*')]);
    expect([...table.byKey.keys()]).toEqual([`day|sunny|${ANY_BIOME}`]);
  });

  test('숫자 id는 4자리로 맞추고, 폼 id는 그대로 둔다', () => {
    const table = build([
      row('1', 'day', 'sunny', 'forest'),
      row('0003-mega', 'day', 'sunny', 'forest'),
    ]);
    const ids = listSpawnCandidates(table).map((c) => c.pokedexId);
    expect(ids.sort()).toEqual(['0001', '0003-mega']);
  });

  test('바이옴 목록을 주면 그 바이옴 줄만 후보로 돌려준다', () => {
    const table = build([
      row('1', 'day', 'sunny', 'forest'),
      row('129', 'day', 'sunny', 'lake'),
      row('150', 'day', 'sunny', '*'),
    ]);
    const ids = listSpawnCandidates(table, new Set(['forest', ANY_BIOME])).map((c) => c.pokedexId);
    expect(ids.sort()).toEqual(['0001', '0150']);
  });

  test('같은 포켓몬이 같은 시간·날씨·바이옴에 두 번 나오면 에러', () => {
    expect(() =>
      build([row('129', 'day', 'sunny', 'lake'), row('129', '*', '*', 'lake|pond')]),
    ).toThrow('spawn.csv line 3: pokemon 129 already spawns at day/sunny/lake');
  });

  test('바이옴 * 와 특정 바이옴이 겹쳐도 에러', () => {
    expect(() =>
      build([row('1', 'day', 'sunny', '*'), row('1', 'day', 'sunny', 'forest')]),
    ).toThrow('already spawns');
    expect(() =>
      build([row('1', 'day', 'sunny', 'forest'), row('1', 'day', 'sunny', '*')]),
    ).toThrow('already spawns');
  });

  test('조건이 겹치지 않으면 같은 포켓몬이 여러 줄에 있어도 된다', () => {
    expect(() =>
      build([row('129', 'day', 'sunny', 'lake'), row('129', 'night', 'sunny', 'lake', '20', '30')]),
    ).not.toThrow();
  });

  test.each([
    [row('9999', 'day', 'sunny', 'forest'), 'unknown pokemon 9999'],
    [row('999', 'day', 'sunny', 'forest'), 'pokemon 999 has tier mystery'],
    [row('1', 'noon', 'sunny', 'forest'), 'unknown time noon'],
    [row('1', 'day', 'snowy', 'forest'), 'unknown weather snowy'],
    [row('1', 'day', 'sunny', 'lake||pond'), 'empty biome'],
    [row('1', 'day', 'sunny', 'lake|lake'), 'duplicated biome'],
    [row('1', 'day', 'sunny', 'forest', '0', '5'), 'invalid minLevel'],
    [row('1', 'day', 'sunny', 'forest', '5', '101'), 'invalid maxLevel'],
    [row('1', 'day', 'sunny', 'forest', '5', '10.0'), 'invalid maxLevel'],
    [row('1', 'day', 'sunny', 'forest', '10', '5'), 'minLevel 10 > maxLevel 5'],
  ])('잘못된 줄은 줄 번호와 함께 에러: %#', (bad, message) => {
    expect(() => build([bad])).toThrow(`spawn.csv line 2: ${message}`);
  });
});

describe('rollSpawn', () => {
  const table = build([
    row('1', 'day', 'sunny', 'forest', '3', '7'),
    row('2', 'day', 'sunny', 'forest'),
    row('129', 'day', 'sunny', 'lake'),
    row('130', 'day', 'sunny', 'lake'),
    row('150', 'night', 'sunny', '*'),
  ]);

  test('후보가 있는 바이옴 중에서만 고른다', () => {
    for (let i = 0; i < 50; i++) {
      const pick = rollSpawn(table, ['forest', 'desert', 'lake'], 'day', 'sunny');
      expect(pick && ['forest', 'lake'].includes(pick.biome)).toBe(true);
    }
  });

  test('바이옴·티어·종을 rand 순서대로 고른다', () => {
    expect(rollSpawn(table, ['forest', 'lake'], 'day', 'sunny', seq(0.9, 0.7, 0))).toEqual({
      pokedexId: '0130',
      minLevel: 5,
      maxLevel: 10,
      biome: 'lake',
    });
    expect(rollSpawn(table, ['forest', 'lake'], 'day', 'sunny', seq(0, 0, 0))).toEqual({
      pokedexId: '0001',
      minLevel: 3,
      maxLevel: 7,
      biome: 'forest',
    });
  });

  test('뽑힌 티어가 비면 한 단계씩 내려간다', () => {
    const pick = rollSpawn(table, ['forest'], 'day', 'sunny', seq(0, 0.95, 0.99));
    expect(pick).toMatchObject({ pokedexId: '0002', biome: 'forest' });
  });

  test('아래 티어까지 다 비면 null', () => {
    const t = build([row('150', 'day', 'sunny', 'forest')]);
    expect(rollSpawn(t, ['forest'], 'day', 'sunny', seq(0, 0))).toBeNull();
  });

  test('바이옴 * 줄은 맵의 아무 바이옴에서나 나온다', () => {
    const pick = rollSpawn(table, ['desert'], 'night', 'sunny', seq(0, 0.95, 0));
    expect(pick).toMatchObject({ pokedexId: '0150', biome: 'desert' });
  });

  test('맵 바이옴이 없거나 지금 시간·날씨 후보가 없으면 null', () => {
    expect(rollSpawn(table, [], 'day', 'sunny')).toBeNull();
    expect(rollSpawn(table, ['forest'], 'dawn', 'rainy')).toBeNull();
  });
});

import type { MapData, MapWildEntry, PokemonTier } from '../../types';
import {
  buildCatchProSpecies,
  catchProCompletedToday,
  drawCatchPro,
  parseCatchProConfig,
  pickCatchProRewardItem,
  rollStar,
  starForTier,
  type CatchProConfig,
  type CatchProSpecies,
} from '../catch-pro';

const isKnown = (id: string) => ['net-ball', 'mud'].includes(id);

const EMPTY = {
  rerollCost: null,
  starOdds: [],
  rewards: {
    '1': { exp: 0, items: [] },
    '2': { exp: 0, items: [] },
    '3': { exp: 0, items: [] },
    '4': { exp: 0, items: [] },
    '5': { exp: 0, items: [] },
  },
};

const row = (levelMin: number, levelMax: number, percent = [100, 0, 0, 0, 0]) => ({
  levelMin,
  levelMax,
  percent,
});

const filled = (over: Record<string, unknown> = {}) => ({
  ...EMPTY,
  rerollCost: 100,
  starOdds: [row(1, 100)],
  ...over,
});

describe('parseCatchProConfig', () => {
  test('빈 데이터는 통과한다', () => {
    const config = parseCatchProConfig(EMPTY, isKnown);
    expect(config.starOdds).toEqual([]);
    expect(config.rerollCost).toBeNull();
  });

  test('채운 데이터를 그대로 돌려준다', () => {
    const config = parseCatchProConfig(
      filled({
        starOdds: [row(1, 9, [80, 20, 0, 0, 0]), row(10, 100, [40, 30, 15, 10, 5])],
        rewards: {
          ...EMPTY.rewards,
          '2': { exp: 100, items: [{ itemId: 'net-ball', quantity: 3 }] },
        },
      }),
      isKnown,
    );
    expect(config.rerollCost).toBe(100);
    expect(config.starOdds).toHaveLength(2);
    expect(config.starOdds[0]).toEqual(row(1, 9, [80, 20, 0, 0, 0]));
    expect(config.rewards[2]).toEqual({ exp: 100, items: [{ itemId: 'net-ball', quantity: 3 }] });
  });

  test('구간 1개가 1~100을 덮으면 통과한다', () => {
    expect(() => parseCatchProConfig(filled(), isKnown)).not.toThrow();
  });

  test.each([
    ['구간 빈틈', [row(1, 9), row(11, 100)]],
    ['구간 겹침', [row(1, 10), row(10, 100)]],
    ['1에서 시작 안 함', [row(2, 100)]],
    ['100에서 안 끝남', [row(1, 99)]],
    ['levelMin > levelMax', [row(1, 50), row(60, 51), row(52, 100)]],
  ])('%s면 던진다', (_, starOdds) => {
    expect(() => parseCatchProConfig(filled({ starOdds }), isKnown)).toThrow(/catch-pro/);
  });

  test('percent 합이 100이 아니면 던진다', () => {
    expect(() =>
      parseCatchProConfig(filled({ starOdds: [row(1, 100, [80, 10, 0, 0, 0])] }), isKnown),
    ).toThrow(/catch-pro/);
  });

  test('percent가 5칸이 아니면 던진다', () => {
    expect(() =>
      parseCatchProConfig(filled({ starOdds: [row(1, 100, [100, 0, 0, 0])] }), isKnown),
    ).toThrow(/catch-pro/);
  });

  test('음수 percent면 던진다', () => {
    expect(() =>
      parseCatchProConfig(filled({ starOdds: [row(1, 100, [110, -10, 0, 0, 0])] }), isKnown),
    ).toThrow(/catch-pro/);
  });

  test('없는 itemId면 던진다', () => {
    expect(() =>
      parseCatchProConfig(
        filled({
          rewards: { ...EMPTY.rewards, '2': { exp: 0, items: [{ itemId: 'nope', quantity: 1 }] } },
        }),
        isKnown,
      ),
    ).toThrow(/catch-pro/);
  });

  test('starOdds가 있는데 rerollCost가 null이면 던진다', () => {
    expect(() => parseCatchProConfig(filled({ rerollCost: null }), isKnown)).toThrow(/catch-pro/);
  });

  test('starOdds가 비어 있으면 rerollCost가 숫자여도 통과한다', () => {
    expect(() => parseCatchProConfig({ ...EMPTY, rerollCost: 100 }, isKnown)).not.toThrow();
  });

  test('rerollCost 0이면 던진다', () => {
    expect(() => parseCatchProConfig(filled({ rerollCost: 0 }), isKnown)).toThrow(/catch-pro/);
  });

  test('rerollCost가 소수면 던진다', () => {
    expect(() => parseCatchProConfig(filled({ rerollCost: 1.5 }), isKnown)).toThrow(/catch-pro/);
  });

  test('rerollCost가 상한을 넘으면 던진다', () => {
    expect(() => parseCatchProConfig(filled({ rerollCost: 1_000_000_000 }), isKnown)).toThrow(
      /catch-pro/,
    );
  });

  test('rewards에 별이 하나 빠지면 던진다', () => {
    const { '5': _removed, ...rest } = EMPTY.rewards;
    expect(() => parseCatchProConfig(filled({ rewards: rest }), isKnown)).toThrow(/catch-pro/);
  });

  test('rewards에 모르는 별이 있으면 던진다', () => {
    expect(() =>
      parseCatchProConfig(
        filled({ rewards: { ...EMPTY.rewards, '6': { exp: 0, items: [] } } }),
        isKnown,
      ),
    ).toThrow(/catch-pro/);
  });

  test('exp가 음수면 던진다', () => {
    expect(() =>
      parseCatchProConfig(
        filled({ rewards: { ...EMPTY.rewards, '1': { exp: -1, items: [] } } }),
        isKnown,
      ),
    ).toThrow(/catch-pro/);
  });
});

describe('starForTier', () => {
  test('common·uncommon은 1별, 그 위는 한 단계씩 올라 epic은 5별이다', () => {
    expect(starForTier('common')).toBe(1);
    expect(starForTier('uncommon')).toBe(1);
    expect(starForTier('rare')).toBe(2);
    expect(starForTier('super-rare')).toBe(3);
    expect(starForTier('ultra-rare')).toBe(4);
    expect(starForTier('epic')).toBe(5);
  });

  test('unique·legendary는 별이 없다', () => {
    expect(starForTier('unique')).toBeNull();
    expect(starForTier('legendary')).toBeNull();
  });
});

type MapFixture = Pick<MapData, 'id' | 'type' | 'wild'>;

const entry = (id: string, levelMin: number, levelMax: number): MapWildEntry => ({
  id,
  weight: 1,
  levelMin,
  levelMax,
});

const weatherOf = (sunny: MapWildEntry[] = []) => ({ sunny, rainy: [], stormy: [], foggy: [] });

const mapOf = (
  id: string,
  type: MapData['type'],
  wild: Partial<Record<'dawn' | 'day' | 'dusk' | 'night', MapWildEntry[]>> = {},
): MapFixture => ({
  id,
  type,
  wild: {
    max: 10,
    dawn: weatherOf(wild.dawn),
    day: weatherOf(wild.day),
    dusk: weatherOf(wild.dusk),
    night: weatherOf(wild.night),
  },
});

const TIERS: Record<string, PokemonTier> = {
  '0001': 'common',
  '0002': 'uncommon',
  '0003': 'rare',
  '0004': 'super-rare',
  '0005': 'ultra-rare',
  '0006': 'epic',
  '0007': 'unique',
  '0008': 'legendary',
  '0019_alola': 'common',
  '0585-winter': 'common',
};
const tierOf = (id: string) => TIERS[id];

describe('buildCatchProSpecies', () => {
  test('s000·사파리 아닌 맵·하이픈 폼·unique·legendary를 뺀다', () => {
    const species = buildCatchProSpecies(
      [
        mapOf('s000', 'safari', { day: [entry('0001', 1, 5)] }),
        mapOf('p001', 'plaza', { day: [entry('0002', 1, 5)] }),
        mapOf('s001', 'safari', {
          day: [
            entry('0003', 1, 5),
            entry('0585-winter', 1, 5),
            entry('0007', 1, 5),
            entry('0008', 1, 5),
            entry('0004', 1, 5),
          ],
        }),
      ],
      tierOf,
    );
    expect(species.map((s) => s.pokedexId)).toEqual(['0003', '0004']);
  });

  test('지역폼 0019_alola는 남긴다', () => {
    const species = buildCatchProSpecies(
      [mapOf('s001', 'safari', { day: [entry('0019_alola', 1, 5)] })],
      tierOf,
    );
    expect(species).toEqual([{ pokedexId: '0019_alola', star: 1, levelMax: 5 }]);
  });

  test('levelMax는 모든 출현 중 가장 큰 값이다', () => {
    const species = buildCatchProSpecies(
      [
        mapOf('s001', 'safari', { day: [entry('0001', 5, 15)] }),
        mapOf('s002', 'safari', { night: [entry('0001', 10, 20)] }),
      ],
      tierOf,
    );
    expect(species).toEqual([{ pokedexId: '0001', star: 1, levelMax: 20 }]);
  });

  test('티어를 모르는 종은 뺀다', () => {
    const species = buildCatchProSpecies(
      [mapOf('s001', 'safari', { day: [entry('9999', 1, 5), entry('0001', 1, 5)] })],
      tierOf,
    );
    expect(species.map((s) => s.pokedexId)).toEqual(['0001']);
  });

  test('티어에 맞는 별을 붙이고 pokedexId 오름차순으로 돌려준다', () => {
    const species = buildCatchProSpecies(
      [
        mapOf('s001', 'safari', {
          dawn: [entry('0006', 1, 5)],
          dusk: [entry('0002', 1, 5), entry('0003', 1, 5)],
          night: [entry('0005', 1, 5)],
        }),
      ],
      tierOf,
    );
    expect(species.map((s) => [s.pokedexId, s.star])).toEqual([
      ['0002', 1],
      ['0003', 2],
      ['0005', 4],
      ['0006', 5],
    ]);
  });
});

describe('rollStar', () => {
  test('rng 0이면 첫 0 아닌 칸, 0.999면 마지막 0 아닌 칸', () => {
    expect(rollStar([0, 50, 0, 50, 0], () => 0)).toBe(2);
    expect(rollStar([0, 50, 0, 50, 0], () => 0.999)).toBe(4);
  });

  test('칸 경계에서는 다음 칸으로 넘어간다', () => {
    expect(rollStar([50, 50, 0, 0, 0], () => 0.499)).toBe(1);
    expect(rollStar([50, 50, 0, 0, 0], () => 0.5)).toBe(2);
  });
});

const candidate = (pokedexId: string, star: CatchProSpecies['star'], levelMax: number) => ({
  pokedexId,
  star,
  levelMax,
});

const configOf = (
  starOdds: CatchProConfig['starOdds'],
  filledStars: number[] = [1, 2, 3, 4, 5],
): CatchProConfig => ({
  rerollCost: 100,
  starOdds,
  rewards: {
    1: { exp: 0, items: [] },
    2: { exp: 0, items: [] },
    3: { exp: 0, items: [] },
    4: { exp: 0, items: [] },
    5: { exp: 0, items: [] },
    ...Object.fromEntries(
      filledStars.map((star) => [star, { exp: 0, items: [{ itemId: 'net-ball', quantity: 1 }] }]),
    ),
  },
});

describe('drawCatchPro', () => {
  const ALL_ONE = configOf([row(1, 100)]);

  test('starOdds가 비면 null', () => {
    expect(
      drawCatchPro({
        config: configOf([]),
        species: [candidate('0001', 1, 5)],
        userLevel: 10,
        rng: () => 0,
      }),
    ).toBeNull();
  });

  test('Lv1이면 levelMax 16은 후보, 17은 아니다', () => {
    const pool = [candidate('0001', 1, 16), candidate('0002', 1, 17)];
    const seen = new Set<string>();
    for (const r of [0, 0.5, 0.999]) {
      const drawn = drawCatchPro({ config: ALL_ONE, species: pool, userLevel: 1, rng: () => r });
      seen.add(drawn!.pokedexId);
    }
    expect([...seen]).toEqual(['0001']);
  });

  test('뽑은 별에 후보 종이 없으면 한 단계 낮은 별', () => {
    const drawn = drawCatchPro({
      config: configOf([row(1, 100, [0, 0, 100, 0, 0])]),
      species: [candidate('0001', 1, 5), candidate('0003', 2, 5)],
      userLevel: 10,
      rng: () => 0,
    });
    expect(drawn).toEqual({ star: 2, pokedexId: '0003' });
  });

  test('뽑은 별의 보상 items가 비면 낮은 별', () => {
    const drawn = drawCatchPro({
      config: configOf([row(1, 100, [0, 0, 100, 0, 0])], [1, 2]),
      species: [candidate('0001', 1, 5), candidate('0003', 2, 5), candidate('0004', 3, 5)],
      userLevel: 10,
      rng: () => 0,
    });
    expect(drawn).toEqual({ star: 2, pokedexId: '0003' });
  });

  test('1★까지 후보가 없으면 null', () => {
    expect(
      drawCatchPro({
        config: configOf([row(1, 100, [0, 0, 100, 0, 0])]),
        species: [candidate('0004', 3, 99)],
        userLevel: 10,
        rng: () => 0,
      }),
    ).toBeNull();
  });

  test('1★ 보상 items가 비어도 낮은 별이 없으면 null', () => {
    expect(
      drawCatchPro({
        config: configOf([row(1, 100, [100, 0, 0, 0, 0])], [2]),
        species: [candidate('0001', 1, 5)],
        userLevel: 10,
        rng: () => 0,
      }),
    ).toBeNull();
  });

  test('excludePokedexId는 나오지 않고, 그 종뿐이면 낮은 별', () => {
    const config = configOf([row(1, 100, [0, 100, 0, 0, 0])]);
    const pool = [candidate('0001', 1, 5), candidate('0003', 2, 5), candidate('0013', 2, 5)];
    for (const r of [0, 0.5, 0.999]) {
      const drawn = drawCatchPro({
        config,
        species: pool,
        userLevel: 10,
        excludePokedexId: '0003',
        rng: () => r,
      });
      expect(drawn).toEqual({ star: 2, pokedexId: '0013' });
    }
    const only = drawCatchPro({
      config,
      species: [candidate('0001', 1, 5), candidate('0003', 2, 5)],
      userLevel: 10,
      excludePokedexId: '0003',
      rng: () => 0,
    });
    expect(only).toEqual({ star: 1, pokedexId: '0001' });
  });

  test('레벨에 맞는 줄을 쓴다', () => {
    const config = configOf([row(1, 9, [100, 0, 0, 0, 0]), row(10, 100, [0, 100, 0, 0, 0])]);
    const pool = [candidate('0001', 1, 5), candidate('0003', 2, 5)];
    expect(drawCatchPro({ config, species: pool, userLevel: 9, rng: () => 0 })?.star).toBe(1);
    expect(drawCatchPro({ config, species: pool, userLevel: 10, rng: () => 0 })?.star).toBe(2);
  });

  test('후보 중 rng로 균등하게 하나를 고른다', () => {
    const pool = [candidate('0001', 1, 5), candidate('0002', 1, 5), candidate('0010', 1, 5)];
    const pick = (r: number) =>
      drawCatchPro({ config: ALL_ONE, species: pool, userLevel: 10, rng: () => r })?.pokedexId;
    expect(pick(0)).toBe('0001');
    expect(pick(0.5)).toBe('0002');
    expect(pick(0.999)).toBe('0010');
  });
});

describe('pickCatchProRewardItem', () => {
  test('items가 비면 null', () => {
    expect(pickCatchProRewardItem({ exp: 10, items: [] }, () => 0)).toBeNull();
  });

  test('rng로 같은 확률 하나', () => {
    const reward = {
      exp: 0,
      items: [
        { itemId: 'net-ball', quantity: 1 },
        { itemId: 'mud', quantity: 2 },
        { itemId: 'balm', quantity: 3 },
      ],
    };
    expect(pickCatchProRewardItem(reward, () => 0.5)).toEqual({ itemId: 'mud', quantity: 2 });
  });
});

describe('catchProCompletedToday', () => {
  test('날짜가 오늘이면 count, 아니거나 null이면 0', () => {
    expect(
      catchProCompletedToday({ completedDate: '2026-11-03', completedCount: 3 }, '2026-11-03'),
    ).toBe(3);
    expect(
      catchProCompletedToday({ completedDate: '2026-11-02', completedCount: 3 }, '2026-11-03'),
    ).toBe(0);
    expect(catchProCompletedToday({ completedDate: null, completedCount: 0 }, '2026-11-03')).toBe(
      0,
    );
  });
});

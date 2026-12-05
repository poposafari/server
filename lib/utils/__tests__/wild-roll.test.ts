import { STARTER_POKEDEX_IDS, S000_STARTER_LEVEL, TimeOfDay, Weather, type MapData } from '../../types';
import { MasterData } from '../master-data';
import { buildSpawnTable, parseTierRows } from '../spawn-rule';
import { generateWildBatch } from '../wild-roll';

jest.mock('../../state', () => ({ SAFARI_WILD_TTL_MIN_SEC: 90, SAFARI_WILD_TTL_MAX_SEC: 300 }));
jest.mock('../logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

const mapOf = (id: string, biomes: string[]): MapData =>
  ({ id, type: 'safari', cost: 0, wild: { max: 5 }, biomes }) as unknown as MapData;

const table = buildSpawnTable(
  [{ id: '129', time: 'day', weather: 'sunny', biome: 'lake', minLevel: '7', maxLevel: '7' }],
  parseTierRows([{ id: 'common', weight: '1000000' }]),
  Object.values(TimeOfDay),
  Object.values(Weather),
  () => 'common',
);

beforeEach(() => {
  jest.spyOn(MasterData, 'getSpawnTable').mockReturnValue(table);
  jest.spyOn(MasterData, 'getPokemon').mockReturnValue(undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('generateWildBatch', () => {
  test('스폰 규칙에서 뽑고, 스폰된 바이옴을 야생에 붙인다', () => {
    jest.spyOn(MasterData, 'getMap').mockReturnValue(mapOf('s001', ['forest', 'lake']));
    const wilds = generateWildBatch('s001', 3, TimeOfDay.DAY, Weather.SUNNY);
    expect(wilds).toHaveLength(3);
    for (const w of wilds) {
      expect(w).toMatchObject({ pokedexId: '0129', level: 7, biome: 'lake', turn: 1 });
    }
  });

  test('후보가 없으면 빈 배열', () => {
    jest.spyOn(MasterData, 'getMap').mockReturnValue(mapOf('s001', ['forest']));
    expect(generateWildBatch('s001', 3, TimeOfDay.DAY, Weather.SUNNY)).toEqual([]);
  });

  test('s000은 스타터 고정 목록을 쓰고 바이옴은 null', () => {
    jest.spyOn(MasterData, 'getMap').mockReturnValue(mapOf('s000', []));
    const wilds = generateWildBatch('s000', 1, TimeOfDay.NIGHT, Weather.RAINY);
    expect(wilds.map((w) => w.pokedexId)).toEqual([...STARTER_POKEDEX_IDS]);
    expect(wilds.every((w) => w.level === S000_STARTER_LEVEL && w.biome === null)).toBe(true);
  });
});

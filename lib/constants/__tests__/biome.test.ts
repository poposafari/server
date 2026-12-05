import { ballCaptureMul, BALL_MUL } from '../ball';
import { isWaterBiome } from '../biome';

describe('isWaterBiome', () => {
  test.each(['lake', 'pond', 'deep-sea', 'shipwreck'])('%s 는 물 바이옴', (b) => {
    expect(isWaterBiome(b)).toBe(true);
  });

  test.each(['forest', 'beach', 'tidal-flat', null, undefined])('%s 는 물 바이옴이 아님', (b) => {
    expect(isWaterBiome(b)).toBe(false);
  });
});

describe('lure-ball', () => {
  const ctx = (biome: string | null) => ({
    pokedexId: '0129',
    level: 10,
    gender: 0,
    turn: 1,
    types: ['water', null],
    weightKg: 10,
    trainerLevel: 10,
    lead: null,
    caughtBefore: false,
    mapId: 's001',
    timeOfDay: 'day',
    moonPhase: 0,
    biome,
  });

  test('야생이 스폰된 바이옴이 물이면 배율을 준다', () => {
    expect(ballCaptureMul('lure-ball', ctx('lake'))).toBe(BALL_MUL.LURE);
  });

  test('물이 아니거나 바이옴이 없으면 1', () => {
    expect(ballCaptureMul('lure-ball', ctx('forest'))).toBe(1);
    expect(ballCaptureMul('lure-ball', ctx(null))).toBe(1);
  });
});

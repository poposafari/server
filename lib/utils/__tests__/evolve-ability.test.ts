import { rollEvolvedAbility } from '../evolve-ability';

describe('rollEvolvedAbility', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('진화체 특성 목록에서 랜덤으로 고른다', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.99);
    expect(rollEvolvedAbility('run-away', ['compound-eyes', 'tinted-lens'])).toBe('tinted-lens');

    jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(rollEvolvedAbility('run-away', ['compound-eyes', 'tinted-lens'])).toBe('compound-eyes');
  });

  test('진화 전 특성이 진화체 목록에 있어도 다시 뽑는다', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.99);
    expect(rollEvolvedAbility('chlorophyll', ['chlorophyll', 'stench'])).toBe('stench');
  });

  test('진화체 특성 목록이 비어 있으면 기존 특성을 유지한다', () => {
    expect(rollEvolvedAbility('levitate', [])).toBe('levitate');
  });

  test('진화체 마스터 데이터가 없으면 기존 특성을 유지한다', () => {
    expect(rollEvolvedAbility('levitate', undefined)).toBe('levitate');
  });
});

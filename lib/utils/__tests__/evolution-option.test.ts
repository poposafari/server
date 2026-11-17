import { findEvolutionIndex } from '../evolution-option';

describe('findEvolutionIndex', () => {
  test('같은 비용으로 갈라지는 진화에서 고른 대상의 칸을 찾는다', () => {
    const cost = ['thunder-stone', 'thunder-stone'];
    const next = ['0026', '0026_alola'];
    expect(findEvolutionIndex(cost, next, 'thunder-stone', '0026')).toBe(0);
    expect(findEvolutionIndex(cost, next, 'thunder-stone', '0026_alola')).toBe(1);
  });

  test('다른 비용으로 같은 대상에 가는 진화는 비용으로 칸을 가린다', () => {
    const cost = ['masterpiece-teacup', 'unremarkable-teacup'];
    const next = ['1013', '1013'];
    expect(findEvolutionIndex(cost, next, 'unremarkable-teacup', '1013')).toBe(1);
  });

  test('비용과 대상이 서로 다른 칸에 있으면 -1', () => {
    const cost = ['water-stone', 'thunder-stone'];
    const next = ['0134', '0135'];
    expect(findEvolutionIndex(cost, next, 'water-stone', '0135')).toBe(-1);
  });

  test('없는 비용이나 대상은 -1', () => {
    expect(findEvolutionIndex(['candy_40'], ['0139'], 'candy_999', '0139')).toBe(-1);
    expect(findEvolutionIndex(['candy_40'], ['0139'], 'candy_40', '0140')).toBe(-1);
  });
});

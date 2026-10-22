import { pickExpCandyDrop } from '../exp-candy-drop';

describe('pickExpCandyDrop', () => {
  test('common: 저레벨 XS, 고레벨 S', () => {
    expect(pickExpCandyDrop('common', 1).itemId).toBe('experience-candy-xs');
    expect(pickExpCandyDrop('common', 25).itemId).toBe('experience-candy-xs');
    expect(pickExpCandyDrop('common', 26).itemId).toBe('experience-candy-s');
    expect(pickExpCandyDrop('common', 100).itemId).toBe('experience-candy-s');
  });

  test('rare: 저레벨 S, 고레벨 M', () => {
    expect(pickExpCandyDrop('rare', 25).itemId).toBe('experience-candy-s');
    expect(pickExpCandyDrop('rare', 26).itemId).toBe('experience-candy-m');
  });

  test('epic: 저레벨 M, 고레벨 L', () => {
    expect(pickExpCandyDrop('epic', 45).itemId).toBe('experience-candy-m');
    expect(pickExpCandyDrop('epic', 46).itemId).toBe('experience-candy-l');
  });

  test('legendary: 저레벨 L, 고레벨 XL', () => {
    expect(pickExpCandyDrop('legendary', 45).itemId).toBe('experience-candy-l');
    expect(pickExpCandyDrop('legendary', 46).itemId).toBe('experience-candy-xl');
  });

  test('uncommon: common과 동일 곡선 (저레벨 XS, 고레벨 S)', () => {
    expect(pickExpCandyDrop('uncommon', 25).itemId).toBe('experience-candy-xs');
    expect(pickExpCandyDrop('uncommon', 26).itemId).toBe('experience-candy-s');
  });

  test('super-rare: rare와 동일 곡선 (저레벨 S, 고레벨 M)', () => {
    expect(pickExpCandyDrop('super-rare', 25).itemId).toBe('experience-candy-s');
    expect(pickExpCandyDrop('super-rare', 26).itemId).toBe('experience-candy-m');
  });

  test('ultra-rare: epic과 동일 곡선 (저레벨 M, 고레벨 L)', () => {
    expect(pickExpCandyDrop('ultra-rare', 45).itemId).toBe('experience-candy-m');
    expect(pickExpCandyDrop('ultra-rare', 46).itemId).toBe('experience-candy-l');
  });

  test('unique: legendary와 동일 곡선 (저레벨 L, 고레벨 XL)', () => {
    expect(pickExpCandyDrop('unique', 45).itemId).toBe('experience-candy-l');
    expect(pickExpCandyDrop('unique', 46).itemId).toBe('experience-candy-xl');
  });

  test('수량은 항상 1', () => {
    const tiers = [
      'common',
      'uncommon',
      'rare',
      'super-rare',
      'ultra-rare',
      'epic',
      'unique',
      'legendary',
    ] as const;
    for (const t of tiers) {
      for (const L of [1, 30, 50, 100]) {
        expect(pickExpCandyDrop(t, L).quantity).toBe(1);
      }
    }
  });
});

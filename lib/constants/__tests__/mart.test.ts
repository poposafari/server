import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';
import { MART_IDS, MART_ITEMS, isSoldAt } from '../mart';

const items = new Map<string, { purchasable: string }>(
  (
    parse(fs.readFileSync(path.join(__dirname, '../../master/item.csv'), 'utf-8'), {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    }) as { id: string; purchasable: string }[]
  ).map((row) => [row.id, row]),
);

describe('MART_ITEMS', () => {
  it.each(MART_IDS)('%s sells only purchasable master items', (martId) => {
    const invalid = MART_ITEMS[martId].filter((id) => items.get(id)?.purchasable !== 'TRUE');
    expect(invalid).toEqual([]);
  });

  it.each(MART_IDS)('%s has no duplicate items', (martId) => {
    const list = MART_ITEMS[martId];
    expect(new Set(list).size).toBe(list.length);
  });
});

describe('isSoldAt', () => {
  it('accepts an item listed in the mart', () => {
    expect(isSoldAt('ball', 'net-ball')).toBe(true);
  });

  it('rejects a purchasable item no mart lists', () => {
    expect(items.get('repel')?.purchasable).toBe('TRUE');
    expect(MART_IDS.some((id) => isSoldAt(id, 'repel'))).toBe(false);
  });

  it('rejects an item listed only in another mart', () => {
    expect(isSoldAt('bicycle', 'net-ball')).toBe(false);
  });
});

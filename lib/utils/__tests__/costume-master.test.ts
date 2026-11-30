import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';
import { isWearableBy, parseCostumeRows, parsePaletteRows } from '../costume-master';

const MASTER_DIR = path.join(__dirname, '../../master');

function readCsv(name: string): Record<string, string>[] {
  const content = fs.readFileSync(path.join(MASTER_DIR, name), 'utf-8').replace(/^﻿/, '');
  return parse(content, { columns: true, skip_empty_lines: true, trim: true });
}

const paletteRow = (over: Record<string, string> = {}) => ({
  id: 'color_0001',
  comment: '',
  group: 'dye',
  c1: '#FFFFFF',
  c2: '#CCCCCC',
  c3: '#888888',
  c4: '#444444',
  ...over,
});

const costumeRow = (over: Record<string, string> = {}) => ({
  id: 'top_0001',
  comment: '',
  slot: 'top',
  body: 'both',
  ramps: '1',
  covers_hair: 'FALSE',
  is_default: 'FALSE',
  default_a: 'color_0001',
  default_b: '',
  ...over,
});

const basePalette = () =>
  parsePaletteRows([paletteRow(), paletteRow({ id: 'color_0002', group: 'skin' })]);

const requiredDefaults = () => [
  costumeRow({ id: 'skin_0001', slot: 'skin', is_default: 'TRUE', default_a: 'color_0002' }),
  costumeRow({ id: 'hair_0001', slot: 'hair', is_default: 'TRUE' }),
  costumeRow({ id: 'top_0009', slot: 'top', is_default: 'TRUE' }),
  costumeRow({ id: 'bottom_0001', slot: 'bottom', is_default: 'TRUE' }),
];

describe('costume master files', () => {
  it('loads the real palette.csv and costume.csv without error', () => {
    const palette = parsePaletteRows(readCsv('palette.csv'));
    const costumes = parseCostumeRows(readCsv('costume.csv'), palette);
    expect(costumes.size).toBeGreaterThan(0);
    expect(palette.size).toBeGreaterThan(0);
  });
});

describe('parsePaletteRows', () => {
  it('upper-cases colors into a 4-step ramp', () => {
    const p = parsePaletteRows([paletteRow({ c1: '#abcdef' })]);
    expect(p.get('color_0001')?.colors).toEqual(['#ABCDEF', '#CCCCCC', '#888888', '#444444']);
  });
  it('rejects a bad hex, group or duplicate id', () => {
    expect(() => parsePaletteRows([paletteRow({ c3: 'red' })])).toThrow('#RRGGBB');
    expect(() => parsePaletteRows([paletteRow({ group: 'neon' })])).toThrow('unknown group');
    expect(() => parsePaletteRows([paletteRow(), paletteRow()])).toThrow('duplicate');
  });
});

describe('parseCostumeRows', () => {
  it('parses a valid sheet', () => {
    const c = parseCostumeRows(
      [...requiredDefaults(), costumeRow({ id: 'hat_0001', slot: 'hat', covers_hair: 'TRUE' })],
      basePalette(),
    );
    expect(c.get('hat_0001')).toMatchObject({
      slot: 'hat',
      coversHair: true,
      ramps: 1,
      defaultB: null,
    });
  });
  it('rejects an id whose prefix differs from its slot', () => {
    expect(() =>
      parseCostumeRows([...requiredDefaults(), costumeRow({ id: 'hat_0002' })], basePalette()),
    ).toThrow('prefix');
  });
  it('requires default colors to match the ramp count', () => {
    expect(() =>
      parseCostumeRows([...requiredDefaults(), costumeRow({ ramps: '2' })], basePalette()),
    ).toThrow('default_b');
    expect(() =>
      parseCostumeRows([...requiredDefaults(), costumeRow({ ramps: '0' })], basePalette()),
    ).toThrow('default_a');
  });
  it('rejects a default color from the wrong group', () => {
    expect(() =>
      parseCostumeRows(
        [...requiredDefaults(), costumeRow({ default_a: 'color_0002' })],
        basePalette(),
      ),
    ).toThrow('not in group');
  });
  it('lets only a hat cover hair', () => {
    expect(() =>
      parseCostumeRows([...requiredDefaults(), costumeRow({ covers_hair: 'TRUE' })], basePalette()),
    ).toThrow('only a hat');
  });
  it('requires a default skin, hair, top and bottom for each body', () => {
    const rows = requiredDefaults().map((r) => (r.slot === 'top' ? { ...r, body: 'm' } : r));
    expect(() => parseCostumeRows(rows, basePalette())).toThrow('no default top for body "f"');
  });
});

describe('isWearableBy', () => {
  it('matches own body, both and any', () => {
    expect(isWearableBy({ body: 'm' }, 'm')).toBe(true);
    expect(isWearableBy({ body: 'm' }, 'f')).toBe(false);
    expect(isWearableBy({ body: 'both' }, 'f')).toBe(true);
    expect(isWearableBy({ body: 'any' }, 'm')).toBe(true);
  });
});

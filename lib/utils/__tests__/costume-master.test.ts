import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';
import { PokemonGender } from '../../types/game.type';
import {
  avatarBodyOfGender,
  isWearableBy,
  parseCostumeRows,
  parsePaletteRows,
  parseVehicleRows,
  validateOwnedEquip,
  validateStationChange,
  validateSignupEquip,
} from '../costume-master';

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
  layer_up: 'default',
  layer_down: 'default',
  layer_left: 'default',
  layer_right: 'default',
  ...over,
});

const vehicleRow = (over: Record<string, string> = {}) => ({
  id: 'vehicle_0001',
  comment: '',
  layer_up: 'back',
  layer_down: 'front',
  layer_left: 'front',
  layer_right: 'front',
  frame_w: '32',
  frame_h: '32',
  scale: '1',
  offset_y: '0',
  anim_frames: '0',
  anim_fps: '0',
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
  it('loads the real palette.csv, costume.csv and vehicle.csv without error', () => {
    const palette = parsePaletteRows(readCsv('palette.csv'));
    const costumes = parseCostumeRows(readCsv('costume.csv'), palette);
    expect(costumes.size).toBeGreaterThan(0);
    expect(palette.size).toBeGreaterThan(0);
    expect(parseVehicleRows(readCsv('vehicle.csv')).size).toBeGreaterThan(0);
  });

  it('has the costume expansion rows', () => {
    const palette = parsePaletteRows(readCsv('palette.csv'));
    const all = Array.from(parseCostumeRows(readCsv('costume.csv'), palette).values());
    const firstDefaults = new Set([
      'skin_0001',
      'hair_0001',
      'hair_0002',
      'hair_0003',
      'hair_0004',
      'hair_0005',
      'top_0001',
      'top_0002',
      'bottom_0001',
      'bottom_0002',
      'bag_0001',
      'bag_0002',
    ]);
    expect(all).toHaveLength(71);
    expect(all.filter((c) => c.price === 1000)).toHaveLength(36);
    expect(all.filter((c) => c.isDefault && !firstDefaults.has(c.id))).toHaveLength(22);
    const accs = all.filter((c) => c.slot === 'acc');
    expect(accs).toHaveLength(10);
    expect(accs.every((c) => !c.coversHair)).toBe(true);
    ['hair_0011', 'hair_0017'].forEach((id) => {
      expect(all.find((c) => c.id === id)).toMatchObject({
        ramps: 0,
        defaultA: null,
        defaultB: null,
        isDefault: true,
      });
    });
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
  it('reads an optional positive integer price, never on a default costume', () => {
    const c = parseCostumeRows(
      [...requiredDefaults(), costumeRow({ id: 'hat_0001', slot: 'hat', price: '500' })],
      basePalette(),
    );
    expect(c.get('hat_0001')?.price).toBe(500);
    expect(c.get('skin_0001')?.price).toBeNull();
    const withHat =
      (price: string, isDefault = 'FALSE') =>
      () =>
        parseCostumeRows(
          [
            ...requiredDefaults(),
            costumeRow({ id: 'hat_0001', slot: 'hat', price, is_default: isDefault }),
          ],
          basePalette(),
        );
    expect(withHat('0')).toThrow('price must be > 0');
    expect(withHat('1.5')).toThrow('price must be an integer');
    expect(withHat('abc')).toThrow('price must be a number');
    expect(withHat('100', 'TRUE')).toThrow('default costume cannot have a price');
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
    expect(() =>
      parseCostumeRows(
        [
          ...requiredDefaults(),
          costumeRow({ id: 'acc_0001', slot: 'acc', body: 'm', covers_hair: 'TRUE' }),
        ],
        basePalette(),
      ),
    ).toThrow('only a hat');
  });
  it('accepts an acc row and checks its id prefix', () => {
    const c = parseCostumeRows(
      [...requiredDefaults(), costumeRow({ id: 'acc_0001', slot: 'acc', body: 'm' })],
      basePalette(),
    );
    expect(c.get('acc_0001')).toMatchObject({ slot: 'acc', body: 'm', ramps: 1 });
    expect(() =>
      parseCostumeRows(
        [...requiredDefaults(), costumeRow({ id: 'acc_0001', slot: 'hat' })],
        basePalette(),
      ),
    ).toThrow('id prefix');
  });
  it('requires a default skin, hair, top and bottom for each body', () => {
    const rows = requiredDefaults().map((r) => (r.slot === 'top' ? { ...r, body: 'm' } : r));
    expect(() => parseCostumeRows(rows, basePalette())).toThrow('no default top for body "f"');
  });
  it('reads the four direction layers', () => {
    const c = parseCostumeRows(
      [...requiredDefaults(), costumeRow({ id: 'bag_0001', slot: 'bag', layer_down: 'back' })],
      basePalette(),
    );
    expect(c.get('bag_0001')?.layers).toEqual({
      up: 'default',
      down: 'back',
      left: 'default',
      right: 'default',
    });
  });
  it('rejects an unknown or missing layer value', () => {
    expect(() =>
      parseCostumeRows([...requiredDefaults(), costumeRow({ layer_up: 'top' })], basePalette()),
    ).toThrow('layer_up');
    expect(() =>
      parseCostumeRows([...requiredDefaults(), costumeRow({ layer_left: '' })], basePalette()),
    ).toThrow('layer_left');
  });
});

describe('parseVehicleRows', () => {
  it('parses a valid sheet', () => {
    expect(parseVehicleRows([vehicleRow()]).get('vehicle_0001')?.layers).toEqual({
      up: 'back',
      down: 'front',
      left: 'front',
      right: 'front',
    });
  });
  it('rejects a bad id, a duplicate id or a costume-only layer value', () => {
    expect(() => parseVehicleRows([vehicleRow({ id: 'bike_0001' })])).toThrow('vehicle_0001');
    expect(() => parseVehicleRows([vehicleRow(), vehicleRow()])).toThrow('duplicate');
    expect(() => parseVehicleRows([vehicleRow({ layer_down: 'default' })])).toThrow('layer_down');
  });
  it('parses frame size, scale, offset and its own animation', () => {
    const v = parseVehicleRows([
      vehicleRow({
        frame_w: '64',
        frame_h: '64',
        scale: '0.5',
        offset_y: '6.5',
        anim_frames: '4',
        anim_fps: '8',
      }),
    ]).get('vehicle_0001');
    expect(v).toMatchObject({
      frameWidth: 64,
      frameHeight: 64,
      scale: 0.5,
      offsetY: 6.5,
      animFrames: 4,
      animFps: 8,
    });
  });
  it('rejects bad frame size, scale or animation values', () => {
    expect(() => parseVehicleRows([vehicleRow({ frame_w: '' })])).toThrow('frame_w');
    expect(() => parseVehicleRows([vehicleRow({ frame_h: '0' })])).toThrow('frame_h');
    expect(() => parseVehicleRows([vehicleRow({ frame_w: '1.5' })])).toThrow('frame_w');
    expect(() => parseVehicleRows([vehicleRow({ scale: '0' })])).toThrow('scale');
    expect(() => parseVehicleRows([vehicleRow({ offset_y: 'x' })])).toThrow('offset_y');
    expect(() => parseVehicleRows([vehicleRow({ anim_frames: '-1' })])).toThrow('anim_frames');
    expect(() => parseVehicleRows([vehicleRow({ anim_frames: '4' })])).toThrow('anim_fps');
  });
});

describe('avatarBodyOfGender', () => {
  it('maps a female profile to f and everything else to m', () => {
    expect(avatarBodyOfGender(PokemonGender.FEMALE)).toBe('f');
    expect(avatarBodyOfGender(PokemonGender.MALE)).toBe('m');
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

describe('validateSignupEquip', () => {
  const palette = basePalette();
  const costumes = parseCostumeRows(
    [
      ...requiredDefaults(),
      costumeRow({ id: 'top_0002', slot: 'top', is_default: 'TRUE', body: 'm' }),
      costumeRow({ id: 'top_0003', slot: 'top' }),
      costumeRow({
        id: 'bag_0001',
        slot: 'bag',
        is_default: 'TRUE',
        ramps: '2',
        default_b: 'color_0001',
      }),
      costumeRow({ id: 'acc_0001', slot: 'acc', is_default: 'TRUE' }),
      costumeRow({ id: 'acc_0003', slot: 'acc' }),
    ],
    palette,
  );
  const lookup = {
    getCostume: (id: string) => costumes.get(id),
    getPaletteColor: (id: string) => palette.get(id),
  };
  const item = (costumeId: string, colorA: string | null = 'color_0001', colorB = null) => ({
    costumeId,
    colorA,
    colorB: colorB as string | null,
  });
  const valid = () => ({
    skin: item('skin_0001', 'color_0002'),
    hair: item('hair_0001'),
    top: item('top_0009'),
    bottom: item('bottom_0001'),
  });

  it('accepts the four required slots and an optional bag', () => {
    expect(validateSignupEquip(lookup, valid(), 'f')).toBeNull();
    expect(
      validateSignupEquip(
        lookup,
        { ...valid(), bag: { costumeId: 'bag_0001', colorA: 'color_0001', colorB: 'color_0001' } },
        'f',
      ),
    ).toBeNull();
  });
  it('accepts a default acc and rejects a sold acc', () => {
    expect(validateSignupEquip(lookup, { ...valid(), acc: item('acc_0001') }, 'm')).toBeNull();
    expect(validateSignupEquip(lookup, { ...valid(), acc: item('acc_0003') }, 'm')).toBe(
      'acc: "acc_0003" is not a default costume',
    );
  });
  it('requires skin, hair, top and bottom', () => {
    const { bottom: _bottom, ...rest } = valid();
    expect(validateSignupEquip(lookup, rest, 'm')).toBe('bottom is required');
  });
  it('rejects unknown, wrong-slot, non-default and wrong-body costumes', () => {
    expect(validateSignupEquip(lookup, { ...valid(), top: item('top_9999') }, 'm')).toContain(
      'unknown costume',
    );
    expect(validateSignupEquip(lookup, { ...valid(), top: item('hair_0001') }, 'm')).toContain(
      'is a hair',
    );
    expect(validateSignupEquip(lookup, { ...valid(), top: item('top_0003') }, 'm')).toContain(
      'not a default',
    );
    expect(validateSignupEquip(lookup, { ...valid(), top: item('top_0002') }, 'f')).toContain(
      'does not fit',
    );
  });
  it('checks color count and group against ramps', () => {
    expect(validateSignupEquip(lookup, { ...valid(), top: item('top_0009', null) }, 'm')).toBe(
      'top.colorA is required',
    );
    expect(
      validateSignupEquip(
        lookup,
        { ...valid(), top: { costumeId: 'top_0009', colorA: 'color_0001', colorB: 'color_0001' } },
        'm',
      ),
    ).toBe('top.colorB must be empty');
    expect(
      validateSignupEquip(lookup, { ...valid(), skin: item('skin_0001', 'color_0001') }, 'm'),
    ).toBe('skin.colorA wrong color group');
    expect(
      validateSignupEquip(lookup, { ...valid(), hair: item('hair_0001', 'color_9999') }, 'm'),
    ).toContain('unknown color');
    expect(
      validateSignupEquip(
        lookup,
        { ...valid(), bag: { costumeId: 'bag_0001', colorA: 'color_0001', colorB: null } },
        'm',
      ),
    ).toBe('bag.colorB is required');
  });
});

describe('validateOwnedEquip', () => {
  const palette = basePalette();
  const costumes = parseCostumeRows(
    [
      ...requiredDefaults(),
      costumeRow({ id: 'top_0003', slot: 'top' }),
      costumeRow({ id: 'hat_0001', slot: 'hat', covers_hair: 'TRUE', body: 'm' }),
    ],
    palette,
  );
  const lookup = {
    getCostume: (id: string) => costumes.get(id),
    getPaletteColor: (id: string) => palette.get(id),
  };
  const item = (costumeId: string, colorA = 'color_0001') => ({
    costumeId,
    colorA,
    colorB: null,
  });
  const base = () => ({
    skin: item('skin_0001', 'color_0002'),
    hair: item('hair_0001'),
    top: item('top_0009'),
    bottom: item('bottom_0001'),
  });

  it('accepts default costumes without ownership rows', () => {
    expect(validateOwnedEquip(lookup, base(), 'm', new Set())).toBeNull();
  });
  it('accepts an owned non-default costume and rejects an unowned one', () => {
    const equip = { ...base(), top: item('top_0003'), hat: item('hat_0001') };
    expect(validateOwnedEquip(lookup, equip, 'm', new Set(['top_0003', 'hat_0001']))).toBeNull();
    expect(validateOwnedEquip(lookup, equip, 'm', new Set(['top_0003']))).toBe(
      'hat: "hat_0001" is not owned',
    );
  });
  it('still checks body and colors for owned costumes', () => {
    const owned = new Set(['hat_0001']);
    expect(validateOwnedEquip(lookup, { ...base(), hat: item('hat_0001') }, 'f', owned)).toContain(
      'does not fit',
    );
    expect(
      validateOwnedEquip(lookup, { ...base(), hat: item('hat_0001', 'color_0002') }, 'm', owned),
    ).toBe('hat.colorA wrong color group');
  });
});

describe('validateStationChange', () => {
  const item = (costumeId: string, colorA = 'color_0001', colorB: string | null = null) => ({
    costumeId,
    colorA,
    colorB,
  });
  const current = () => ({
    skin: item('skin_0001', 'color_0002'),
    hair: item('hair_0001'),
    top: item('top_0001', 'color_0003', 'color_0004'),
    bottom: item('bottom_0001'),
  });

  it('lets the boutique change clothes and add a hat', () => {
    const next = { ...current(), top: item('top_0001', 'color_0005', 'color_0004') };
    expect(
      validateStationChange('boutique', current(), { ...next, hat: item('hat_0001') }),
    ).toBeNull();
  });

  it('lets the salon change hair and skin', () => {
    const next = { ...current(), hair: item('hair_0002'), skin: item('skin_0001', 'color_0003') };
    expect(validateStationChange('salon', current(), next)).toBeNull();
  });

  it('rejects hair changes at the boutique', () => {
    const next = { ...current(), hair: item('hair_0001', 'color_0009') };
    expect(validateStationChange('boutique', current(), next)).toBe(
      'hair cannot be changed at boutique',
    );
  });

  it('rejects clothes changes at the salon, including taking off a bag', () => {
    const withBag = { ...current(), bag: item('bag_0001', 'color_0001', 'color_0002') };
    expect(validateStationChange('salon', withBag, current())).toBe(
      'bag cannot be changed at salon',
    );
  });

  it('lets the boutique add, change and take off an acc', () => {
    const withAcc = { ...current(), acc: item('acc_0001') };
    expect(validateStationChange('boutique', current(), withAcc)).toBeNull();
    expect(
      validateStationChange('boutique', withAcc, { ...current(), acc: item('acc_0002') }),
    ).toBeNull();
    expect(validateStationChange('boutique', withAcc, current())).toBeNull();
  });

  it('rejects acc changes at the salon, including taking it off', () => {
    const withAcc = { ...current(), acc: item('acc_0001') };
    expect(validateStationChange('salon', withAcc, { ...current(), acc: item('acc_0002') })).toBe(
      'acc cannot be changed at salon',
    );
    expect(validateStationChange('salon', withAcc, current())).toBe(
      'acc cannot be changed at salon',
    );
  });

  it('treats a missing colorB like null', () => {
    const { bottom, ...rest } = current();
    const next = { ...rest, bottom: { costumeId: bottom.costumeId, colorA: bottom.colorA } };
    expect(validateStationChange('salon', current(), next as never)).toBeNull();
  });
});

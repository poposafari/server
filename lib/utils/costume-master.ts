import {
  AVATAR_DIRECTIONS,
  AvatarBody,
  AvatarDirection,
  COSTUME_BODIES,
  COSTUME_LAYER_ZONES,
  COSTUME_SLOTS,
  CostumeBody,
  CostumeData,
  CostumeSlot,
  EquipSlotData,
  EquipStation,
  PALETTE_GROUPS,
  PaletteData,
  PaletteGroup,
  PokemonGender,
  STATION_SLOTS,
  UserEquipData,
  VEHICLE_LAYER_ZONES,
  VehicleData,
} from '../types/game.type';

type Row = Record<string, string>;

const COSTUME_ID = /^(skin|hair|top|bottom|bag|acc|hat)_\d{4}$/;
const COLOR_ID = /^color_\d{4}$/;
const VEHICLE_ID = /^vehicle_\d{4}$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;
export const REQUIRED_DEFAULT_SLOTS: CostumeSlot[] = ['skin', 'hair', 'top', 'bottom'];

function fail(file: string, id: string, reason: string): never {
  throw new Error(`[${file}] ${id || '(empty id)'}: ${reason}`);
}

function strictBool(file: string, id: string, col: string, v: string): boolean {
  if (v !== 'TRUE' && v !== 'FALSE') fail(file, id, `${col} must be TRUE or FALSE, got "${v}"`);
  return v === 'TRUE';
}

function parseLayers<Z extends string>(
  file: string,
  id: string,
  r: Row,
  zones: readonly Z[],
): Record<AvatarDirection, Z> {
  return AVATAR_DIRECTIONS.reduce(
    (acc, dir) => {
      const v = r[`layer_${dir}`];
      if (!(zones as readonly string[]).includes(v)) {
        fail(file, id, `layer_${dir} must be one of ${zones.join('/')}, got "${v}"`);
      }
      acc[dir] = v as Z;
      return acc;
    },
    {} as Record<AvatarDirection, Z>,
  );
}

function parseNumber(
  file: string,
  id: string,
  r: Row,
  col: string,
  rule: { integer?: boolean; min?: number; positive?: boolean },
): number {
  const raw = (r[col] ?? '').trim();
  const v = Number(raw);
  if (raw === '' || !Number.isFinite(v)) fail(file, id, `${col} must be a number, got "${raw}"`);
  if (rule.integer && !Number.isInteger(v))
    fail(file, id, `${col} must be an integer, got "${raw}"`);
  if (rule.min !== undefined && v < rule.min) fail(file, id, `${col} must be >= ${rule.min}`);
  if (rule.positive && v <= 0) fail(file, id, `${col} must be > 0`);
  return v;
}

export function paletteGroupOf(slot: CostumeSlot): PaletteGroup {
  return slot === 'skin' ? 'skin' : 'dye';
}

export function avatarBodyOfGender(gender: number): AvatarBody {
  return gender === PokemonGender.FEMALE ? 'f' : 'm';
}

export function isWearableBy(costume: Pick<CostumeData, 'body'>, body: AvatarBody): boolean {
  return costume.body === body || costume.body === 'both' || costume.body === 'any';
}

export function parsePaletteRows(rows: Row[]): Map<string, PaletteData> {
  const file = 'palette.csv';
  const out = new Map<string, PaletteData>();
  rows.forEach((r) => {
    const id = r.id ?? '';
    if (!COLOR_ID.test(id)) fail(file, id, 'id must look like color_0001');
    if (out.has(id)) fail(file, id, 'duplicate id');
    if (!(PALETTE_GROUPS as readonly string[]).includes(r.group)) {
      fail(file, id, `unknown group "${r.group}"`);
    }
    const colors = [r.c1, r.c2, r.c3, r.c4];
    if (!colors.every((c) => HEX.test(c ?? ''))) fail(file, id, 'c1..c4 must be #RRGGBB');
    out.set(id, {
      id,
      comment: r.comment ?? '',
      group: r.group as PaletteGroup,
      colors: colors.map((c) => c.toUpperCase()) as PaletteData['colors'],
    });
  });
  return out;
}

export function parseCostumeRows(
  rows: Row[],
  palette: Map<string, PaletteData>,
): Map<string, CostumeData> {
  const file = 'costume.csv';
  const out = new Map<string, CostumeData>();
  rows.forEach((r) => {
    const id = r.id ?? '';
    if (!COSTUME_ID.test(id)) fail(file, id, 'id must look like top_0001');
    if (out.has(id)) fail(file, id, 'duplicate id');

    const slot = r.slot as CostumeSlot;
    if (!(COSTUME_SLOTS as readonly string[]).includes(slot))
      fail(file, id, `unknown slot "${r.slot}"`);
    if (!id.startsWith(`${slot}_`)) fail(file, id, `id prefix does not match slot "${slot}"`);

    const body = r.body as CostumeBody;
    if (!(COSTUME_BODIES as readonly string[]).includes(body))
      fail(file, id, `unknown body "${r.body}"`);

    const ramps = Number(r.ramps);
    if (ramps !== 0 && ramps !== 1 && ramps !== 2) fail(file, id, `ramps must be 0, 1 or 2`);

    const coversHair = strictBool(file, id, 'covers_hair', r.covers_hair);
    if (coversHair && slot !== 'hat') fail(file, id, 'only a hat can cover hair');
    const isDefault = strictBool(file, id, 'is_default', r.is_default);
    const price =
      (r.price ?? '').trim() === ''
        ? null
        : parseNumber(file, id, r, 'price', { integer: true, positive: true });
    if (isDefault && price !== null) fail(file, id, 'a default costume cannot have a price');

    const defaultA = r.default_a ? r.default_a : null;
    const defaultB = r.default_b ? r.default_b : null;
    if (ramps >= 1 !== (defaultA !== null))
      fail(file, id, 'default_a must be set exactly when ramps >= 1');
    if ((ramps === 2) !== (defaultB !== null))
      fail(file, id, 'default_b must be set exactly when ramps = 2');

    const group = paletteGroupOf(slot);
    [defaultA, defaultB]
      .filter((colorId): colorId is string => colorId !== null)
      .forEach((colorId) => {
        const color = palette.get(colorId);
        if (!color) fail(file, id, `unknown color "${colorId}"`);
        if (color.group !== group) fail(file, id, `color "${colorId}" is not in group "${group}"`);
      });

    out.set(id, {
      id,
      comment: r.comment ?? '',
      slot,
      body,
      ramps,
      coversHair,
      isDefault,
      price,
      defaultA,
      defaultB,
      layers: parseLayers(file, id, r, COSTUME_LAYER_ZONES),
    });
  });

  const all = Array.from(out.values());
  (['m', 'f'] as const).forEach((avatarBody) => {
    REQUIRED_DEFAULT_SLOTS.forEach((slot) => {
      const found = all.some((c) => c.slot === slot && c.isDefault && isWearableBy(c, avatarBody));
      if (!found) fail(file, slot, `no default ${slot} for body "${avatarBody}"`);
    });
  });
  return out;
}

export function parseVehicleRows(rows: Row[]): Map<string, VehicleData> {
  const file = 'vehicle.csv';
  const out = new Map<string, VehicleData>();
  rows.forEach((r) => {
    const id = r.id ?? '';
    if (!VEHICLE_ID.test(id)) fail(file, id, 'id must look like vehicle_0001');
    if (out.has(id)) fail(file, id, 'duplicate id');
    const animFrames = parseNumber(file, id, r, 'anim_frames', { integer: true, min: 0 });
    const animFps = parseNumber(file, id, r, 'anim_fps', { integer: true, min: 0 });
    if (animFrames > 0 && animFps === 0)
      fail(file, id, 'anim_fps must be > 0 when anim_frames > 0');
    out.set(id, {
      id,
      comment: r.comment ?? '',
      layers: parseLayers(file, id, r, VEHICLE_LAYER_ZONES),
      frameWidth: parseNumber(file, id, r, 'frame_w', { integer: true, min: 1 }),
      frameHeight: parseNumber(file, id, r, 'frame_h', { integer: true, min: 1 }),
      scale: parseNumber(file, id, r, 'scale', { positive: true }),
      offsetY: parseNumber(file, id, r, 'offset_y', {}),
      animFrames,
      animFps,
    });
  });
  return out;
}

export interface CostumeLookup {
  getCostume(id: string): CostumeData | undefined;
  getPaletteColor(id: string): PaletteData | undefined;
}

function checkColor(
  lookup: CostumeLookup,
  slot: CostumeSlot,
  label: string,
  colorId: string | null,
  needed: boolean,
): string | null {
  if (!needed) return colorId === null ? null : `${slot}.${label} must be empty`;
  if (colorId === null) return `${slot}.${label} is required`;
  const color = lookup.getPaletteColor(colorId);
  if (!color) return `${slot}.${label} unknown color "${colorId}"`;
  if (color.group !== paletteGroupOf(slot)) return `${slot}.${label} wrong color group`;
  return null;
}

type Availability = (costume: CostumeData) => string | null;

function checkSlot(
  lookup: CostumeLookup,
  slot: CostumeSlot,
  item: EquipSlotData,
  body: AvatarBody,
  available: Availability,
): string | null {
  const costume = lookup.getCostume(item.costumeId);
  if (!costume) return `${slot}: unknown costume "${item.costumeId}"`;
  if (costume.slot !== slot) return `${slot}: "${item.costumeId}" is a ${costume.slot}`;
  const unavailable = available(costume);
  if (unavailable) return `${slot}: "${item.costumeId}" ${unavailable}`;
  if (!isWearableBy(costume, body)) return `${slot}: "${item.costumeId}" does not fit body ${body}`;
  return (
    checkColor(lookup, slot, 'colorA', item.colorA, costume.ramps >= 1) ??
    checkColor(lookup, slot, 'colorB', item.colorB, costume.ramps === 2)
  );
}

function validateEquip(
  lookup: CostumeLookup,
  equip: UserEquipData,
  body: AvatarBody,
  available: Availability,
): string | null {
  const missing = REQUIRED_DEFAULT_SLOTS.find((slot) => !equip[slot]);
  if (missing) return `${missing} is required`;
  return COSTUME_SLOTS.reduce<string | null>((error, slot) => {
    const item = equip[slot];
    return error ?? (item ? checkSlot(lookup, slot, item, body, available) : null);
  }, null);
}

export function validateSignupEquip(
  lookup: CostumeLookup,
  equip: UserEquipData,
  body: AvatarBody,
): string | null {
  return validateEquip(lookup, equip, body, (costume) =>
    costume.isDefault ? null : 'is not a default costume',
  );
}

export function validateOwnedEquip(
  lookup: CostumeLookup,
  equip: UserEquipData,
  body: AvatarBody,
  owned: ReadonlySet<string>,
): string | null {
  return validateEquip(lookup, equip, body, (costume) =>
    costume.isDefault || owned.has(costume.id) ? null : 'is not owned',
  );
}

function sameSlot(a: EquipSlotData | undefined, b: EquipSlotData | undefined): boolean {
  if (!a || !b) return !a && !b;
  return (
    a.costumeId === b.costumeId &&
    (a.colorA ?? null) === (b.colorA ?? null) &&
    (a.colorB ?? null) === (b.colorB ?? null)
  );
}

export function validateStationChange(
  station: EquipStation,
  current: UserEquipData,
  next: UserEquipData,
): string | null {
  const allowed = STATION_SLOTS[station];
  const locked = COSTUME_SLOTS.find(
    (slot) => !allowed.includes(slot) && !sameSlot(current[slot], next[slot]),
  );
  return locked ? `${locked} cannot be changed at ${station}` : null;
}

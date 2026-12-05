export const ANY_BIOME = '*';

export interface SpawnRuleRow {
  id: string;
  time: string;
  weather: string;
  biome: string;
  minLevel: string;
  maxLevel: string;
}

export interface TierRow {
  id: string;
  weight: string;
}

export interface SpawnCandidate {
  pokedexId: string;
  minLevel: number;
  maxLevel: number;
}

export interface TierWeight {
  tier: string;
  weight: number;
}

export interface SpawnTable {
  tiers: TierWeight[];
  byKey: Map<string, Map<string, SpawnCandidate[]>>;
}

export interface SpawnPick extends SpawnCandidate {
  biome: string;
}

export const TIER_WEIGHT_TOTAL = 1_000_000;

export function normalizePokedexId(raw: string): string {
  const s = raw.trim();
  return /^\d+$/.test(s) ? s.padStart(4, '0') : s;
}

function spawnKey(time: string, weather: string, biome: string): string {
  return `${time}|${weather}|${biome}`;
}

function expandField(
  value: string,
  allowed: readonly string[] | null,
  field: string,
  line: number,
): string[] {
  const s = value.trim();
  if (s === '*') return allowed ? [...allowed] : [ANY_BIOME];
  const parts = s.split('|').map((p) => p.trim());
  if (parts.some((p) => p === '')) {
    throw new Error(`spawn.csv line ${line}: empty ${field} in "${value}"`);
  }
  if (new Set(parts).size !== parts.length) {
    throw new Error(`spawn.csv line ${line}: duplicated ${field} in "${value}"`);
  }
  if (allowed) {
    const bad = parts.filter((p) => !allowed.includes(p));
    if (bad.length > 0) {
      throw new Error(`spawn.csv line ${line}: unknown ${field} ${bad.join(', ')}`);
    }
  }
  return parts;
}

function parseLevel(value: string, field: string, line: number): number {
  const s = value.trim();
  const n = Number(s);
  if (!/^\d+$/.test(s) || n < 1 || n > 100) {
    throw new Error(`spawn.csv line ${line}: invalid ${field} "${value}"`);
  }
  return n;
}

export function parseTierRows(rows: TierRow[]): TierWeight[] {
  const tiers = rows.map((r, i) => {
    const weight = Number(r.weight);
    if (!r.id || !Number.isInteger(weight) || weight < 0) {
      throw new Error(`tier.csv line ${i + 2}: invalid row ${r.id},${r.weight}`);
    }
    return { tier: r.id, weight };
  });
  if (new Set(tiers.map((t) => t.tier)).size !== tiers.length) {
    throw new Error('tier.csv: duplicated tier');
  }
  const total = tiers.reduce((s, t) => s + t.weight, 0);
  if (total !== TIER_WEIGHT_TOTAL) {
    throw new Error(`tier.csv: weights sum to ${total}, expected ${TIER_WEIGHT_TOTAL}`);
  }
  return tiers;
}

export function buildSpawnTable(
  rows: SpawnRuleRow[],
  tiers: TierWeight[],
  times: readonly string[],
  weathers: readonly string[],
  getTier: (pokedexId: string) => string | undefined,
): SpawnTable {
  const tierNames = new Set(tiers.map((t) => t.tier));
  const byKey: SpawnTable['byKey'] = new Map();
  const seen = new Map<string, Set<string>>();

  rows.forEach((row, i) => {
    const line = i + 2;
    const pokedexId = normalizePokedexId(row.id);
    const tier = getTier(pokedexId);
    if (tier === undefined) {
      throw new Error(`spawn.csv line ${line}: unknown pokemon ${row.id}`);
    }
    if (!tierNames.has(tier)) {
      throw new Error(
        `spawn.csv line ${line}: pokemon ${row.id} has tier ${tier} missing in tier.csv`,
      );
    }
    const minLevel = parseLevel(row.minLevel, 'minLevel', line);
    const maxLevel = parseLevel(row.maxLevel, 'maxLevel', line);
    if (minLevel > maxLevel) {
      throw new Error(`spawn.csv line ${line}: minLevel ${minLevel} > maxLevel ${maxLevel}`);
    }

    const ts = expandField(row.time, times, 'time', line);
    const ws = expandField(row.weather, weathers, 'weather', line);
    const bs = expandField(row.biome, null, 'biome', line);

    for (const t of ts) {
      for (const w of ws) {
        const seenKey = `${t}|${w}|${pokedexId}`;
        const used = seen.get(seenKey) ?? new Set<string>();
        for (const b of bs) {
          const clash = used.has(b) || (b === ANY_BIOME ? used.size > 0 : used.has(ANY_BIOME));
          if (clash) {
            throw new Error(
              `spawn.csv line ${line}: pokemon ${row.id} already spawns at ${t}/${w}/${b}`,
            );
          }
          used.add(b);
          const key = spawnKey(t, w, b);
          const byTier = byKey.get(key) ?? new Map<string, SpawnCandidate[]>();
          const list = byTier.get(tier) ?? [];
          list.push({ pokedexId, minLevel, maxLevel });
          byTier.set(tier, list);
          byKey.set(key, byTier);
        }
        seen.set(seenKey, used);
      }
    }
  });

  return { tiers, byKey };
}

export function listSpawnCandidates(
  table: SpawnTable,
  biomes?: ReadonlySet<string>,
): SpawnCandidate[] {
  const result: SpawnCandidate[] = [];
  for (const [key, byTier] of table.byKey) {
    if (biomes && !biomes.has(key.split('|')[2])) continue;
    for (const list of byTier.values()) result.push(...list);
  }
  return result;
}

function candidatesFor(
  table: SpawnTable,
  time: string,
  weather: string,
  biome: string,
  tier: string,
): SpawnCandidate[] {
  const own = table.byKey.get(spawnKey(time, weather, biome))?.get(tier) ?? [];
  const any = table.byKey.get(spawnKey(time, weather, ANY_BIOME))?.get(tier) ?? [];
  return any.length === 0 ? own : own.concat(any);
}

function hasAnyCandidate(table: SpawnTable, time: string, weather: string, biome: string): boolean {
  return table.tiers.some((t) => candidatesFor(table, time, weather, biome, t.tier).length > 0);
}

function rollTierIndex(tiers: TierWeight[], rand: () => number): number {
  let r = Math.floor(rand() * TIER_WEIGHT_TOTAL);
  for (let i = 0; i < tiers.length; i++) {
    r -= tiers[i].weight;
    if (r < 0) return i;
  }
  return 0;
}

function pick<T>(arr: T[], rand: () => number): T {
  return arr[Math.floor(rand() * arr.length)];
}

export function rollSpawn(
  table: SpawnTable,
  biomes: readonly string[],
  time: string,
  weather: string,
  rand: () => number = Math.random,
): SpawnPick | null {
  const open = biomes.filter((b) => hasAnyCandidate(table, time, weather, b));
  if (open.length === 0) return null;
  const biome = pick(open, rand);

  for (let i = rollTierIndex(table.tiers, rand); i >= 0; i--) {
    const list = candidatesFor(table, time, weather, biome, table.tiers[i].tier);
    if (list.length > 0) return { ...pick(list, rand), biome };
  }
  return null;
}

import { MasterData } from '../utils/master-data';

export const POKEDEX_LAST_NUMBER = 1025;

export const POKEDEX_GEN_RANGES = [
  { scope: 'gen1', from: 1, to: 151 },
  { scope: 'gen2', from: 152, to: 251 },
  { scope: 'gen3', from: 252, to: 386 },
  { scope: 'gen4', from: 387, to: 493 },
  { scope: 'gen5', from: 494, to: 649 },
  { scope: 'gen6', from: 650, to: 721 },
  { scope: 'gen7', from: 722, to: 809 },
  { scope: 'gen8', from: 810, to: 905 },
  { scope: 'gen9', from: 906, to: POKEDEX_LAST_NUMBER },
] as const;

export type PokedexGenScope = (typeof POKEDEX_GEN_RANGES)[number]['scope'];
export type PokedexScope = 'all' | PokedexGenScope;
export type PokedexScopeCounts = Record<PokedexScope, number>;

export const EXCLUDE_POKEMON_KEYS: ReadonlySet<string> = new Set([
  '0003-gmax',
  '0006-gmax',
  '0009-gmax',
  '0012-gmax',
  '0025-rock-star',
  '0025-belle',
  '0025-pop-star',
  '0025-phd',
  '0025-libre',
  '0025-cosplay',
  '0025-original-cap',
  '0025-hoenn-cap',
  '0025-sinnoh-cap',
  '0025-unova-cap',
  '0025-kalos-cap',
  '0025_alola-cap',
  '0025-partner-cap',
  '0025-starter',
  '0025-world-cap',
  '0025-gmax',
  '0026-mega-x',
  '0026-mega-y',
  '0036-mega',
  '0052-gmax',
  '0068-gmax',
  '0071-mega',
  '0094-gmax',
  '0099-gmax',
  '0121-mega',
  '0154-mega',
  '0160-mega',
  '0131-gmax',
  '0133-starter',
  '0133-gmax',
  '0143-gmax',
  '0149-mega',
  '0227-mega',
  '0310-mega',
  '0398-mega',
  '0448-mega-z',
  '0478-mega',
  '0485-mega',
  '0500-mega',
  '0530-mega',
  '0545-mega',
  '0569-gmax',
  '0560-mega',
  '0604-mega',
  '0609-mega',
  '0623-mega',
  '0652-mega',
  '0655-mega',
  '0668-mega',
  '0670-eternal',
  '0687-mega',
  '0689-mega',
  '0691-mega',
  '0701-mega',
  '0658-battle-bond',
  '0658-mega',
  '0670-mega',
  '0678-mega',
  '0710-small',
  '0710-large',
  '0710-super',
  '0711-small',
  '0711-large',
  '0711-super',
  '0718-mega',
  '0768-mega',
  '0780-mega',
  '0807-mega',
  '0809-gmax',
  '0812-gmax',
  '0815-gmax',
  '0818-gmax',
  '0823-gmax',
  '0826-gmax',
  '0834-gmax',
  '0839-gmax',
  '0841-gmax',
  '0842-gmax',
  '0844-gmax',
  '0849-amped-gmax',
  '0849-low-key-gmax',
  '0851-gmax',
  '0858-gmax',
  '0861-gmax',
  '0869-gmax',
  '0870-mega',
  '0879-gmax',
  '0884-gmax',
  '0890-eternamax',
  '0892-single-strike-gmax',
  '0892-rapid-strike-gmax',
  '0970-mega',
  '0978-mega-curly',
  '0978-mega-droopy',
  '0978-mega-stretchy',
  '1007-limited-build',
  '1007-sprinting-build',
  '1007-swimming-build',
  '1007-gliding-build',
  '1008-low-power-mode',
  '1008-drive-mode',
  '1008-aquatic-mode',
  '1008-glide-mode',
  '1024-stella',
]);

export const HYPHEN_FORM_BASES: ReadonlySet<string> = new Set([
  '0128',
  '0201',
  '0422',
  '0423',
  '0585',
  '0586',
  '0669',
  '0670',
  '0671',
  '0745',
  '0892',
]);

export const HIDDEN_FORM_PATTERN = /-(mega|gmax)\b/;

export interface PokedexRow {
  id: string;
  scope: PokedexGenScope;
}

export function toPokedexKey(id: string): string {
  const m = id.match(/^(\d+)(.*)$/);
  return m ? m[1].padStart(4, '0') + m[2] : id;
}

export function buildPokedexRows(pokemonIds: Iterable<string>): PokedexRow[] {
  const keys = new Set<string>();
  for (const id of pokemonIds) {
    const key = toPokedexKey(id);
    if (!EXCLUDE_POKEMON_KEYS.has(key)) keys.add(key);
  }

  const variantsByBase = new Map<string, string[]>();
  for (const key of keys) {
    const m = key.match(/^(\d{4})([-_])/);
    if (!m) continue;
    const [, base, sep] = m;
    if (sep === '-' && !HYPHEN_FORM_BASES.has(base)) continue;
    if (HIDDEN_FORM_PATTERN.test(key)) continue;
    const arr = variantsByBase.get(base);
    if (arr) arr.push(key);
    else variantsByBase.set(base, [key]);
  }
  for (const arr of variantsByBase.values()) arr.sort();

  const rows: PokedexRow[] = [];
  for (const { scope, from, to } of POKEDEX_GEN_RANGES) {
    for (let i = from; i <= to; i++) {
      const id = String(i).padStart(4, '0');
      if (keys.has(id)) rows.push({ id, scope });
      for (const vKey of variantsByBase.get(id) ?? []) rows.push({ id: vKey, scope });
    }
  }
  return rows;
}

function emptyCounts(): PokedexScopeCounts {
  const counts = { all: 0 } as PokedexScopeCounts;
  for (const { scope } of POKEDEX_GEN_RANGES) counts[scope] = 0;
  return counts;
}

let rowScopeById: Map<string, PokedexGenScope> | null = null;
let rowTotals: PokedexScopeCounts | null = null;

export function initPokedexList(): PokedexScopeCounts {
  const rows = buildPokedexRows(MasterData.getAllPokemonIds());
  const totals = emptyCounts();
  for (const { scope } of rows) {
    totals[scope]++;
    totals.all++;
  }
  rowScopeById = new Map(rows.map((r) => [r.id, r.scope]));
  rowTotals = totals;
  return totals;
}

export function getPokedexTotals(): PokedexScopeCounts {
  if (!rowTotals) throw new Error('Pokedex list is not initialized');
  return rowTotals;
}

export function pokedexIdsToRegister(pokedexId: string): string[] {
  if (!rowScopeById) throw new Error('Pokedex list is not initialized');
  const key = toPokedexKey(pokedexId);
  const base = key.slice(0, 4);
  if (rowScopeById.has(key) || !rowScopeById.has(base)) return [pokedexId];
  return [pokedexId, base];
}

export function countRegisteredRows(pokedexIds: Iterable<string>): PokedexScopeCounts {
  if (!rowScopeById) throw new Error('Pokedex list is not initialized');
  const counts = emptyCounts();
  const seen = new Set<string>();
  for (const id of pokedexIds) {
    const key = toPokedexKey(id);
    if (seen.has(key)) continue;
    seen.add(key);
    const scope = rowScopeById.get(key);
    if (!scope) continue;
    counts[scope]++;
    counts.all++;
  }
  return counts;
}

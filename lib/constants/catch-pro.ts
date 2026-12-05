import { z } from 'zod';
import { S000_MAP_ID, type MapData, type PokemonTier } from '../types';
import { ANY_BIOME, type SpawnCandidate } from '../utils/spawn-rule';
import { isWithinCatchLevelCap } from '../utils/user-exp-curve';
import { USER_LEVEL_MAX, USER_LEVEL_MIN } from './user-level';
import { parseQuestData, questRewardSchema, type QuestRewardItem } from './quest-reward';

export const CATCH_PRO_DAILY_LIMIT = 5;
export const CATCH_PRO_DURATION_MS = 86_400_000;
export const CATCH_PRO_STARS = [1, 2, 3, 4, 5] as const;
const CATCH_PRO_REROLL_COST_MAX = 999_999_999;

export type CatchProStar = (typeof CATCH_PRO_STARS)[number];

export interface CatchProStarOdds {
  levelMin: number;
  levelMax: number;
  percent: number[];
}

export interface CatchProStarReward {
  exp: number;
  items: QuestRewardItem[];
}

export interface CatchProConfig {
  rerollCost: number | null;
  starOdds: CatchProStarOdds[];
  rewards: Record<CatchProStar, CatchProStarReward>;
}

const STAR_BY_TIER: Record<PokemonTier, CatchProStar | null> = {
  common: 1,
  uncommon: 1,
  rare: 2,
  'super-rare': 3,
  'ultra-rare': 4,
  epic: 5,
  unique: null,
  legendary: null,
};

export function starForTier(tier: PokemonTier): CatchProStar | null {
  return STAR_BY_TIER[tier];
}

export function parseCatchProConfig(
  raw: unknown,
  isKnownItem: (itemId: string) => boolean,
): CatchProConfig {
  const oddsRow = z
    .strictObject({
      levelMin: z.number().int().min(USER_LEVEL_MIN).max(USER_LEVEL_MAX),
      levelMax: z.number().int().min(USER_LEVEL_MIN).max(USER_LEVEL_MAX),
      percent: z.array(z.number().int().min(0).max(100)).length(CATCH_PRO_STARS.length),
    })
    .superRefine((row, ctx) => {
      if (row.levelMin > row.levelMax) {
        ctx.addIssue({ code: 'custom', message: 'levelMin must not exceed levelMax' });
      }
      if (row.percent.reduce((sum, p) => sum + p, 0) !== 100) {
        ctx.addIssue({ code: 'custom', message: 'percent must sum to 100' });
      }
    });
  const reward = questRewardSchema(isKnownItem);
  const schema = z
    .strictObject({
      rerollCost: z.number().int().min(1).max(CATCH_PRO_REROLL_COST_MAX).nullable(),
      starOdds: z.array(oddsRow),
      rewards: z.strictObject({ '1': reward, '2': reward, '3': reward, '4': reward, '5': reward }),
    })
    .superRefine((config, ctx) => {
      const { starOdds, rerollCost } = config;
      if (starOdds.length === 0) return;
      if (rerollCost === null) {
        ctx.addIssue({ code: 'custom', message: 'rerollCost is required when starOdds is set' });
      }
      if (starOdds[0].levelMin !== USER_LEVEL_MIN) {
        ctx.addIssue({ code: 'custom', message: `starOdds must start at level ${USER_LEVEL_MIN}` });
      }
      if (starOdds[starOdds.length - 1].levelMax !== USER_LEVEL_MAX) {
        ctx.addIssue({ code: 'custom', message: `starOdds must end at level ${USER_LEVEL_MAX}` });
      }
      for (let i = 1; i < starOdds.length; i += 1) {
        if (starOdds[i].levelMin !== starOdds[i - 1].levelMax + 1) {
          ctx.addIssue({
            code: 'custom',
            message: `starOdds[${i}] must start right after starOdds[${i - 1}] (gap or overlap)`,
          });
        }
      }
    });
  return parseQuestData(schema, raw, 'catch-pro config');
}

export type CatchProRng = () => number;

export interface CatchProSpecies {
  pokedexId: string;
  star: CatchProStar;
  levelMax: number;
}

export function catchProBiomes(
  maps: readonly Pick<MapData, 'id' | 'type' | 'biomes'>[],
): Set<string> {
  const biomes = new Set<string>();
  for (const map of maps) {
    if (map.type !== 'safari' || map.id === S000_MAP_ID) continue;
    for (const biome of map.biomes) biomes.add(biome);
  }
  if (biomes.size > 0) biomes.add(ANY_BIOME);
  return biomes;
}

export function buildCatchProSpecies(
  candidates: readonly SpawnCandidate[],
  tierOf: (pokedexId: string) => PokemonTier | undefined,
): CatchProSpecies[] {
  const byId = new Map<string, CatchProSpecies>();
  for (const { pokedexId, maxLevel } of candidates) {
    if (pokedexId.includes('-')) continue;
    const known = byId.get(pokedexId);
    if (known) {
      known.levelMax = Math.max(known.levelMax, maxLevel);
      continue;
    }
    const tier = tierOf(pokedexId);
    const star = tier === undefined ? null : starForTier(tier);
    if (star === null) continue;
    byId.set(pokedexId, { pokedexId, star, levelMax: maxLevel });
  }
  return [...byId.values()].sort((a, b) => (a.pokedexId < b.pokedexId ? -1 : 1));
}

export function rollStar(percent: readonly number[], rng: CatchProRng): CatchProStar {
  const roll = rng() * 100;
  let cumulative = 0;
  let last = 0;
  for (let i = 0; i < percent.length; i += 1) {
    if (percent[i] === 0) continue;
    last = i;
    cumulative += percent[i];
    if (roll < cumulative) return CATCH_PRO_STARS[i];
  }
  return CATCH_PRO_STARS[last];
}

export function drawCatchPro(args: {
  config: CatchProConfig;
  species: readonly CatchProSpecies[];
  userLevel: number;
  excludePokedexId?: string | null;
  rng: CatchProRng;
}): { star: CatchProStar; pokedexId: string } | null {
  const { config, species, userLevel, excludePokedexId, rng } = args;
  const odds = config.starOdds.find((o) => o.levelMin <= userLevel && userLevel <= o.levelMax);
  if (!odds) return null;
  for (let star = rollStar(odds.percent, rng); star >= 1; star -= 1) {
    if (config.rewards[star].items.length === 0) continue;
    const candidates = species.filter(
      (s) =>
        s.star === star &&
        s.pokedexId !== excludePokedexId &&
        isWithinCatchLevelCap(s.levelMax, userLevel),
    );
    if (candidates.length === 0) continue;
    const picked = candidates[Math.floor(rng() * candidates.length)];
    return { star: picked.star, pokedexId: picked.pokedexId };
  }
  return null;
}

export function pickCatchProRewardItem(
  reward: CatchProStarReward,
  rng: CatchProRng,
): QuestRewardItem | null {
  if (reward.items.length === 0) return null;
  return reward.items[Math.floor(rng() * reward.items.length)];
}

export function catchProCompletedToday(
  row: { completedDate: string | null; completedCount: number },
  today: string,
): number {
  return row.completedDate === today ? row.completedCount : 0;
}

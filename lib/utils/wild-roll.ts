import crypto from 'crypto';
import { SafariWild, SAFARI_WILD_TTL_MIN_SEC, SAFARI_WILD_TTL_MAX_SEC } from '../state';
import {
  TimeOfDay,
  Weather,
  PokemonNatural,
  S000_MAP_ID,
  S000_STARTER_LEVEL,
  STARTER_POKEDEX_IDS,
} from '../types';
import { MasterData } from './master-data';
import { rollSafariShiny, rollGender, randomInt, pickOne } from './rng';
import { rollSpawn } from './spawn-rule';

interface WildSeed {
  pokedexId: string;
  levelMin: number;
  levelMax: number;
  biome: string | null;
}

export function randomWildTtlSec(): number {
  return randomInt(SAFARI_WILD_TTL_MIN_SEC, SAFARI_WILD_TTL_MAX_SEC);
}

export function generateWildBatch(
  mapId: string,
  count: number,
  timeOfDay: TimeOfDay,
  weather: Weather,
): SafariWild[] {
  if (count <= 0) return [];

  const targetMap = MasterData.getMap(mapId);
  if (!targetMap) return [];

  const selected: WildSeed[] =
    mapId === S000_MAP_ID
      ? STARTER_POKEDEX_IDS.map((id) => ({
          pokedexId: id,
          levelMin: S000_STARTER_LEVEL,
          levelMax: S000_STARTER_LEVEL,
          biome: null,
        }))
      : rollSpawnMany(targetMap.biomes, count, timeOfDay, weather);

  if (selected.length === 0) return [];

  return selected.map(({ pokedexId, levelMin, levelMax, biome }) => {
    const pokemonData = MasterData.getPokemon(pokedexId);
    const gender = pokemonData ? rollGender(pokemonData.rateMale, pokemonData.rateFemale) : 0;
    const nature = pickOne(PokemonNatural);
    const ability = pokemonData?.ability.length ? pickOne(pokemonData.ability) : '';
    const wildLevel = randomInt(levelMin, levelMax);
    return {
      uid: crypto.randomUUID(),
      pokedexId,
      level: wildLevel,
      gender,
      isShiny: rollSafariShiny(),
      nature,
      ability,
      caught: 0,
      feed: null,
      mud: false,
      balm: false,
      turn: 1,
      biome,
    };
  });
}

function rollSpawnMany(
  biomes: readonly string[],
  count: number,
  timeOfDay: TimeOfDay,
  weather: Weather,
): WildSeed[] {
  const table = MasterData.getSpawnTable();
  const result: WildSeed[] = [];
  for (let i = 0; i < count; i++) {
    const pick = rollSpawn(table, biomes, timeOfDay, weather);
    if (!pick) continue;
    result.push({
      pokedexId: pick.pokedexId,
      levelMin: pick.minLevel,
      levelMax: pick.maxLevel,
      biome: pick.biome,
    });
  }
  return result;
}

import crypto from 'crypto';
import { SafariWild, SAFARI_WILD_TTL_MIN_SEC, SAFARI_WILD_TTL_MAX_SEC } from '../state';
import {
  TimeOfDay,
  Weather,
  PokemonNatural,
  S000_MAP_ID,
  S000_STARTER_LEVEL,
  STARTER_POKEDEX_IDS,
  type MapWildEntry,
  type MapWildWeather,
} from '../types';
import { MasterData } from './master-data';
import { rollSafariShiny, rollGender, randomInt, pickWeightedMany, pickOne } from './rng';

export function randomWildTtlSec(): number {
  return randomInt(SAFARI_WILD_TTL_MIN_SEC, SAFARI_WILD_TTL_MAX_SEC);
}

/**
 * 사파리 맵의 wild 풀에서 count개를 롤링해 SafariWild[]를 생성.

 *
 * @param mapId 대상 사파리 맵 id
 * @param count 생성 개수
 * @param timeOfDay wild 풀 선택
 * @param weather wild 풀 선택
 */
export function generateWildBatch(
  mapId: string,
  count: number,
  timeOfDay: TimeOfDay,
  weather: Weather,
): SafariWild[] {
  if (count <= 0) return [];

  const targetMap = MasterData.getMap(mapId);
  if (!targetMap) return [];

  const selected: { pokedexId: string; levelMin: number; levelMax: number }[] =
    mapId === S000_MAP_ID
      ? STARTER_POKEDEX_IDS.map((id) => ({
          pokedexId: id,
          levelMin: S000_STARTER_LEVEL,
          levelMax: S000_STARTER_LEVEL,
        }))
      : (() => {
          const wildPool = targetMap.wild[timeOfDay]?.[weather as keyof MapWildWeather] ?? [];
          if (wildPool.length === 0) return [];
          const weights = wildPool.map((e) => e.weight);
          return pickWeightedMany<MapWildEntry>(wildPool, weights, count).map((e) => ({
            pokedexId: e.id,
            levelMin: e.levelMin,
            levelMax: e.levelMax,
          }));
        })();

  if (selected.length === 0) return [];

  return selected.map(({ pokedexId, levelMin, levelMax }) => {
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
    };
  });
}

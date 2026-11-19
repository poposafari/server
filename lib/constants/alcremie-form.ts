import { toPokedexKey } from './pokedex-list';

export const ALCREMIE_FORM_PRICE = 500;

const ALCREMIE_FORM_COUNT = 63;

export const ALCREMIE_FORM_IDS: readonly string[] = Array.from(
  { length: ALCREMIE_FORM_COUNT },
  (_, i) => (i === 0 ? '0869' : `0869-${i}`),
);

const ALCREMIE_FORM_ID_SET: ReadonlySet<string> = new Set(ALCREMIE_FORM_IDS);

export function isAlcremieFormId(id: string): boolean {
  return ALCREMIE_FORM_ID_SET.has(id);
}

export function isAlcremie(pokedexId: string): boolean {
  return ALCREMIE_FORM_ID_SET.has(toPokedexKey(pokedexId));
}

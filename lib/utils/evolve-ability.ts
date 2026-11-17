import { pickOne } from './rng';

export function rollEvolvedAbility(
  currentAbility: string,
  evolvedAbilities: string[] | undefined,
): string {
  if (!evolvedAbilities || evolvedAbilities.length === 0) return currentAbility;
  return pickOne(evolvedAbilities);
}

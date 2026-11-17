export function findEvolutionIndex(
  evolCost: readonly string[],
  evolNext: readonly string[],
  cost: string,
  nextPokedexId: string,
): number {
  return evolCost.findIndex((c, i) => c === cost && evolNext[i] === nextPokedexId);
}

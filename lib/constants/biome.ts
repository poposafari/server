export const WATER_BIOMES: ReadonlySet<string> = new Set([
  'lake',
  'river',
  'swamp',
  'frozen-lake',
  'hot-spring',
  'pond',
  'waterfall',
  'marsh',
  'lotus-pond',
  'temperate-sea',
  'warm-sea',
  'cold-sea',
  'frozen-sea',
  'coral-reef',
  'kelp-forest',
  'deep-sea',
  'underwater-ruins',
  'shipwreck',
]);

export function isWaterBiome(biome: string | null | undefined): boolean {
  return biome != null && WATER_BIOMES.has(biome);
}

import fs from 'fs';
import path from 'path';
import { MasterData } from '../utils/master-data';
import { listSpawnCandidates } from '../utils/spawn-rule';
import { logger } from '../utils/logger';
import {
  buildCatchProSpecies,
  catchProBiomes,
  parseCatchProConfig,
  type CatchProConfig,
  type CatchProSpecies,
} from './catch-pro';

const QUEST_DIR = path.join(__dirname, '../master/quest');

let catchProConfig: CatchProConfig = {
  rerollCost: null,
  starOdds: [],
  rewards: {
    1: { exp: 0, items: [] },
    2: { exp: 0, items: [] },
    3: { exp: 0, items: [] },
    4: { exp: 0, items: [] },
    5: { exp: 0, items: [] },
  },
};
let catchProSpecies: CatchProSpecies[] = [];

export function questDataFile(
  file: string,
  useDevData: boolean,
  exists: (file: string) => boolean,
): string {
  if (!useDevData) return file;
  const devFile = file.replace(/\.json$/, '.dev.json');
  return exists(devFile) ? devFile : file;
}

export function initQuestData(options: { useDevData?: boolean } = {}): void {
  const loadedFiles: string[] = [];
  const readQuestJson = (file: string): unknown => {
    const resolved = questDataFile(file, options.useDevData ?? false, (f) =>
      fs.existsSync(path.join(QUEST_DIR, f)),
    );
    loadedFiles.push(resolved);
    return JSON.parse(fs.readFileSync(path.join(QUEST_DIR, resolved), 'utf-8'));
  };

  catchProConfig = parseCatchProConfig(
    readQuestJson('catch-pro.json'),
    (itemId) => !!MasterData.getItem(itemId),
  );
  catchProSpecies = buildCatchProSpecies(
    listSpawnCandidates(MasterData.getSpawnTable(), catchProBiomes(MasterData.getAllMaps())),
    (pokedexId) => MasterData.getPokemon(pokedexId)?.tier,
  );

  logger.info(
    `[Quest] catch-pro odds ${catchProConfig.starOdds.length}, catch-pro species ${catchProSpecies.length} (${loadedFiles.join(', ')})`,
  );
}

export function getCatchProConfig(): CatchProConfig {
  return catchProConfig;
}

export function getCatchProSpecies(): readonly CatchProSpecies[] {
  return catchProSpecies;
}

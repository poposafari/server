import { MasterData } from '../utils/master-data';
import { logger } from '../utils/logger';
import {
  POKEDEX_GEN_RANGES,
  initPokedexList,
  type PokedexGenScope,
  type PokedexScope,
  type PokedexScopeCounts,
} from './pokedex-list';

const ALL_THRESHOLDS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const;
const GEN_THRESHOLDS = [25, 50, 75, 100] as const;

export type PokedexRewardId =
  | `all-${(typeof ALL_THRESHOLDS)[number]}`
  | `${PokedexGenScope}-${(typeof GEN_THRESHOLDS)[number]}`;

export interface PokedexRewardItem {
  itemId: string;
  quantity: number;
}

export interface PokedexReward {
  items: PokedexRewardItem[];
  exp: number;
}

export interface PokedexRewardStep {
  id: PokedexRewardId;
  scope: PokedexScope;
  threshold: number;
}

// 도감 보상 표. 보상 기획이 끝나면 이 표를 채운다. 실제 지급은 이 값으로 한다.
//
// 채우는 법
//   'all-10': { items: [{ itemId: 'net-ball', quantity: 5 }], exp: 500 },
//   'gen1-50': { items: [], exp: 2000 },
//   - 키: all-10 ~ all-100은 전체 도감 10% 단위, gen1-25 ~ gen9-100은 세대별 25% 단위다. 키는 바꾸지 않는다.
//   - itemId: `lib/master/item.csv`의 id 열 값. 없는 ID면 server가 부팅하지 않는다.
//   - quantity: 1 이상 정수.
//   - exp: 트레이너 경험치. 0 이상 정수. 0이면 경험치를 주지 않는다.
//   - items가 비어 있고 exp가 0이면 "준비 중" 단계다. 유저가 받을 수 없다.
//
// 같이 할 것
//   - client `src/feats/pokedex/pokedex-reward.data.ts`의 POKEDEX_REWARDS를 똑같이 고친다.
//     client 값은 화면 표시와 수령 문구에만 쓴다. 다르면 화면과 실제 지급이 어긋난다.
//   - 배포는 server 먼저, client 나중.
//   - 부팅 로그 `[Pokedex] ... reward steps N/46 filled`로 채운 단계 수를 확인한다.
//
// 알아둘 것
//   - 이미 받은 단계의 보상을 나중에 늘려도 받은 유저에게 차액을 주지 않는다.
//   - "준비 중"이던 단계를 나중에 채우면 문턱을 넘은 유저는 그때부터 받을 수 있다.
//   - exp는 트레이너 Lv100(누적 744,876)에서 잘리고 넘친 양은 사라진다.
export const POKEDEX_REWARDS: Record<PokedexRewardId, PokedexReward> = {
  'all-10': { items: [], exp: 0 },
  'all-20': { items: [], exp: 0 },
  'all-30': { items: [], exp: 0 },
  'all-40': { items: [], exp: 0 },
  'all-50': { items: [], exp: 0 },
  'all-60': { items: [], exp: 0 },
  'all-70': { items: [], exp: 0 },
  'all-80': { items: [], exp: 0 },
  'all-90': { items: [], exp: 0 },
  'all-100': { items: [], exp: 0 },
  'gen1-25': { items: [], exp: 0 },
  'gen1-50': { items: [], exp: 0 },
  'gen1-75': { items: [], exp: 0 },
  'gen1-100': { items: [], exp: 0 },
  'gen2-25': { items: [], exp: 0 },
  'gen2-50': { items: [], exp: 0 },
  'gen2-75': { items: [], exp: 0 },
  'gen2-100': { items: [], exp: 0 },
  'gen3-25': { items: [], exp: 0 },
  'gen3-50': { items: [], exp: 0 },
  'gen3-75': { items: [], exp: 0 },
  'gen3-100': { items: [], exp: 0 },
  'gen4-25': { items: [], exp: 0 },
  'gen4-50': { items: [], exp: 0 },
  'gen4-75': { items: [], exp: 0 },
  'gen4-100': { items: [], exp: 0 },
  'gen5-25': { items: [], exp: 0 },
  'gen5-50': { items: [], exp: 0 },
  'gen5-75': { items: [], exp: 0 },
  'gen5-100': { items: [], exp: 0 },
  'gen6-25': { items: [], exp: 0 },
  'gen6-50': { items: [], exp: 0 },
  'gen6-75': { items: [], exp: 0 },
  'gen6-100': { items: [], exp: 0 },
  'gen7-25': { items: [], exp: 0 },
  'gen7-50': { items: [], exp: 0 },
  'gen7-75': { items: [], exp: 0 },
  'gen7-100': { items: [], exp: 0 },
  'gen8-25': { items: [], exp: 0 },
  'gen8-50': { items: [], exp: 0 },
  'gen8-75': { items: [], exp: 0 },
  'gen8-100': { items: [], exp: 0 },
  'gen9-25': { items: [], exp: 0 },
  'gen9-50': { items: [], exp: 0 },
  'gen9-75': { items: [], exp: 0 },
  'gen9-100': { items: [], exp: 0 },
};

export const POKEDEX_REWARD_STEPS: readonly PokedexRewardStep[] = [
  ...ALL_THRESHOLDS.map((threshold) => ({
    id: `all-${threshold}` as PokedexRewardId,
    scope: 'all' as const,
    threshold,
  })),
  ...POKEDEX_GEN_RANGES.flatMap(({ scope }) =>
    GEN_THRESHOLDS.map((threshold) => ({
      id: `${scope}-${threshold}` as PokedexRewardId,
      scope,
      threshold,
    })),
  ),
];

const STEP_BY_ID = new Map<string, PokedexRewardStep>(POKEDEX_REWARD_STEPS.map((s) => [s.id, s]));

export function isPokedexRewardEmpty(reward: PokedexReward): boolean {
  return reward.items.length === 0 && reward.exp === 0;
}

export function getPokedexRewardStep(id: string): PokedexRewardStep | undefined {
  return STEP_BY_ID.get(id);
}

export function isPokedexRewardReached(
  step: PokedexRewardStep,
  registered: PokedexScopeCounts,
  totals: PokedexScopeCounts,
): boolean {
  return registered[step.scope] * 100 >= totals[step.scope] * step.threshold;
}

export function initPokedexRewards(): void {
  const totals = initPokedexList();

  for (const [rewardId, { items, exp }] of Object.entries(POKEDEX_REWARDS)) {
    if (!Number.isInteger(exp) || exp < 0) {
      throw new Error(`Invalid exp in pokedex reward ${rewardId}: ${exp}`);
    }
    for (const { itemId, quantity } of items) {
      if (!MasterData.getItem(itemId)) {
        throw new Error(`Unknown item in pokedex reward ${rewardId}: ${itemId}`);
      }
      if (!Number.isInteger(quantity) || quantity < 1) {
        throw new Error(`Invalid quantity in pokedex reward ${rewardId}: ${itemId} x${quantity}`);
      }
    }
  }

  const filled = POKEDEX_REWARD_STEPS.filter(
    (s) => !isPokedexRewardEmpty(POKEDEX_REWARDS[s.id]),
  ).length;
  logger.info(
    `[Pokedex] rows ${JSON.stringify(totals)}, reward steps ${filled}/${POKEDEX_REWARD_STEPS.length} filled`,
  );
}

import type { CatchProStar } from '@poposerver/lib/constants/catch-pro';
import type { QuestRewardItem } from '@poposerver/lib/constants/quest-reward';
import type { UserExpGrantResult } from '@poposerver/lib/utils/user-exp';

export interface CatchProQuestView {
  star: CatchProStar;
  pokedexId: string;
  expiresAt: string;
  remainingMs: number;
}

export type CatchProTalkState = 'assigned' | 'active' | 'dailyDone' | 'unavailable';

export interface CatchProTalkData {
  state: CatchProTalkState;
  expired: boolean;
  quest: CatchProQuestView | null;
  completedToday: number;
  dailyLimit: number;
  rerollCost: number | null;
}

export interface CatchProRerollData {
  quest: CatchProQuestView;
  money: number;
  rerollCost: number;
}

export interface CatchProCompleteData {
  star: CatchProStar;
  pokedexId: string;
  reward: { exp: number; item: QuestRewardItem | null };
  items: QuestRewardItem[];
  returnedHeldItemId: string | null;
  userExp: UserExpGrantResult | null;
  completedToday: number;
  dailyLimit: number;
}

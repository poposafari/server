import { z } from 'zod';
import { POKEDEX_REWARD_STEPS } from '@poposerver/lib/constants/pokedex-reward';

export const claimPokedexRewardsSchema = z.object({
  rewardIds: z.array(z.string().min(1).max(20)).min(1).max(POKEDEX_REWARD_STEPS.length),
});

export type ClaimPokedexRewardsInput = z.infer<typeof claimPokedexRewardsSchema>;

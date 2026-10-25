export interface PokedexRes {
  success: true;
  data: {
    pokedexId: number;
    caughtCount: number;
    registeredAt: Date;
  }[];
}

export interface ClaimPokedexRewardsRes {
  success: true;
  data: {
    claimedRewardIds: string[];
    items: { itemId: string; quantity: number }[];
    userExp: {
      gained: number;
      level: number;
      exp: number;
      expMax: number;
      leveledUp: boolean;
    } | null;
  };
}

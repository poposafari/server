import { Request, Response } from 'express';
import { PokedexService } from './pokedex.service';
import { ClaimPokedexRewardsInput } from './pokedex.schema';

export class PokedexController {
  constructor(private readonly pokedexService: PokedexService) {}

  getAll = async (req: Request, res: Response) => {
    const data = await this.pokedexService.getAll(req.authId);
    return res.status(200).json({ success: true, data });
  };

  claimRewards = async (req: Request, res: Response) => {
    const { rewardIds } = req.body as ClaimPokedexRewardsInput;
    const data = await this.pokedexService.claimRewards(req.authId, rewardIds, req.ip);
    return res.status(200).json({ success: true, data });
  };
}

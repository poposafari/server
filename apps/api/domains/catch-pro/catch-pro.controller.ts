import { Request, Response } from 'express';
import { CatchProService } from './catch-pro.service';
import { CatchProCompleteBody } from './catch-pro.schema';

export class CatchProController {
  constructor(private readonly catchProService: CatchProService) {}

  talk = async (req: Request, res: Response) => {
    const data = await this.catchProService.talk(req.authId, req.ip);
    return res.status(200).json({ success: true, data });
  };

  reroll = async (req: Request, res: Response) => {
    const data = await this.catchProService.reroll(req.authId, req.ip);
    return res.status(200).json({ success: true, data });
  };

  complete = async (req: Request, res: Response) => {
    const { pokemonId } = req.body as CatchProCompleteBody;
    const data = await this.catchProService.complete(req.authId, pokemonId, req.ip);
    return res.status(200).json({ success: true, data });
  };
}

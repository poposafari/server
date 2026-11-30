import { Request, Response } from 'express';
import { CostumeService } from './costume.service';
import { CostumeParams, SaveEquipInput } from './costume.schema';

export class CostumeController {
  constructor(private readonly costumeService: CostumeService) {}

  getAll = async (req: Request, res: Response) => {
    const data = await this.costumeService.getAll(req.authId);
    return res.status(200).json({ success: true, data });
  };

  getShopItems = async (_req: Request, res: Response) => {
    return res
      .status(200)
      .json({ success: true, data: { items: this.costumeService.getShopItems() } });
  };

  buy = async (req: Request, res: Response) => {
    const { costumeId } = req.params as unknown as CostumeParams;
    const data = await this.costumeService.buy(req.authId, costumeId, req.ip);
    return res.status(200).json({ success: true, data });
  };

  saveEquip = async (req: Request, res: Response) => {
    const { station, equip } = req.body as SaveEquipInput;
    const data = await this.costumeService.saveEquip(req.authId, station, equip);
    return res.status(200).json({ success: true, data });
  };
}

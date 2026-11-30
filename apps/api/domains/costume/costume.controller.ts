import { Request, Response } from 'express';
import { UserEquipData } from '@poposerver/lib/types';
import { CostumeService } from './costume.service';
import { CostumeParams } from './costume.schema';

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
    const data = await this.costumeService.saveEquip(req.authId, req.body as UserEquipData);
    return res.status(200).json({ success: true, data });
  };
}

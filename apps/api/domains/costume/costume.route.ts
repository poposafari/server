import { Router } from 'express';
import { sessionAuthGuard } from '../../hooks/session-auth.hook';
import { zodValidate } from '../../hooks/validate.hook';
import { equipSchema } from '../user/user.schema';
import { CostumeController } from './costume.controller';
import { CostumeService } from './costume.service';
import { CostumeRepository } from './costume.repository';
import { costumeParamsSchema } from './costume.schema';

const router = Router();

const repo = new CostumeRepository();
const service = new CostumeService(repo);
const controller = new CostumeController(service);

router.get('/users/me/costumes', sessionAuthGuard, controller.getAll);

router.get('/costume-shop/items', sessionAuthGuard, controller.getShopItems);

router.post(
  '/users/me/costumes/:costumeId/buy',
  sessionAuthGuard,
  zodValidate({ params: costumeParamsSchema }),
  controller.buy,
);

router.put(
  '/users/me/equip',
  sessionAuthGuard,
  zodValidate({ body: equipSchema }),
  controller.saveEquip,
);

export default router;

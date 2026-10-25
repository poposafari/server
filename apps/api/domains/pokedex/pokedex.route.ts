import { Router } from 'express';
import { sessionAuthGuard } from '../../hooks/session-auth.hook';
import { zodValidate } from '../../hooks/validate.hook';
import { claimPokedexRewardsSchema } from './pokedex.schema';
import { PokedexController } from './pokedex.controller';
import { PokedexService } from './pokedex.service';
import { PokedexRepository } from './pokedex.repository';

const router = Router();

const repo = new PokedexRepository();
const service = new PokedexService(repo);
const controller = new PokedexController(service);

router.get('/users/me/pokedex', sessionAuthGuard, controller.getAll);
router.post(
  '/users/me/pokedex/rewards/claim',
  sessionAuthGuard,
  zodValidate({ body: claimPokedexRewardsSchema }),
  controller.claimRewards,
);

export default router;

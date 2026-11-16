import { Router } from 'express';
import { sessionAuthGuard } from '../../hooks/session-auth.hook';
import { zodValidate } from '../../hooks/validate.hook';
import { catchProCompleteSchema } from './catch-pro.schema';
import { CatchProController } from './catch-pro.controller';
import { CatchProService } from './catch-pro.service';

const router = Router();

const service = new CatchProService();
const controller = new CatchProController(service);

router.post('/users/me/catch-pro/talk', sessionAuthGuard, controller.talk);
router.post('/users/me/catch-pro/reroll', sessionAuthGuard, controller.reroll);
router.post(
  '/users/me/catch-pro/complete',
  sessionAuthGuard,
  zodValidate({ body: catchProCompleteSchema }),
  controller.complete,
);

export default router;

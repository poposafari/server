import { z } from 'zod';
import { EQUIP_STATIONS } from '@poposerver/lib/types';
import { equipSchema } from '../user/user.schema';

export const costumeParamsSchema = z.object({
  costumeId: z.string().min(1).max(20),
});

export type CostumeParams = z.infer<typeof costumeParamsSchema>;

export const saveEquipSchema = z
  .object({
    station: z.enum(EQUIP_STATIONS),
    equip: equipSchema,
  })
  .strict();

export type SaveEquipInput = z.infer<typeof saveEquipSchema>;

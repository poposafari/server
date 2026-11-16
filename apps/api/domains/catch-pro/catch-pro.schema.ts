import { z } from 'zod';

export const catchProCompleteSchema = z.object({
  pokemonId: z.number().int().positive().max(2_147_483_647),
});

export type CatchProCompleteBody = z.infer<typeof catchProCompleteSchema>;

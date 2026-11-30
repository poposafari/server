import { z } from 'zod';

export const costumeParamsSchema = z.object({
  costumeId: z.string().min(1).max(20),
});

export type CostumeParams = z.infer<typeof costumeParamsSchema>;

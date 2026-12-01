import { z } from 'zod';
import { GLOBAL_NICKNAME_REGEX } from '@poposerver/lib/types';

const RESERVED_WORDS = ['admin', 'null', 'undefined'];

const equipSlotSchema = z
  .object({
    costumeId: z.string().max(20),
    colorA: z.string().max(12).nullable().default(null),
    colorB: z.string().max(12).nullable().default(null),
  })
  .strict();

export const equipSchema = z
  .object({
    skin: equipSlotSchema,
    hair: equipSlotSchema,
    top: equipSlotSchema,
    bottom: equipSlotSchema,
    bag: equipSlotSchema.optional(),
    acc: equipSlotSchema.optional(),
    hat: equipSlotSchema.optional(),
  })
  .strict();

export const createUserSchema = z.object({
  nickname: z
    .string()
    .trim()
    .min(2, 'Nickname must be at least 2 character')
    .max(12, 'Nickname must be at most 12 characters')
    .regex(GLOBAL_NICKNAME_REGEX, 'Nickname can only contain letters and numbers')
    .refine(
      (val) => !RESERVED_WORDS.some((w) => val.toLowerCase().includes(w)),
      'Nickname contains reserved word',
    ),
  gender: z.enum(['male', 'female']),
  costume: equipSchema,
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

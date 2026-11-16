import { z } from 'zod';

export interface QuestRewardItem {
  itemId: string;
  quantity: number;
}

export interface QuestReward {
  items: QuestRewardItem[];
  exp: number;
}

export function questRewardItemSchema(isKnownItem: (itemId: string) => boolean) {
  return z.strictObject({
    itemId: z
      .string()
      .refine(isKnownItem, { error: (issue) => `Unknown item: ${String(issue.input)}` }),
    quantity: z.number().int().min(1),
  });
}

export function questRewardSchema(isKnownItem: (itemId: string) => boolean) {
  return z.strictObject({
    items: z.array(questRewardItemSchema(isKnownItem)),
    exp: z.number().int().min(0),
  });
}

export function parseQuestData<T>(schema: z.ZodType<T>, raw: unknown, label: string): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid ${label}:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

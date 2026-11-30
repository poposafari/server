import { db } from '@poposerver/lib/db';
import { countBoxPokemon } from '@poposerver/lib/utils/box-count';
import {
  user,
  userEquip,
  userPokemon,
  userItem,
  userPokedex,
  userPokedexReward,
} from '@poposerver/lib/schema';
import { SAFARI_TICKET_REGEN_INTERVAL_MS } from '@poposerver/lib/constants/safari-ticket';
import { BALL_IDS } from '@poposerver/lib/constants/ball';
import { COSTUME_SLOTS, CostumeSlot, UserEquipData } from '@poposerver/lib/types';
import { eq, and, or, isNotNull, like, inArray } from 'drizzle-orm';

export class UserRepository {
  async findByAccountId(accountId: number) {
    const [result] = await db
      .select({ accountId: user.accountId })
      .from(user)
      .where(eq(user.accountId, accountId))
      .limit(1);
    return result ?? null;
  }

  async findByNickname(nickname: string) {
    const [result] = await db
      .select({ accountId: user.accountId })
      .from(user)
      .where(eq(user.nickname, nickname))
      .limit(1);
    return result ?? null;
  }

  async createWithEquip(
    accountId: number,
    nickname: string,
    gender: number,
    lastMapId: string,
    lastX: number,
    lastY: number,
    equip: UserEquipData,
  ) {
    await db.transaction(async (tx) => {
      await tx.insert(user).values({
        accountId,
        nickname,
        gender,
        lastMapId,
        lastX,
        lastY,
        safariTicketRegenAt: new Date(Date.now() - SAFARI_TICKET_REGEN_INTERVAL_MS),
      });

      await tx.insert(userEquip).values(
        COSTUME_SLOTS.flatMap((slot) => {
          const item = equip[slot];
          return item ? [{ accountId, slot, ...item }] : [];
        }),
      );

      await tx.insert(userItem).values({
        accountId,
        itemId: 'safari-ball',
        quantity: 1,
      });
    });
  }

  async findGameDataByAccountId(accountId: number) {
    // 1. 프로필 조회
    const [profile] = await db
      .select({
        nickname: user.nickname,
        gender: user.gender,
        money: user.money,
        playtime: user.playtime,
        exp: user.exp,
        hasStarter: user.hasStarter,
        lastMapId: user.lastMapId,
        lastX: user.lastX,
        lastY: user.lastY,
        safariTicketRegenAt: user.safariTicketRegenAt,
      })
      .from(user)
      .where(eq(user.accountId, accountId))
      .limit(1);

    if (!profile) return null;

    // 2. 착용 코스튬 조회
    const equipRows = await db
      .select({
        slot: userEquip.slot,
        costumeId: userEquip.costumeId,
        colorA: userEquip.colorA,
        colorB: userEquip.colorB,
      })
      .from(userEquip)
      .where(eq(userEquip.accountId, accountId));
    const equip: UserEquipData = {};
    equipRows.forEach(({ slot, ...item }) => {
      if ((COSTUME_SLOTS as readonly string[]).includes(slot)) equip[slot as CostumeSlot] = item;
    });

    // 3. 파티 포켓몬 조회
    const party = await db
      .select({
        id: userPokemon.id,
        pokedexId: userPokemon.pokedexId,
        level: userPokemon.level,
        exp: userPokemon.exp,
        friendship: userPokemon.friendship,
        gender: userPokemon.gender,
        isShiny: userPokemon.isShiny,
        nickname: userPokemon.nickname,
        tier: userPokemon.tier,
        abilityId: userPokemon.abilityId,
        natureId: userPokemon.natureId,
        skills: userPokemon.skills,
        heldItemId: userPokemon.heldItemId,
        partySlot: userPokemon.partySlot,
        ballId: userPokemon.ballId,
        caughtLocation: userPokemon.caughtLocation,
        caughtAt: userPokemon.caughtAt,
      })
      .from(userPokemon)
      .where(and(eq(userPokemon.accountId, accountId), isNotNull(userPokemon.partySlot)))
      .orderBy(userPokemon.partySlot);

    // 4. 등록된 아이템 조회
    const itemSlots = await db
      .select({
        itemId: userItem.itemId,
        quantity: userItem.quantity,
        register: userItem.register,
      })
      .from(userItem)
      .where(and(eq(userItem.accountId, accountId), eq(userItem.register, true)));

    const essentialItems = await db
      .select({
        itemId: userItem.itemId,
        quantity: userItem.quantity,
        register: userItem.register,
      })
      .from(userItem)
      .where(
        and(
          eq(userItem.accountId, accountId),
          or(
            inArray(userItem.itemId, BALL_IDS),
            eq(userItem.itemId, 'safari-zone-ticket'),
            like(userItem.itemId, '%-candy'),
          ),
        ),
      );

    const pokedex = await db
      .select({
        pokedexId: userPokedex.pokedexId,
        caughtCount: userPokedex.caughtCount,
      })
      .from(userPokedex)
      .where(eq(userPokedex.accountId, accountId));

    const pokedexRewardRows = await db
      .select({ rewardId: userPokedexReward.rewardId })
      .from(userPokedexReward)
      .where(eq(userPokedexReward.accountId, accountId));
    const pokedexRewards = pokedexRewardRows.map((r) => r.rewardId);

    const pokemonBoxCount = await countBoxPokemon(db, accountId);

    return {
      profile,
      equip,
      party,
      itemSlots,
      essentialItems,
      pokedex,
      pokedexRewards,
      pokemonBoxCount,
    };
  }
}

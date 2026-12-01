import { and, eq, gte, notInArray, sql } from 'drizzle-orm';
import { db } from '@poposerver/lib/db';
import { user, userCostume, userEquip } from '@poposerver/lib/schema';
import { MasterData } from '@poposerver/lib/utils/master-data';
import { AppError } from '@poposerver/lib/utils/error';
import { auditTx } from '@poposerver/lib/utils/audit';
import {
  avatarBodyOfGender,
  isWearableBy,
  validateOwnedEquip,
  validateStationChange,
} from '@poposerver/lib/utils/costume-master';
import { setUserStateCostume } from '@poposerver/lib/state';
import {
  AppErrorCode,
  AppErrorMessage,
  AuditAction,
  COSTUME_SLOTS,
  CostumeSlot,
  EquipStation,
  UserEquipData,
} from '@poposerver/lib/types';
import { CostumeRepository } from './costume.repository';

export class CostumeService {
  constructor(private readonly repo: CostumeRepository) {}

  async getAll(authId: string) {
    return this.repo.findAllByAccountId(Number(authId));
  }

  getShopItems() {
    return MasterData.getAllCostumes()
      .filter((c) => c.price !== null)
      .map((c) => ({ costumeId: c.id, price: c.price as number }))
      .sort((a, b) => a.costumeId.localeCompare(b.costumeId));
  }

  async buy(authId: string, costumeId: string, ip?: string) {
    const accountId = Number(authId);
    const costume = MasterData.getCostume(costumeId);
    const price = costume?.price ?? null;
    if (!costume || price === null) {
      throw new AppError('Costume is not for sale', 400, AppErrorCode.COSTUME_NOT_FOR_SALE);
    }

    return db.transaction(async (tx) => {
      const [profile] = await tx
        .select({ gender: user.gender })
        .from(user)
        .where(eq(user.accountId, accountId));
      if (!profile) {
        throw new AppError(AppErrorMessage.USER_NOT_FOUND, 404, AppErrorCode.USER_NOT_FOUND);
      }
      if (!isWearableBy(costume, avatarBodyOfGender(profile.gender))) {
        throw new AppError('Invalid costume: does not fit body', 400, AppErrorCode.DTO_INVALID);
      }

      const [owned] = await tx
        .insert(userCostume)
        .values({ accountId, costumeId })
        .onConflictDoNothing()
        .returning({ costumeId: userCostume.costumeId });
      if (!owned) {
        throw new AppError('Costume already owned', 409, AppErrorCode.COSTUME_ALREADY_OWNED);
      }

      const [paid] = await tx
        .update(user)
        .set({ money: sql`${user.money} - ${price}` })
        .where(and(eq(user.accountId, accountId), gte(user.money, price)))
        .returning({ money: user.money });
      if (!paid) {
        throw new AppError('Insufficient money', 400, AppErrorCode.INSUFFICIENT_MONEY);
      }

      await auditTx(tx, {
        accountId,
        action: AuditAction.COSTUME_BUY,
        detail: { costumeId, price, money: paid.money },
        ip: ip ?? null,
        source: 'api',
      });

      return { costumeId, money: paid.money };
    });
  }

  async saveEquip(authId: string, station: EquipStation, equip: UserEquipData) {
    const accountId = Number(authId);

    const saved = await db.transaction(async (tx) => {
      const [profile] = await tx
        .select({ gender: user.gender })
        .from(user)
        .where(eq(user.accountId, accountId))
        .for('update');
      if (!profile) {
        throw new AppError(AppErrorMessage.USER_NOT_FOUND, 404, AppErrorCode.USER_NOT_FOUND);
      }

      const currentRows = await tx
        .select({
          slot: userEquip.slot,
          costumeId: userEquip.costumeId,
          colorA: userEquip.colorA,
          colorB: userEquip.colorB,
        })
        .from(userEquip)
        .where(eq(userEquip.accountId, accountId));
      const current: UserEquipData = {};
      currentRows.forEach(({ slot, costumeId, colorA, colorB }) => {
        current[slot as CostumeSlot] = { costumeId, colorA, colorB };
      });
      const stationError = validateStationChange(station, current, equip);
      if (stationError) {
        throw new AppError(`Invalid costume: ${stationError}`, 400, AppErrorCode.DTO_INVALID);
      }

      const ownedRows = await tx
        .select({ costumeId: userCostume.costumeId })
        .from(userCostume)
        .where(eq(userCostume.accountId, accountId));
      const owned = new Set(ownedRows.map((r) => r.costumeId));
      const body = avatarBodyOfGender(profile.gender);

      const equipError = validateOwnedEquip(MasterData, equip, body, owned);
      if (equipError) {
        throw new AppError(`Invalid costume: ${equipError}`, 400, AppErrorCode.DTO_INVALID);
      }

      const rows = COSTUME_SLOTS.flatMap((slot) => {
        const item = equip[slot];
        return item ? [{ accountId, slot, ...item }] : [];
      });
      await tx
        .insert(userEquip)
        .values(rows)
        .onConflictDoUpdate({
          target: [userEquip.accountId, userEquip.slot],
          set: {
            costumeId: sql`excluded.costume_id`,
            colorA: sql`excluded.color_a`,
            colorB: sql`excluded.color_b`,
          },
        });
      await tx.delete(userEquip).where(
        and(
          eq(userEquip.accountId, accountId),
          notInArray(
            userEquip.slot,
            rows.map((r) => r.slot),
          ),
        ),
      );

      const result: UserEquipData = {};
      rows.forEach(({ slot, costumeId, colorA, colorB }) => {
        result[slot] = { costumeId, colorA, colorB };
      });
      return result;
    });
    await setUserStateCostume(authId, JSON.stringify(saved));
    return { equip: saved };
  }
}

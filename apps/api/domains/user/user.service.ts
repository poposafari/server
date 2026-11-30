import { AppError } from '@poposerver/lib/utils/error';
import {
  AppErrorCode,
  AppErrorMessage,
  AvatarBody,
  PokemonGender,
  UserStartLocation,
} from '@poposerver/lib/types';
import { MasterData } from '@poposerver/lib/utils/master-data';
import { validateSignupEquip } from '@poposerver/lib/utils/costume-master';
import { initPosition, setUserState } from '@poposerver/lib/state';
import { computeSafariTicketState } from '@poposerver/lib/constants/safari-ticket';
import { userExpProgress } from '@poposerver/lib/utils/user-exp-curve';
import { eq } from 'drizzle-orm';
import { db } from '@poposerver/lib/db';
import { userTownMap } from '@poposerver/lib/schema';
import { UserRepository } from './user.repository';
import { CreateUserInput } from './user.schema';

export class UserService {
  constructor(private readonly userRepo: UserRepository) {}

  async createUser(authId: string, dto: CreateUserInput) {
    const accountId = Number(authId);

    const existing = await this.userRepo.findByAccountId(accountId);
    if (existing) {
      throw new AppError(
        AppErrorMessage.USER_ALREADY_EXISTS,
        409,
        AppErrorCode.USER_ALREADY_EXISTS,
      );
    }

    const nicknameExists = await this.userRepo.findByNickname(dto.nickname);
    if (nicknameExists) {
      throw new AppError(
        AppErrorMessage.NICKNAME_ALREADY_EXISTS,
        409,
        AppErrorCode.NICKNAME_ALREADY_EXISTS,
      );
    }

    const genderNum = dto.gender === 'male' ? PokemonGender.MALE : PokemonGender.FEMALE;
    const body: AvatarBody = dto.gender === 'male' ? 'm' : 'f';

    const equipError = validateSignupEquip(MasterData, dto.costume, body);
    if (equipError) {
      throw new AppError(`Invalid costume: ${equipError}`, 400, AppErrorCode.DTO_INVALID);
    }

    const { map: lastMapId, x, y } = UserStartLocation;

    try {
      await this.userRepo.createWithEquip(
        accountId,
        dto.nickname,
        genderNum,
        lastMapId,
        x,
        y,
        dto.costume,
      );
    } catch (error: any) {
      if (error.code === '23505') {
        if (error.constraint_name?.includes('nickname')) {
          throw new AppError(
            AppErrorMessage.NICKNAME_ALREADY_EXISTS,
            409,
            AppErrorCode.NICKNAME_ALREADY_EXISTS,
          );
        }
        throw new AppError(
          AppErrorMessage.USER_ALREADY_EXISTS,
          409,
          AppErrorCode.USER_ALREADY_EXISTS,
        );
      }
      throw error;
    }
  }

  async getMyGameData(authId: string) {
    const accountId = Number(authId);
    const result = await this.userRepo.findGameDataByAccountId(accountId);

    if (!result) {
      throw new AppError(AppErrorMessage.USER_NOT_FOUND, 404, AppErrorCode.USER_NOT_FOUND);
    }

    const { equip, party, itemSlots, essentialItems, pokedex, pokedexRewards, pokemonBoxCount } =
      result;
    const { safariTicketRegenAt, exp, ...profileRest } = result.profile;
    const profile = { ...profileRest, trainer: userExpProgress(exp) };
    const safariTicket = computeSafariTicketState(safariTicketRegenAt, new Date());

    const visitedMapRows = await db
      .select({ mapId: userTownMap.mapId })
      .from(userTownMap)
      .where(eq(userTownMap.accountId, accountId));
    const visitedMapIds = visitedMapRows.map((r) => r.mapId);

    const petLeader = party[0] ?? null;

    await setUserState(authId, {
      nickname: profile.nickname,
      gender: String(profile.gender),
      costume: JSON.stringify(equip),
      socketId: '',
      'pet:pokedexId': petLeader ? String(petLeader.pokedexId) : '',
      'pet:isShiny': petLeader?.isShiny ? '1' : '0',
      createdAt: new Date().toISOString(),
      visitedMaps: JSON.stringify(visitedMapIds),
    });
    initPosition(authId, { mapId: profile.lastMapId, x: profile.lastX, y: profile.lastY });

    return {
      profile,
      equip,
      party,
      itemSlots,
      essentialItems,
      pokedex,
      pokedexRewards,
      pokemonBoxCount,
      visitedMaps: visitedMapIds,
      safariTicket,
    };
  }
}

import { UserEquipData } from '@poposerver/lib/types';

export interface CostumeRes {
  success: true;
  data: {
    costumeId: string;
  }[];
}

export interface CostumeShopRes {
  success: true;
  data: {
    items: { costumeId: string; price: number }[];
  };
}

export interface BuyCostumeRes {
  success: true;
  data: {
    costumeId: string;
    money: number;
  };
}

export interface SaveEquipRes {
  success: true;
  data: {
    equip: UserEquipData;
  };
}

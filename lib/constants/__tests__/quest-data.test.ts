import { MasterData } from '../../utils/master-data';
import {
  getCatchProConfig,
  initQuestData,
  questDataFile,
} from '../quest-data';

jest.mock('../../utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

beforeAll(async () => {
  await MasterData.load('TEST');
});

describe('initQuestData', () => {
  test('배포되는 퀘스트 json이 부팅 검사를 통과한다', () => {
    expect(() => initQuestData()).not.toThrow();
  });

  test('배포 catch-pro json이 부팅 검사를 통과하고 starOdds가 빈 배열이다', () => {
    expect(() => initQuestData()).not.toThrow();
    expect(getCatchProConfig().starOdds).toEqual([]);
  });
});

describe('questDataFile', () => {
  test('dev 데이터를 쓰고 .dev.json이 있으면 그 파일을 읽는다', () => {
    expect(questDataFile('catch-pro.json', true, () => true)).toBe('catch-pro.dev.json');
  });

  test('dev 데이터를 안 쓰면 .dev.json이 있어도 원래 파일을 읽는다', () => {
    expect(questDataFile('catch-pro.json', false, () => true)).toBe('catch-pro.json');
  });

  test('.dev.json이 없으면 원래 파일을 읽는다', () => {
    expect(questDataFile('catch-pro.json', true, () => false)).toBe('catch-pro.json');
  });
});

describe('dev 퀘스트 데이터', () => {
  test('부팅 검사를 통과한다', () => {
    expect(() => initQuestData({ useDevData: true })).not.toThrow();
  });

  test('catch-pro는 starOdds가 1줄 이상이고 rerollCost가 숫자다', () => {
    initQuestData({ useDevData: true });
    const config = getCatchProConfig();
    expect(config.starOdds.length).toBeGreaterThan(0);
    expect(typeof config.rerollCost).toBe('number');
  });
});

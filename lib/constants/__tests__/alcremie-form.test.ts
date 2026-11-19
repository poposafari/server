jest.mock('../../utils/master-data', () => ({ MasterData: {} }));

import { ALCREMIE_FORM_IDS, ALCREMIE_FORM_PRICE, isAlcremie, isAlcremieFormId } from '../alcremie-form';

describe('alcremie form ids', () => {
  it('lists 63 forms from 0869 to 0869-62', () => {
    expect(ALCREMIE_FORM_IDS).toHaveLength(63);
    expect(ALCREMIE_FORM_IDS[0]).toBe('0869');
    expect(ALCREMIE_FORM_IDS[62]).toBe('0869-62');
  });
  it('prices a change at 500', () => {
    expect(ALCREMIE_FORM_PRICE).toBe(500);
  });
  it('accepts only the 63 form ids', () => {
    expect(isAlcremieFormId('0869-62')).toBe(true);
    expect(isAlcremieFormId('0869-63')).toBe(false);
    expect(isAlcremieFormId('0869-gmax')).toBe(false);
    expect(isAlcremieFormId('869')).toBe(false);
  });
  it('treats unpadded and form ids as alcremie', () => {
    expect(isAlcremie('869')).toBe(true);
    expect(isAlcremie('0869-5')).toBe(true);
    expect(isAlcremie('0869-gmax')).toBe(false);
    expect(isAlcremie('0868')).toBe(false);
  });
});

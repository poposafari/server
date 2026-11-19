jest.mock('../../utils/master-data', () => ({
  MasterData: {
    getAllPokemonIds: () => ['744', '0745', '0745-midnight', '869', '0869-3', '0869-gmax'],
  },
}));

import { initPokedexList, pokedexIdsToRegister } from '../pokedex-list';

describe('pokedexIdsToRegister', () => {
  beforeAll(() => {
    initPokedexList();
  });

  it('adds the base row when the form has no pokedex row of its own', () => {
    expect(pokedexIdsToRegister('0869-3')).toEqual(['0869-3', '0869']);
  });

  it('keeps a form that already has its own pokedex row', () => {
    expect(pokedexIdsToRegister('0745-midnight')).toEqual(['0745-midnight']);
  });

  it('keeps a base id as is', () => {
    expect(pokedexIdsToRegister('0869')).toEqual(['0869']);
  });
});

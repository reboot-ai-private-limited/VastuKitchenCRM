import { describe, expect, it } from 'vitest';
import { brochureVariables } from './waAgentProposalMessenger.adapter.js';

describe('brochureVariables', () => {
  it('defaults body.1 to the first name and sets button slots to the encoded link code', () => {
    expect(brochureVariables({ 'body.2': 'Kitchens', 'button.0.1': '' }, 'Anita', 'a b/c')).toEqual(
      {
        'body.1': 'Anita',
        'body.2': 'Kitchens',
        'button.0.1': 'a%20b%2Fc',
      },
    );
    expect(brochureVariables({ 'body.1': 'Mr Sen' }, 'Anita', 'tok')).toEqual({
      'body.1': 'Mr Sen',
    });
  });
});

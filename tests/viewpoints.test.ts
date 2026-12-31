import { describe, expect, it } from 'vitest';
import { initialGlobals, newSource, quickViewpoints } from '../src/domain';

describe('quick viewpoint choices', () => {
  const story = newSource('Viewpoints', 'story', initialGlobals().settings);
  story.partnership.characters = [
    { name: 'Nell', owner: 'author' }, { name: 'Jo', owner: 'coauthor' }, { name: 'Mina', owner: 'author' },
    { name: 'Oren', owner: 'author' }, { name: 'Pia', owner: 'author' },
  ];

  it.each([
    [[], ['Nell', 'Mina', 'Oren']],
    [['Pia'], ['Pia', 'Nell', 'Mina']],
    [['Oren', 'Pia', 'Mina'], ['Oren', 'Pia', 'Mina']],
    [['Jo', 'Pia', 'Pia', 'Removed', ''], ['Pia', 'Nell', 'Mina']],
  ])('keeps valid recency %j and fills from eligible roster order', (recent, expected) => {
    const original = [...recent];
    expect(quickViewpoints(story, recent)).toEqual(expected);
    expect(recent).toEqual(original);
  });

  it('respects changes to ownership and leaves Narrator to the permanent option', () => {
    const next = structuredClone(story);
    next.partnership.selectedViewpoint = '';
    next.partnership.characters = [{ name: 'Nell', owner: 'coauthor' }, { name: 'Jo', owner: 'author' }];
    expect(quickViewpoints(next, ['Nell'])).toEqual(['Jo']);
    next.partnership.characters = [];
    expect(quickViewpoints(next, ['Jo'])).toEqual([]);
  });
});

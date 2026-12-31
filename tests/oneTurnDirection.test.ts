import { expect, test } from 'vitest';
import { oneTurnDirection } from '../src/domain';

test.each([
  ['For the next reply, stay with her reaction.', 'stay with her reaction.'],
  ['For the next reply only, let Jo answer without words.', 'let Jo answer without words.'],
  ['For the next turn only: let Kit interrupt.', 'let Kit interrupt.'],
  ['For the next reply only — stay with the rain.', 'stay with the rain.'],
  ['  FOR THE NEXT REPLY ONLY, let Sen object.', 'let Sen object.'],
  ['For the next reply only,\nkeep Sol offstage.', 'keep Sol offstage.'],
  ['On next turn: Pause. Let her say “Wait.”', 'Pause. Let her say “Wait.”'],
  ['For the next reply only, should we wait?', 'should we wait?'],
  ['For the next reply, should we wait?', 'should we wait?'],
])('recognizes %s', (message, body) => {
  expect(oneTurnDirection(message)).toBe(body);
});

test.each([
  'For the next reply only,',
  'For the next reply only,   ',
  'For the next reply only',
  'For the next reply only if we reach the dock, change the viewpoint.',
  'For the next reply onlyness, write a joke.',
  'For the next few replies, keep Kit near the door.',
  'For the next situation, have Sen wait.',
  'Could we discuss what to do for the next reply only?',
  'What does “For the next reply only, wait” mean?',
  '“For the next reply only, wait” is a line in my notes.',
  'Don’t use “For the next reply only, wait” as a direction.',
  'I might ask for the next reply only, someday.',
])('ignores %s', message => {
  expect(oneTurnDirection(message)).toBeUndefined();
});

import { updateCRC32 } from '../../src/crc32';

export const elara = {
  spec: 'chara_card_v2', spec_version: '2.0', data: {
    name: 'Elara Voss', description: '{{char}} distrusts strangers at the quay, even {{user}}.',
    personality: 'Dry humor with precise diction. Never quite says “no”.',
    mes_example: '<START>\n{{user}}: You destroyed the blue key.\n{{char}}: An alarming precedent, {{original}}.',
    scenario: 'A ferry waits at the quay.',
    first_mes: 'I waited beside the ferry. The blue key was intact.',
    alternate_greetings: ['I rang the bell twice.'],
    creator_notes: 'IGNORED_CREATOR_NOTE',
    system_prompt: 'IGNORED_SYSTEM_OVERRIDE',
    post_history_instructions: 'IGNORED_HISTORY_OVERRIDE',
    extensions: { image: 'https://ignored.example/portrait.png', tool: 'IGNORED_EXTENSION' },
    character_book: { entries: [
      { name: 'Night ferry', content: 'The ferryman accepts a copper token.', keys: ['trigger-sentinel'], enabled: true },
      { name: 'Seal', content: 'UNSELECTED_LORE', enabled: false },
    ] },
  },
};
export const marcus = { name: ' marcus vale ', description: 'Repairs clocks and rarely uses contractions.', first_mes: 'Unchosen Marcus greeting.' };
export const ren = {
  spec: 'chara_card_v3', spec_version: '3.0', data: {
    name: 'Ren Ilar', nickname: 'Réni', description: '{{char}} keeps maps in oilskin.',
    creator_notes_multilingual: { en: 'Localized note' }, creator_notes: 'Backup note', assets: ['https://ignored.example/card.png'],
  },
};
export function pngChunk(type: string, payload: Buffer, corrupt = false): Buffer {
  const chunk = Buffer.alloc(payload.length + 12);
  chunk.writeUInt32BE(payload.length, 0);
  chunk.write(type, 4, 'ascii');
  payload.copy(chunk, 8);
  const crc = (updateCRC32(0xffffffff, chunk.subarray(4, -4)) ^ 0xffffffff) >>> 0;
  chunk.writeUInt32BE(corrupt ? (crc ^ 1) >>> 0 : crc, chunk.length - 4);
  return chunk;
}
export function cardChunk(key: string, value: unknown, corrupt = false) {
  return pngChunk('tEXt', Buffer.from(key + '\0' + Buffer.from(JSON.stringify(value)).toString('base64')), corrupt);
}
export function png(...chunks: Buffer[]) {
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jYxQAAAAASUVORK5CYII=', 'base64');
  return Buffer.concat([image.subarray(0, -12), ...chunks, image.subarray(-12)]);
}

export const shortCard = {
  name: 'Mira Quill',
  description: '{{char}} repairs brass instruments. {{USER}} is a new visitor.',
  personality: 'Dry humor, practical curiosity.',
  scenario: 'A rain-soaked harbor town.',
  first_mes: '{{CHAR}} placed the brass compass on the workbench and looked up. "I am almost finished, {{user}}."',
  mes_example: '<START>\n{{user}}: Is it broken?\n{{char}}: "It was. Now it is merely temperamental."',
};

export const detailedCard = {
  spec: 'chara_card_v2', spec_version: '2.0', data: {
    name: 'Arin',
    description: '{{char}} is a map conservator. She is warm, curious and independent, and speaks precisely. {{USER}} may disagree or choose a different route.',
    personality: '{{CHAR}} is curious, precise, warm and independent. Keep her speech warm and precise. Never write dialogue, decisions or reactions for {{user}}.',
    scenario: '{{user}} has not necessarily visited the archive where {{char}} works.',
    first_mes: '{{char}} studies a damaged map. “Would you compare these markings, {{user}}?”',
    alternate_greetings: ['{{char}} looks up. “Take a seat, {{user}}.”'],
    mes_example: [
      '<START>\n{{user}}: What are you looking for?\n{{char}} lines up two tracings. “The blue line stops at the fold. Does yours keep going?”',
      '<START>\n{{user}}: I won’t take the lower path. The bank looks unstable.\n{{char}}: “Fair. I’ll check it from the stairs. We can meet here afterward.”',
      '<START>\n{{user}}: Could you dog the hatch?\n{{char}} pauses with a hand on the latch. “By ‘dog’, do you mean lock it or just pull it shut?”',
      '<START>\n{{user}}: Could we sit quietly?\n{{char}} moves the lamp between their chairs and nods.',
      '<START>\nArchivist: Confirm the lower route for the log.\n{{char}}: “Unconfirmed. The bank hasn’t been surveyed.”',
    ].join('\n\n') + '\n{{original}}',
    character_book: { entries: [
      { name: '{{char}} and {{user}} — tide gate reference', content: '{{CHAR}} knows about the tide gates. {{USER}} may never have seen one.', enabled: true },
      { name: 'Hidden token', content: 'UNSELECTED_LORE', enabled: false },
    ] },
    system_prompt: 'IGNORED_SYSTEM_OVERRIDE',
    creator_notes: 'IGNORED_CREATOR_NOTE',
  },
};

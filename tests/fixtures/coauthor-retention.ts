import { backgroundBasis, newBackgroundPart } from '../../src/background';
import { anchorOf, type Derived, type Message, type Source, type Turn } from '../../src/domain';

export const charter = 'The story follows Iona, an apprentice bridge rigger. Keep her choices consequential.';
export const futureAuthor = 'He won’t. Make a note of that.';
export const futureReferent = 'Rell will find some way to answer having his seal mocked in the gallery.';
export const futureIdea = 'Foreman Rell will respond to the public mockery of his seal. Leave the form and timing of his response open.';
export const existingIdea = 'An apprentice who cannot read the route board navigates by the changing wind bells.';

const districts = [
  ['Tallowbank', 'sounded hollow after rain', 'leather washer', 'bell tower', 'sluice inspector'],
  ['Orchard Wall', 'cast a green shadow across the quay', 'cracked orchard tile', 'retaining wall', 'tenement steward'],
  ['Glass Reach', 'kept the ferry out of crosswinds', 'stranded float', 'old ropewalk', 'night ferryman'],
  ['Seven Steps', 'hid the lowest stair before dawn', 'chalked cog', 'flood stair', 'fish seller'],
  ['Pumice Yard', 'trapped silt against the west bank', 'oiled ledger strap', 'cable cradle', 'second rigger'],
  ['Salt Bend', 'put the schoolroom above the flood mark', 'tin cup with a folded rim', 'signal mast', 'relief teacher'],
  ['Round Weir', 'left a sheltered place for barges to turn', 'brass shutter pin', 'weighhouse', 'market porter'],
  ['Pen Gate', 'kept the customs path dry', 'cut glove', 'river gate', 'customs deputy'],
] as const;
const findings = [
  'The dry-season weights were certified. Daro’s doubts concerned the spring trade figures and he never disputed the weights themselves.',
  'Cracks ran along the face of the stone. Patches from that winter were limewashed so they could be identified after the next flood.',
  'Households reported night trespasses by lowering a loop of rope from a window. The gesture went out of use after a ferryman signaled for help and nobody came.',
  'The titles in the ledger referred to shifts, and a worker could be named as apprentice and foreman on the same day.',
  'The lantern tariff was an informal bargain. Villagers who repaired a stair could carry their own oil, even on market days.',
  'The commission was told that the banks had always been stable. Older drawings show one warehouse entrance now stranded in midair.',
  'On feast nights the practice was to bring food to whoever had drawn the coldest watch. The superintendent believed that this was paid work.',
  'Widows could transfer a license once without an interview. The licensing court considered children to be residents even when they lived on boats.',
  'A red seal was ordinary wax over a fabric tie. A distinct broken impression could be used to tell who had opened a gate receipt.',
  'The nightly whistle came from the glass furnace. Ferry crews used bells because the whistle could be mistaken for a wind warning.',
  'The complaint about the unfair vote remained undated. The only witness was off duty and refused to describe the speaker’s face.',
] as const;

function longContext(source: Source) {
  const sections = Array.from({ length: 83 }, (_, index) => {
    const [district, feature, object, structure, role] = districts[index % districts.length];
    const year = 12 + Math.floor(index / districts.length);
    return `Survey of ${district}, year ${year}. The ${structure} ${feature}. ${findings[index % findings.length]} The surveyor sketched the ${object} beside the current gauge because the ${role} thought it had been left as a warning. In a later account the same object appeared in a list of discarded repairs. Neither witness named the person who put it there. The handwritten notes were tied inside the copy for the district and the other copy was left unsigned. Families still refer to that particular survey by the name of the ${role}, even though the district clerk was the person who recorded most of the interviews.`;
  });
  const background = [newBackgroundPart('Bridge district surveys', sections.join('\n\n'), 'paste')];
  const historical = { id: background[0].id, revision: background[0].revision };
  const backgroundBrief: Source['backgroundBrief'] = {
    revision: 'survey-brief', version: 1, basis: backgroundBasis({ ...source, background }),
    sections: [
      { id: 'trade', title: 'Weights and spring trade', description: 'Distinguish two disputes.',
        text: 'Daro questioned the spring trade figures. The weights themselves had been certified. Keep his doubts specific to the dates and receipts he could inspect.',
        references: [{ ...historical, passage: 1 }] },
      { id: 'seals', title: 'Who saw a gate receipt?', description: 'Material evidence and personal knowledge.',
        text: 'Broken impressions can suggest a receipt was opened. A damaged mark alone leaves the reader’s identity uncertain.',
        references: [{ ...historical, passage: 9 }] },
    ],
    corrections: [], coverage: { complete: true, ranges: [{ source: historical, first: 1, last: sections.length }] },
  };
  return { background, backgroundBrief };
}

const olderDiscussion = [
  ['author', 'Do you think Daro will let the registrar see that he doubts the spring trade figures?'],
  ['partner', 'I doubt he will. I’d let him count the crossings privately for now.'],
  ['author', 'Leave the trade figures alone for this scene. Let’s talk about the hearing instead.'],
] as const;

export function retentionContext(base: Source, partnerLine: string, workspace: 'writing' | 'brainstorm', length: 'short' | 'long') {
  const turns: Turn[] = [
    'Iona brought the work roster up from the bridge. Outside the lamp room she shook out her sleeves, and one of the lead tickets hit the plank floor. It wasn’t hers. On the back someone had drawn a wet line under the date.',
    'Suri and Iona waited across from the toll bench. Suri made a game of guessing which board would creak next. When the ledger arrived she stopped in the middle of a number and pulled her work gloves back on.',
    'Daro helped the registrar separate two pages that had dried together. He never took his hand off the page with the spring totals. Iona watched him square the edges of the book before he returned it.',
    'At the hearing someone flattened the foreman’s red seal with a thumb and stamped the impression into a bowl of flour. The gallery laughed. Rell picked up the bowl and returned it to the biscuit seller without spilling any.',
  ].slice(length === 'long' ? 0 : -1).map((prose, index) => ({ id: `turn-${index}`, version: `version-${index}`, mode: 'write', input: '', pov: 'Iona', prose }));
  const source = { ...base, foundation: charter, turns, facts: [{ id: 'old-fact', text: 'Only the registrar can issue new work tickets.' }] };
  const anchor = anchorOf(source);
  const mostRecent: Message = { id: 'latest-partner', kind: 'partner', text: partnerLine, at: 4, anchor };
  const prior = length === 'long' ? olderDiscussion.map(([kind, text], index) => ({ id: `old-${index}`, kind, text, at: index, anchor })) : [];
  const derived: Derived = { batches: [{ sources: [turns[0].version], notes: ['Iona found a lead ticket with a wet line under the date.'] }] };
  return { source: { ...source, ...(length === 'long' && longContext(source)), [workspace]: [...prior, mostRecent] }, derived };
}

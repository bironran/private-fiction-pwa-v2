import type { Message, Source } from './domain';

export const sketchKinds = ['person', 'animal', 'place'] as const;
export const sketchLevels = ['detailed', 'brief'] as const;
export type SketchRow = { id: string; name: string; kind: typeof sketchKinds[number]; level: typeof sketchLevels[number]; focus: string };
export type SketchJob = { level: SketchRow['level']; rows: SketchRow[]; question: string };
export type SketchSubmission = { id: string; author: Message; reply: Message; title: string; text: string };

const briefLimit = 5;
const lineBreak = /[\r\n\u2028\u2029]/u;
const detail: Record<SketchRow['kind'], string> = {
  person: 'Give a recognizable appearance and way of moving. Let us hear the grain, pitch or pace of the voice, and how it changes with a listener or fatigue. Add a small physical habit or everyday trace where useful.',
  animal: 'Give distinctive markings or shape, the gait or sound of movement, and another physical impression such as warmth, smell, breath, weight or texture. Keep behavior plausible for this world.',
  place: 'Give a sense of layout and light, then choose telling sounds, smells, surfaces, heat, vibration, pressure or a taste in the air. Show how a person using the space would register a detail.',
};

const subject = (row: SketchRow) => `${row.name} (${row.kind})`;
const heading = (row: SketchRow, index: number) => `${index + 1}. ${subject(row)}`;
export const sketchLabel = (row: SketchRow) => row.name + (row.focus ? ` · ${row.focus}` : '');
export const sketchTitle = (row: SketchRow) => sketchLabel(row).slice(0, 120).replace(/[\uD800-\uDBFF]$/u, '').trim();
export const sketchWording = (text: string) => text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
export const sketchRequestCount = (rows: readonly SketchRow[]) =>
  rows.filter(row => row.level === 'detailed').length + Math.ceil(rows.filter(row => row.level === 'brief').length / briefLimit);

export function sketchRowProblem(row: SketchRow) {
  if (!row.name.trim() || row.name.trim().length > 100 || lineBreak.test(row.name)) return 'Enter a subject name on one line (up to 100 characters).';
  if (!sketchKinds.includes(row.kind) || !sketchLevels.includes(row.level) || !row.id) return 'Check the category and level.';
  if (lineBreak.test(row.focus) || row.focus.length > 32_000) return 'Use one line for this sketch’s focus.';
}

export function sensoryQuestion(rows: SketchRow[], kind: Source['kind'], focus: string): SketchJob {
  const [row] = rows;
  const lines = row.level === 'detailed' ? [
    `Sketch the sensory details of ${subject(row)} in a short, vivid Background passage. Keep this subject at the center.`,
    detail[row.kind],
    row.focus && `Focus this sketch on ${row.focus}. Let this focus guide which details to include.`,
    'Where useful, show a variation with circumstances or something a regular would notice only if it changed. About three to five sentences is plenty.',
  ] : [
    'Give each listed subject its own brief sensory sketch. Use one or two sentences per entry and choose a couple of distinguishing details. Vary the details across the list.',
    'For a person try appearance, movement or the sound of their voice. For an animal try gait, markings, sound or weight. For a place try light, sound, smell, texture or temperature.',
    'Start each entry with its exact numbered heading below on a separate line, without Markdown. Put the description on the next line. Leave a blank line between entries. Honor each local focus without copying the focus line. Repeated names request separate sketches. Cover every number once.',
    rows.map((item, index) => heading(item, index) + (item.focus ? `\nFocus for this entry: ${item.focus}` : '')).join('\n\n'),
  ];
  const frame = kind === 'story' ? 'Use what the retained story establishes at this point.' : 'Use what we have decided for this story.';
  const question = [...lines,
    frame + ' Preserve established details, uncertainty and who knows what. Respect what the observer can sense. Offer concrete additions as possibilities. Keep deliberate gaps open. Give notes only, without deciding actions, creating events or making changes.',
    focus.trim() && `My focus for these sketches\n${focus.trim()}`,
  ].filter(Boolean).join('\n\n');
  return { level: row.level, rows, question };
}

export function sensoryPlan(rows: readonly SketchRow[], kind: Source['kind'], focus: string) {
  if (focus.length > 32_000) throw new Error('Shorten the shared focus to 32,000 characters.');
  const ids = new Set<string>();
  const clean = rows.map(row => {
    const problem = sketchRowProblem(row);
    if (problem) throw new Error(problem);
    if (ids.has(row.id)) throw new Error('Each sketch must have its own row.');
    ids.add(row.id);
    return { ...row, name: row.name.trim(), focus: row.focus.trim() };
  });
  const jobs = clean.flatMap(row => row.level === 'detailed' ? [sensoryQuestion([row], kind, focus)] : []);
  const brief = clean.filter(row => row.level === 'brief');
  for (let remaining = Math.ceil(brief.length / briefLimit); remaining > 0; remaining--) {
    jobs.push(sensoryQuestion(brief.splice(0, Math.ceil(brief.length / remaining)), kind, focus));
  }
  return jobs;
}

export function readSensoryReply(job: SketchJob, raw: string) {
  if (job.level === 'detailed') return { passages: [{ row: job.rows[0], text: raw.trim() }], unmatched: false };
  const expected = new Map(job.rows.map((row, index) => [heading(row, index), row.id]));
  const found = new Map<string, string>();
  const seen = new Set<string>();
  let unmatched = false;
  for (const block of raw.replace(/\r\n?/gu, '\n').trim().split(/\n[ \t]*\n+/u)) {
    const lines = block.split('\n');
    const id = expected.get(lines[0].trim());
    // Even a malformed block can repeat a known heading. Keep both copies unassigned.
    for (const line of lines) {
      const named = expected.get(line.trim());
      if (!named) continue;
      if (seen.has(named) || named !== id) { found.delete(named); unmatched = true; }
      else if (lines.length === 2 && lines[1].trim() && !/^\s*\d+\.\s/u.test(lines[1])) found.set(named, lines[1].trim());
      else unmatched = true;
      seen.add(named);
    }
    if (!id) unmatched = true;
  }
  return { passages: job.rows.flatMap(row => {
    const text = found.get(row.id);
    return text ? [{ row, text }] : [];
  }), unmatched };
}

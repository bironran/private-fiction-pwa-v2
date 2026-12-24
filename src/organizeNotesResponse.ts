import { z } from 'zod';
import type { NotePacket, NoteResult } from './organizeNotes';
import { readCharacterMentions } from './storySketch';
import { readTopics } from './storyBuilderTopics';

// Hosting's CSP disallows Zod's runtime code generation.
z.config({ jitless: true });

const wording = z.string().trim().min(1);
const from = z.array(z.string()).min(1).max(4);
const observation = z.object({
  type: z.enum(['decision', 'correction', 'possible', 'reference', 'uncertain']),
  claim: wording.max(1200), from, revises: from.optional(),
}).strict();
const note = z.object({ text: wording.max(1200), from, title: wording.max(120).optional(),
  compare: z.string().optional(), suggested: z.boolean().optional() }).strict();
const finding = z.object({ kind: z.enum(['conflict', 'missing', 'suggestion']),
  document: z.enum(['foundation', 'opening']).optional(), passage: wording.max(1200).optional(), from, reason: wording.max(1200), direction: wording.max(1200) }).strict();
export function decodeNoteResult(job: NotePacket, value: Record<string, unknown>): NoteResult {
  const result: NoteResult = { observations: [], topics: [], notes: [], findings: [], issues: 0 };
  const document = job.input.document;
  const reader = job.product === 'read' || job.product === 'reconcile';
  const key = reader ? 'observations' : document ? 'findings' : 'notes';
  if (!Array.isArray(value[key]) || Object.keys(value).some(field => field !== key && !((job.product === 'read' || job.product === 'facts') && (field === 'topics' || field === 'characterMentions')))) {
    throw new Error('The response did not match this review step.');
  }
  const excerpts = new Map(job.input.excerpts?.map(row => [row.alias, row]));
  const refs = new Set([...excerpts.keys(), ...(job.input.evidence ?? []).flatMap(row => [...row.from, ...row.revises ?? []]),
    ...job.input.authority?.facts.map(fact => fact.alias) ?? []]);
  const validRefs = (aliases: string[]) => aliases.every(alias => refs.has(alias));
  const authority = (aliases: string[]) => aliases.some(alias =>
    job.input.authority?.facts.some(fact => fact.alias === alias) ||
    excerpts.get(alias)?.role === 'author' && ['author', 'ordinary'].includes(excerpts.get(alias)!.authority));
  const rows = value[key];
  const max = reader ? 120 : 80;
  if (rows.length > max) result.issues += rows.length - max;
  for (const input of rows.slice(0, max)) {
    if (reader) {
      const parsed = observation.safeParse(input);
      if (parsed.success && validRefs(parsed.data.from) && (!parsed.data.revises || validRefs(parsed.data.revises))) result.observations.push(parsed.data);
      else result.issues++;
    } else if (document) {
      const parsed = finding.safeParse(input);
      const row = parsed.data;
      const saved = job.input.documents![document];
      const position = row?.passage ? saved.indexOf(row.passage) : -1;
      if (!row || (row.document && row.document !== document) || !validRefs(row.from) || row.kind !== 'suggestion' && !authority(row.from) ||
        row.kind === 'conflict' && !row.passage ||
        row.passage && (position < 0 || position !== saved.lastIndexOf(row.passage))) result.issues++;
      else result.findings.push(row);
    } else {
      const parsed = note.safeParse(input);
      const row = parsed.data;
      if (!row || !validRefs(row.from) || row.compare && (job.product !== 'facts' ||
          !job.input.authority?.facts.some(fact => fact.alias === row.compare)) ||
          job.product === 'background' && !row.title) result.issues++;
      else result.notes.push({ ...row, suggested: job.product === 'facts' && (row.suggested || !authority(row.from)) || undefined });
    }
  }
  if ((job.product === 'read' || job.product === 'facts') && Array.isArray(value.topics)) for (const row of value.topics) {
    const parsed = z.object({ topic: z.string(), from }).safeParse(row);
    const topic = readTopics([parsed.data?.topic])[0];
    if (topic && parsed.data && validRefs(parsed.data.from)) result.topics.push({ topic, from: parsed.data.from });
  }
  if (job.mentions) result.characterMentions = readCharacterMentions(value.characterMentions, alias => job.mentions?.get(alias));
  return result;
}

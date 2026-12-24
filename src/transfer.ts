import { topicOrder } from './storyBuilderTopics';
import { remapSceneObservation, remapSceneSummary, resolveScenes, retainedSceneObservation, sceneBasis } from './scenes';
import { resolveBackgroundReference } from './background';
import { acceptedPlanning, detailReviewLimit } from './planning';
import { makeVault, unlockVault, VaultCipher } from './crypto';
import { decodeHeader, decodeRecord, encodeHeader, encodeRecord, type WireEnvelope, type WireHeader } from './recordWire';
import { unzipSync } from 'fflate';
import { z } from 'zod';
import { compatibleBatches, conversationModes, currentSummaryRevision, foundationFields, id, ideaModes, ideaScopes, initialGlobals, memoryAdditions, memoryEvent, newSource, remapSourceIds, retainedConversation, storyIdRemapper, usesDiscussionAuthority, usesPlanningAuthority, usesSceneAuthority, usesStoryBuilderAuthority, type Derived, type IdeaType, type Source, type Voice } from './domain';

z.config({ jitless: true });

const text = z.string();
const tag = z.string().min(1).max(256);
const mode = z.enum(['write', 'instruct']);
const state = z.enum(['now', 'later', 'done']);
const ideaType = z.enum(Object.keys(ideaScopes) as IdeaType[]).optional().catch(undefined);
const anchor = z.object({ version: tag.nullable(), ordinal: z.number().int().nonnegative(), preview: text });
const backgroundLabel = z.string().min(1).max(1024);
const stamp = z.object({ id: tag, revision: tag });
const backgroundPartSchema = stamp.extend({
  title: backgroundLabel, path: backgroundLabel.optional(), text: text.refine(value => !!value.trim()),
  origin: z.enum(['paste', 'file', 'supplement']),
});
const backgroundReferenceSchema = stamp.extend({ passage: z.number().int().positive() });
const backgroundSectionSchema = z.object({
  id: tag, title: z.string().min(1).max(180), description: z.string().max(500),
  text: text.refine(value => !!value.trim() && value.length <= 32_000), references: z.array(backgroundReferenceSchema).max(32),
});
const backgroundCorrectionSchema = z.object({ target: tag, title: backgroundLabel, text: z.string().max(32_000) });
const basis = z.object({ parts: z.array(stamp), foundation: text });
const footprint = z.object({ source: stamp, first: z.number().int().positive(), last: z.number().int().positive() })
  .refine(range => range.first <= range.last);
const backgroundBriefSchema = z.object({
  revision: tag, version: z.number().int().positive(), basis,
  sections: z.array(backgroundSectionSchema).max(24).refine(sections => new Set(sections.map(item => item.id)).size === sections.length),
  corrections: z.array(backgroundCorrectionSchema).refine(corrections => new Set(corrections.map(item => item.target)).size === corrections.length),
  coverage: z.object({ complete: z.boolean(), ranges: z.array(footprint) }),
});
const scenePosition = z.object({ turnId: tag, version: tag, field: z.enum(['input', 'prose']), at: z.number().int().nonnegative() });
const sceneLink = z.object({ id: tag, witness: scenePosition });
const start = z.enum(['this-scene', 'next-scene', 'upcoming', 'later-story', 'maybe']);
const timingChoice = z.object({ kind: start, description: z.string().max(300).optional(), automatic: z.boolean().optional(), planId: tag.optional() });
const ideaTiming = timingChoice.extend({ origin: sceneLink.optional(), scheduledAt: scenePosition.optional() });
const replacement = z.object({ id: tag, expectedRevision: tag });
const ideaFields = z.object({ id: tag, text, state, proposal: tag.optional(), source: tag.optional(), updated: z.number(),
  duration: z.enum(['few-turns', 'scene', 'permanent']).optional(), startsAfter: tag.nullable().optional(), ideaType, revision: tag.optional(), timing: ideaTiming.optional(),
  conditionDecision: z.discriminatedUnion('mode', [z.object({ mode: z.literal('auto'), revision: tag }),
    z.object({ mode: z.literal('defer'), revision: tag, version: tag })]).optional(),
  activation: z.object({ ruleRevision: tag.optional(), scene: sceneLink.optional(), firstUsed: tag.optional(), usedAt: scenePosition.optional(), usedTurns: z.array(tag).max(3).optional() }).optional(),
  role: z.literal('director').optional(), pendingReview: z.literal(true).optional(), replaces: replacement.nullable().optional(), replacedBy: tag.optional() });
const idea = ideaFields.extend({ swap: z.object({ predecessor: ideaFields, retiredRevision: tag, successorRevision: tag }).optional() });
const backgroundChange = z.object({ id: tag, text, basis });
const ideaProposal = z.object({ id: tag, kind: z.literal('idea'), text, target: tag.optional(), before: text.optional(), beforeState: state.optional(), state, ideaType, beforeRevision: tag.optional(),
    timing: timingChoice.optional(), timingReview: z.literal(true).optional(), planRevision: tag.optional(),
    basis: z.object({ scene: sceneLink, end: scenePosition }).optional(), duration: z.enum(['few-turns', 'scene', 'permanent']).optional(),
    role: z.literal('director').optional(), replaces: replacement.optional() });
const savedDocument = z.object({ field: z.enum(['foundation', 'opening']), revision: tag.optional(), witness: tag });
const proposal = z.discriminatedUnion('kind', [
  ideaProposal,
  z.object({ id: tag, kind: z.literal('foundation'), text, before: text, whole: z.literal(true).optional(), documentGuard: savedDocument.optional() }),
  z.object({ id: tag, kind: z.literal('opening'), text, before: text, whole: z.literal(true).optional(), documentGuard: savedDocument.optional() }),
  z.object({ id: tag, kind: z.literal('fact'), text }),
  z.object({ id: tag, kind: z.literal('next'), text }),
  backgroundChange.extend({ kind: z.literal('background-supplement'), title: z.string().min(1).max(120).optional() }),
  backgroundChange.extend({ kind: z.literal('background-replace'), target: tag, revision: tag, before: text }),
  backgroundChange.extend({ kind: z.literal('background-brief'), target: tag, brief: tag, before: text, references: z.array(backgroundReferenceSchema).max(32) }),
]);
const discourseRef = z.object({ message: tag, revision: tag.optional(), proposal: tag });
const planning = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ordinary') }),
  z.object({ kind: z.literal('setup'), scope: z.enum(['foundation', 'opening', 'both']), origin: discourseRef.optional(), saved: savedDocument.optional(),
    mode: z.enum(['fresh', 'edit']).optional(), retryOf: tag.optional(),
    directions: z.string().max(2000).optional(), keepWords: z.string().max(240).optional(), reviewAuthority: z.string().max(256).optional() }),
  z.object({ kind: z.literal('proposal-discussion'), origin: discourseRef.optional(), saved: savedDocument.optional(), directions: z.string().max(2000).optional() }),
]);
const discussionSpan = z.object({ message: tag, revision: tag.optional(), witness: tag,
  start: z.number().int().nonnegative().optional(), end: z.number().int().nonnegative().optional() });
const reviewCoverage = z.object({ direct: z.array(discussionSpan), via: z.array(tag), missing: z.number().int().nonnegative(),
  copied: z.literal(true).optional() });
const reviewRange = z.object({ first: tag, last: tag, start: z.number().int().nonnegative().optional(), end: z.number().int().positive().optional() });
const detailReview = z.object({ basis: z.string().max(256), partial: z.literal(true).optional(), reviewSummaryEdit: z.literal(true).optional(),
  rows: z.array(z.object({ id: tag, text: z.string().min(1).max(1200), from: z.array(discussionSpan).min(1).max(4), compare: tag.optional(), wordingCheck: z.literal(true).optional(), suggested: z.literal(true).optional() })).max(detailReviewLimit)
    .refine(rows => new Set(rows.map(row => row.id)).size === rows.length),
});
const message = z.object({ id: tag, kind: z.enum(['author', 'partner', 'epoch', 'summary', 'imported']), text, at: z.number(),
  anchor: anchor.optional(), post: tag.optional(), proposals: z.array(proposal).max(4).optional(),
  undoneIdeas: z.array(ideaProposal).optional(), idea: tag.optional(), revision: text.optional(), replyTo: tag.optional(), turnId: tag.optional(),
  planning: planning.optional(), rewriteDirections: z.string().max(2000).optional(),
  detailReview: detailReview.optional(), coverage: reviewCoverage.optional(),
  characterMentions: z.array(z.object({ name: z.string().min(1).max(100), from: discussionSpan })).max(8).optional(),
  summaryEdited: z.literal(true).optional(),
  topicEvidence: z.array(z.object({ topic: z.enum(topicOrder), from: z.array(discussionSpan).min(1).max(4) })).max(28).optional(),
  topicsDiscussed: z.array(z.enum(topicOrder)).max(topicOrder.length).optional(),
  discussionSource: z.enum(['brief', 'adaptation', 'scene']).optional() });
const sceneCut = z.object({ id: tag, ref: z.string().regex(/^(?:s\d+)?p\d+$/u).max(20).optional(),
  position: scenePosition, title: z.string().max(100).optional(), previousTitle: z.string().max(100).optional(),
  late: z.object({ version: tag, turnId: tag, message: tag.optional() }).optional(),
  planMatch: z.object({ id: tag, revision: tag }).optional() });
const sceneMark = sceneCut.extend({ group: tag.optional(), previousStart: scenePosition.optional(), revision: tag, removed: z.literal(true).optional(), suppresses: z.array(scenePosition).optional(), preview: z.string().max(95).optional() });
const sceneObservation = z.object({ id: tag, version: tag, predecessor: tag.optional(),
  assessment: z.enum(['budget', 'omitted', 'invalid', 'continues', 'detected', 'partial', 'failed', 'pending', 'closed']).optional(), cuts: z.array(sceneCut).max(14),
  proposals: z.array(sceneCut).max(14).optional(), overflow: z.literal(true).optional(),
}).refine(item => (!item.proposals || new Set(item.proposals.map(cut => cut.id)).size === item.proposals.length &&
  item.proposals.every(cut => cut.position.version === item.version)) &&
  (item.assessment !== 'pending' || !item.cuts.length && (item.proposals?.length ?? 0) >= 2));
const sceneSummary = z.object({ id: tag, basis: z.object({ start: scenePosition, end: scenePosition, versions: z.array(tag) }), text: z.string().max(1200), title: z.string().max(100).optional() });
const factSchema = z.object({ id: tag, text, suppresses: text.optional(), suppressesId: tag.optional(), legacy: z.boolean().optional() });
const transferSchema = z.object({
  sceneSummaryEdits: z.array(sceneSummary).optional(),
  sceneMarks: z.array(sceneMark).optional(),
  rootSceneTitle: z.string().max(100).optional(),
  plannedScenes: z.array(z.object({ id: tag, revision: tag, title: z.string().min(1).max(100), description: z.string().max(500).optional() })).optional(),
  plannedSceneLinks: z.array(z.object({ plan: tag, scene: tag, position: scenePosition })).optional(),
  background: z.array(backgroundPartSchema).refine(parts => new Set(parts.map(part => part.id)).size === parts.length).optional(),
  backgroundBrief: backgroundBriefSchema.optional(),
  title: text, kind: z.enum(['story', 'project']), foundation: text,
  partnership: z.object({
    voice: z.enum(['third', 'first', 'second', 'alternating', 'partner-first', 'alternating-fixed', 'alternating-first-second', 'shared-first']),
    tense: z.enum(['text', 'past', 'present']).optional(), fixedViewpoint: tag.optional(), authorViewpoint: tag.optional(),
    selectedViewpoint: tag.or(z.literal('')).optional(),
    agency: z.enum(['minimal', 'shared', 'broad']), limited: z.boolean(),
    characters: z.array(z.object({ name: tag, owner: z.enum(['author', 'coauthor']) })).max(250),
    personality: z.object({ active: tag, definitions: z.record(tag, z.object({ name: tag, description: text })) }),
    participation: z.object({ conversation: z.enum(conversationModes), ideas: z.enum(ideaModes) }).optional(),
  }),
  facts: z.array(factSchema),
  setupRevisions: z.object({ foundation: tag.optional(), opening: tag.optional() }).optional(),
  topicOverrides: z.partialRecord(z.enum(topicOrder), z.boolean()).optional(),
  turns: z.array(z.object({ id: tag, version: tag, input: text, prose: text, pov: tag.or(z.literal('')), mode,
    discussion: tag.optional(), generated: z.literal(true).optional() })),
  ideas: z.array(idea), writing: z.array(message), brainstorm: z.array(message),
  discussionRetirements: z.object({ messages: z.array(tag), posts: z.array(tag) }).optional(),
  receipts: z.array(z.object({ id: tag, proposal, selection: z.enum(['accepted', 'rejected']), object: tag.optional(), text: text.optional(), previous: idea.optional(), source: tag.optional(), factBefore: factSchema.optional(), reviewFrom: z.array(discussionSpan).max(4).optional(), document: z.object({ before: text, after: text, revision: tag.optional() }).optional(),
    backgroundUndo: z.object({ revision: tag, section: backgroundSectionSchema.optional(), correction: backgroundCorrectionSchema.optional(),
      span: z.object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative() }).optional() }).optional() })),
  directions: z.array(z.object({ id: tag, text, consumed: tag.optional() })),
  opening: text, released: z.array(tag), legacy: z.array(text).optional(),
});
const memorySchema = z.object({
  sceneObservations: z.array(sceneObservation).optional(),
  postReceipts: z.array(z.object({ version: tag, predecessor: tag.optional() })).optional(),
  sceneSummaries: z.array(sceneSummary).optional(),
  batches: z.array(z.object({
    sources: z.array(tag), operation: tag.optional(), notes: z.array(text), dependencies: z.array(tag).optional(),
    parts: z.array(z.object({ version: tag, part: z.number().int().nonnegative() })).optional(), sceneStarts: z.array(tag).optional(),
    additions: z.array(z.object({ id: tag, text, lasting: z.boolean().optional() })).optional(),
    changes: z.array(z.object({ target: tag, previous: text, text: text.optional(), lasting: z.boolean().optional() })).optional(),
    fulfilled: z.array(z.object({ id: tag, text })).optional(),
  })),
  fields: z.object({ foundation: text, characters: z.array(text), background: z.object({
    parts: z.array(z.object({ id: tag, revision: tag })), brief: tag.optional(),
  }).optional() }).optional(),
  summary: z.object({ id: tag, text, anchor, current: z.boolean(), coverage: reviewCoverage.optional(), detailReview: detailReview.optional(), range: reviewRange.optional() }).optional(),
});
const styleIds = z.array(z.string().max(64).regex(/^[a-z][a-z0-9-]*$/u)).max(64).optional();
const backupSourceSchema = transferSchema.extend({
  writingInstructions: text.refine(value => Boolean(value.trim())).optional(),
  narrativeStyle: z.strictObject({ profiles: styleIds, suggest: styleIds, omit: styleIds }).optional(),
});
const backupStorySchema = z.object({ source: backupSourceSchema, memory: memorySchema.optional() });
const jsonStorySchema = transferSchema.extend({ memory: memorySchema.optional() });
export type Transfer = z.infer<typeof backupSourceSchema> & { derived?: Derived };
export type PortableStory = { source: Source; derived?: Derived };

function snapshotStory({ source: input, derived }: PortableStory, strict = false): z.infer<typeof backupStorySchema> {
  const source = retainedConversation(input);
  const raw = { source: { ...source, turns: source.turns.map(turn => turn.operation ? { ...turn, generated: true } : turn) }, memory: derived && {
    sceneSummaries: derived.sceneSummaries?.filter(summary => {
      const range = resolveScenes(source, derived).find(summary.id);
      return range && JSON.stringify(sceneBasis(range)) === JSON.stringify(summary.basis);
    }),
    sceneObservations: derived.sceneObservations?.filter(item => source.turns.some((turn, index) => turn.version === item.version && item.predecessor === source.turns[index - 1]?.version)),
    postReceipts: derived.postReceipts?.filter(item => retainedSceneObservation(source, item)),
    batches: compatibleBatches(source, derived), fields: foundationFields(source, derived),
    summary: derived.summary && { ...derived.summary, current: derived.summary.revision === currentSummaryRevision(source, derived, derived.summary.id) },
  } };
  const result = backupStorySchema.parse(raw);
  if (strict) {
    if (derived && Object.keys(derived).some(key => !['batches', 'rebuilding', 'rebuildId', 'fields', 'summary', 'sceneObservations',
      'sceneSummaries', 'ideaOpportunities', 'opportunityCursor', 'postReceipts', 'timingMatches'].includes(key))) {
      throw new Error('Saved Memory contains fields outside the portable contract.');
    }
    const { id: _id, ...savedSource } = raw.source;
    const comparable = { source: { ...savedSource,
      turns: savedSource.turns.map(({ operation: _operation, ...turn }) => turn),
      writing: savedSource.writing.map(({ operation: _operation, ...message }) => message),
      brainstorm: savedSource.brainstorm.map(({ operation: _operation, ...message }) => message),
    }, memory: raw.memory && { ...raw.memory,
      summary: raw.memory.summary && {
        id: raw.memory.summary.id, text: raw.memory.summary.text, anchor: raw.memory.summary.anchor, current: raw.memory.summary.current,
        coverage: raw.memory.summary.coverage, detailReview: raw.memory.summary.detailReview, range: raw.memory.summary.range,
      },
    } };
    const canonical = (value: unknown) => JSON.stringify(value, (_key, item) =>
      item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
    if (canonical(comparable) !== canonical(result)) throw new Error('Saved writing or Memory contains fields outside the portable contract.');
  }
  return result;
}

export function copyPortableStory(story: PortableStory): Transfer {
  return restoreStory(snapshotStory(story, true));
}

function restoreStory({ source, memory }: z.infer<typeof backupStorySchema>): Transfer {
  const assign = storyIdRemapper();
  const { id: _id, ...story } = retainedConversation({ ...remapSourceIds(source, assign), id: '' });
  const withId = { ...story, id: '' };
  const snapshots = new Map(acceptedPlanning(story).map(row => [row.id, row]));
  const visited = new Set<string>();
  const active = new Set<string>();
  const visit = (key: string) => {
    if (active.has(key)) throw new Error('The imported summaries contain a circular review reference.');
    if (visited.has(key) || !snapshots.has(key)) return;
    active.add(key);
    for (const previous of snapshots.get(key)?.coverage?.via ?? []) visit(previous);
    active.delete(key);
    visited.add(key);
  };
  for (const key of snapshots.keys()) visit(key);
  if (story.backgroundBrief?.sections.some(section => section.references.some(ref =>
    story.background?.some(part => part.id === ref.id && part.revision === ref.revision) && !resolveBackgroundReference(withId, ref)
  ))) throw new Error('The import contains an invalid background passage reference.');
  if (!memory) return story;
  const derived: Derived = {
    sceneSummaries: memory.sceneSummaries?.map(summary => remapSceneSummary(summary, assign)),
    sceneObservations: memory.sceneObservations?.map(item => remapSceneObservation(item, assign)).filter(item => {
      if (!retainedSceneObservation(withId, item)) return false;
      const scenes = resolveScenes(withId, { batches: [] });
      return !item.proposals || item.proposals.every(cut => scenes.valid(cut.position)) &&
        item.proposals.every((cut, index, list) => !index || scenes.compare(list[index - 1].position, cut.position) < 0);
    }),
    postReceipts: memory.postReceipts?.map(item => ({ version: assign(item.version), predecessor: item.predecessor && assign(item.predecessor) }))
      .filter(item => retainedSceneObservation(withId, item)),
    fields: memory.fields && { ...memory.fields, background: memory.fields.background && {
      parts: memory.fields.background.parts.map(({ id, revision }) => ({ id: assign(id), revision: assign(revision) })),
      brief: memory.fields.background.brief && assign(memory.fields.background.brief),
    } },
    batches: memory.batches.map(batch => ({
      sources: batch.sources.map(assign), operation: assign(memoryEvent(batch)), notes: [],
      dependencies: batch.dependencies?.map(assign), sceneStarts: batch.sceneStarts?.map(assign),
      parts: batch.parts?.map(part => ({ ...part, version: assign(part.version) })),
      additions: memoryAdditions(batch).map(note => ({ ...note, id: assign(note.id) })),
      changes: batch.changes?.map(change => ({ ...change, target: assign(change.target), previous: assign(change.previous) })),
      fulfilled: batch.fulfilled?.map(idea => ({ ...idea, id: assign(idea.id) })),
    })),
  };
  if (memory.summary) {
    const { id, text, anchor, current, coverage, detailReview, range } = memory.summary;
    derived.summary = { id: assign(id), text, anchor: { ...anchor, version: anchor.version ? assign(anchor.version) : null },
      revision: current ? currentSummaryRevision(story, derived, assign(id)) : '',
      coverage: coverage && { ...coverage, via: coverage.via.map(assign), direct: coverage.direct.map(span => ({
        ...span, message: assign(span.message), revision: span.revision && assign(span.revision),
      })) },
      detailReview: detailReview && { ...detailReview, basis: '', rows: detailReview.rows.map(row => ({
        ...row, id: assign(row.id), compare: row.compare && assign(row.compare), from: row.from.map(span => ({
          ...span, message: assign(span.message), revision: span.revision && assign(span.revision),
        })),
      })) },
      range: range && { ...range, first: assign(range.first), last: assign(range.last) },
    };
    if (derived.summary.detailReview && current && !story.brainstorm.some(row => row.id === assign(id))) {
      derived.summary.detailReview.basis = derived.summary.revision;
    }
  }
  return { ...story, derived };
}

function encode(value: unknown, secrets: (string | undefined)[]) {
  const body = JSON.stringify(value, null, 2);
  return secrets.reduce<string>((value, secret) => secret ? value.replaceAll(JSON.stringify(secret).slice(1, -1), '[redacted]') : value, body);
}

function expandedStory({ source, derived }: PortableStory) {
  return usesSceneAuthority(source) || derived?.sceneObservations !== undefined || derived?.sceneSummaries !== undefined || derived?.postReceipts !== undefined;
}

function jsonStory({ source: { narrativeStyle: _style, ...source }, derived }: PortableStory) {
  const { source: { writingInstructions: _instructions, ...portable }, memory } = snapshotStory({ source, derived });
  return { ...portable, memory };
}

function planningPortable({ source, derived }: PortableStory) {
  return usesPlanningAuthority(source) || Boolean(derived?.summary?.detailReview || derived?.summary?.coverage || derived?.summary?.range);
}

export function encodeTransfer(story: PortableStory, secrets: (string | undefined)[] = []) {
  return encode({ format: 'private-fiction-v2-story', version: usesStoryBuilderAuthority(story.source) ? 5 : planningPortable(story) ? 4 : usesDiscussionAuthority(story.source) ? 3 : expandedStory(story) ? 2 : 1,
    story: jsonStory(story) }, secrets);
}

export function encodeLibrary(stories: PortableStory[], secrets: (string | undefined)[] = []) {
  return encode({ format: 'private-fiction-v2-library', version: stories.some(({ source }) => usesStoryBuilderAuthority(source)) ? 5 : stories.some(planningPortable) ? 4 : stories.some(({ source }) => usesDiscussionAuthority(source)) ? 3 : stories.some(expandedStory) ? 2 : 1,
    stories: stories.map(jsonStory) }, secrets);
}

const obj = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const str = (value: unknown) => typeof value === 'string' ? value : '';
const rows = (value: unknown) => Array.isArray(value) ? value.map(obj) : [];
const strings = (value: unknown) => Array.isArray(value) ? value.map(str).filter(Boolean) : [];
const fileLimit = 35 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });

async function v1(bytes: Uint8Array): Promise<Transfer[]> {
  let expanded = 0;
  const interested = /^(manifest\.json|stories\/[^/]+\/(story-config\.json|records\.jsonl|instructions\.jsonl|meta-chat\.jsonl|context\/(level1|context|author-overview)\.md))$/;
  const files = unzipSync(bytes, { filter(file) {
    if (!interested.test(file.name) || /(?:^|\/)\.\.(?:\/|$)|\\/.test(file.name)) return false;
    expanded += file.originalSize;
    if (expanded > fileLimit * 2) throw new Error('The selected archive is too large');
    return true;
  } });
  const read = (path: string) => {
    if (!Object.hasOwn(files, path)) return '';
    return decoder.decode(files[path]);
  };
  const manifest = obj(JSON.parse(read('manifest.json') || '{}'));
  if (manifest.format !== 'private-fiction-archive' || manifest.version !== 2) throw new Error('Choose a format-2 archive from v1 (a previous experimental version, private)');
  if (manifest.encryption !== 'plaintext') throw new Error('Export a plaintext archive from v1 (a previous experimental version, private) to import it here');
  const names = strings(manifest.storyIds);
  if (!names.length || names.length > 250 || new Set(names).size !== names.length) throw new Error('The archive has an invalid story listing');
  const listed = new Map(rows(manifest.files).map(item => [item.path, item]));
  for (const [path, file] of Object.entries(files)) {
    if (path === 'manifest.json') continue;
    const item = listed.get(path);
    if (!item || item.bytes !== file.length) throw new Error('A v1 archive file has an unexpected size');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(file)));
    const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (item.sha256Hex !== hex) throw new Error('A v1 archive file failed its integrity check');
  }
  return names.map(name => {
    if (!/^[\w-]{1,150}$/.test(name)) throw new Error('Invalid story in archive');
    const base = `stories/${name}`;
    if (!Object.hasOwn(files, `${base}/records.jsonl`) || !Object.hasOwn(files, `${base}/story-config.json`)) throw new Error('The archive is missing a story file');
    const config = obj(JSON.parse(read(`${base}/story-config.json`)));
    if (config.schemaVersion !== 1 || config.sourceStoryId !== name) throw new Error('The story configuration does not match the archive');
    const lines = (filename: string) => read(`${base}/${filename}`).split('\n').filter(line => line.trim()).map(line => obj(JSON.parse(line)));
    const records = lines('records.jsonl');
    const setup = obj(config.storyConfiguration);
    const contextV3 = obj(config.contextV3);
    const preferences = [str(setup.genreAndTone), str(setup.pointOfViewAndTense), ...strings(setup.styleInstructions), ...strings(setup.contentBoundaries)].filter(Boolean);
    const source = newSource(str(config.title) || 'Imported story', 'story', initialGlobals().settings);
    source.foundation = [
      str(setup.premise) && `## Premise\n${str(setup.premise)}`,
      read(`${base}/context/level1.md`) || str(obj(contextV3.level1).source) || read(`${base}/context/context.md`) || str(obj(config.contextDocument).text),
      preferences.length && `## Writing preferences\n${preferences.join('\n')}`,
      read(`${base}/context/author-overview.md`) || str(obj(config.authorOverview).text),
    ].filter(Boolean).join('\n\n');
    const pov = obj(setup.turnPov);
    const modes: Record<string, Voice> = { third: 'third', alternating_first: 'alternating', alternating_first_fixed_ai: 'alternating-fixed', alternating_first_second: 'alternating-first-second', shared_first: 'shared-first' };
    source.partnership.voice = modes[str(pov.mode)] ?? 'third';
    source.partnership.tense = pov.tense === 'present' || pov.tense === 'past' ? pov.tense : 'text';
    source.partnership.authorViewpoint = str(obj(pov.userFocal).name) || undefined;
    if (source.partnership.voice === 'alternating-fixed') source.partnership.fixedViewpoint = str(obj(pov.aiFocal).name) || undefined;
    source.partnership.limited = pov.strictPov === true;
    const control = obj(config.aiSettings).narratorControl;
    if (control === 'minimal' || control === 'shared' || control === 'broad') source.partnership.agency = control;
    const author = [...new Set([...rows(pov.playerCharacters).map(item => str(item.name)), str(obj(pov.userFocal).name)].filter(Boolean))];
    const partner = str(obj(pov.aiFocal).name);
    source.partnership.characters = author.map(name => ({ name, owner: 'author' }));
    if (partner && !author.includes(partner)) source.partnership.characters.push({ name: partner, owner: 'coauthor' });
    const notes = records.filter(line => line.kind === 'private_note').map(line => obj(line.data));
    const historicalContext = read(`${base}/context/context.md`);
    const preferencesText = Object.keys(obj(config.creativePreferences)).length ? JSON.stringify(config.creativePreferences, null, 2) : '';
    if (preferencesText) source.legacy = [`Imported writing preferences:\n${preferencesText}`];
    if (historicalContext && !source.foundation.includes(historicalContext)) source.facts.push({ id: id(), text: historicalContext, legacy: true });
    const memory = str(obj(contextV3.level2).source);
    if (memory) source.facts.push({ id: id(), text: memory, legacy: true });
    for (const note of notes) if (str(note.text)) source.facts.push({ id: id(), text: `${str(note.title)}\n${str(note.text)}`, legacy: true });
    const entries = records.filter(line => line.kind === 'story_entry').sort((a, b) => Number(a.position) - Number(b.position)).map(line => obj(line.data));
    for (const entry of entries) {
      if (typeof entry.text !== 'string') throw new Error('Invalid v1 passage');
      source.turns.push({ id: id(), version: id(), input: '', prose: entry.text, mode: 'write', pov: '' });
    }
    source.released = source.turns.slice(0, -1).map(turn => turn.version);
    for (const line of lines('instructions.jsonl')) {
      const item = obj(line.data);
      if (!str(item.text)) continue;
      if (item.purpose === 'memory_fact_source') source.facts.push({ id: id(), text: str(item.text), legacy: true });
      else (source.legacy ??= []).push(`Historical instruction:\n${str(item.text)}`);
    }
    for (const original of rows(obj(config.futureBoard).ideas)) {
      if (original.status === 'discarded') continue;
      const version = rows(original.versions).find(version => version.versionId === original.currentVersionId);
      const ideaText = version && [str(version.title), str(version.direction), str(version.rationale)].filter(Boolean).join('\n');
      if (ideaText) source.ideas.push({ id: id(), text: ideaText, updated: 0,
        state: original.status === 'activated_by_user' ? 'now' : original.status === 'realized_elsewhere' ? 'done' : 'later' });
    }
    for (const line of lines('meta-chat.jsonl')) {
      const item = obj(line.data);
      if (str(item.text)) source.writing.push({ id: id(), kind: 'imported', text: `${item.role === 'user' ? 'Author' : 'Coauthor'}\n${str(item.text)}`, at: Date.parse(str(item.createdAt)) || 0 });
    }
    for (const workspace of [obj(config.builder), obj(config.workshop)]) {
      for (const item of rows(obj(workspace.state).messages)) {
        if (str(item.text)) source.writing.push({ id: id(), kind: 'imported', text: `${item.role === 'user' ? 'Author' : 'Coauthor'} · development
${str(item.text)}`, at: Date.parse(str(item.createdAt)) || 0 });
      }
    }
    for (const entry of rows(obj(config.coauthorContext).entries)) {
      if (entry.authorConfirmed && entry.disposition === 'agreed' && str(entry.text)) source.facts.push({ id: id(), text: str(entry.text) });
    }
    source.writing.sort((a, b) => a.at - b.at);
    return transferSchema.parse(source);
  });
}

const backupFormat = 'private-fiction-v2-encrypted-backup';
export class BackupPassphraseRequired extends Error {}

export async function encodeBackup(stories: PortableStory[], password: string, secrets: (string | undefined)[] = []) {
  if (!password) throw new BackupPassphraseRequired('Enter a backup passphrase');
  if (!stories.length || stories.length > 250) throw new Error('The backup supports 1 to 250 stories and projects');
  const version = stories.some(({ source }) => usesStoryBuilderAuthority(source)) ? 8 : stories.some(planningPortable) ? 7 : stories.some(({ source }) => usesDiscussionAuthority(source)) ? 6 : stories.some(({ source }) => source.narrativeStyle !== undefined) ? 5
    : stories.some(expandedStory) ? 4 : stories.some(({ source }) => source.writingInstructions !== undefined) ? 3 : 2;
  const content = JSON.parse(encode({ format: backupFormat, version, stories: stories.map(story => snapshotStory(story)) }, secrets));
  const { header, root } = await makeVault(password);
  const cipher = new VaultCipher(header.vault, root);
  try {
    const body = await cipher.seal(backupFormat, version, content);
    const backup = JSON.stringify({ format: backupFormat, version, header: encodeHeader(header), body: encodeRecord(body) });
    if (backup.length > fileLimit) throw new Error('The backup is larger than 35 MiB. Export individual stories in smaller backups.');
    return backup;
  } finally { cipher.clear(); }
}

export async function decodeTransfer(file: Blob, password?: string): Promise<Transfer[]> {
  if (file.size > fileLimit) throw new Error('Choose an archive smaller than 35 MiB');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return v1(bytes);
  let envelope = obj(JSON.parse(decoder.decode(bytes)));
  if (envelope.format === backupFormat) {
    const version = envelope.version;
    if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5 && version !== 6 && version !== 7 && version !== 8) throw new Error('This file is not a supported encrypted backup');
    if (!password) throw new BackupPassphraseRequired('Enter the backup passphrase');
    const header = decodeHeader(envelope.header as WireHeader);
    const cipher = new VaultCipher(header.vault, await unlockVault(password, header));
    try { envelope = obj(await cipher.open(decodeRecord(envelope.body as WireEnvelope), backupFormat, version)); }
    catch { throw new Error('The backup is damaged or has been changed'); }
    finally { cipher.clear(); }
    if (version >= 2) {
      const result = z.object({ format: z.literal(backupFormat), version: z.literal(version), stories: z.array(backupStorySchema).min(1).max(250) }).safeParse(envelope);
      if (!result.success) throw new Error('The encrypted backup contains invalid story or memory data');
      return result.data.stories.map(restoreStory);
    }
  }
  if (envelope.version !== 1 && envelope.version !== 2 && envelope.version !== 3 && envelope.version !== 4 && envelope.version !== 5) throw new Error('This file is not a supported story export');
  const stories = envelope.format === 'private-fiction-v2-story' ? [envelope.story]
    : envelope.format === 'private-fiction-v2-library' && Array.isArray(envelope.stories) ? envelope.stories : [];
  if (!stories.length || stories.length > 250) throw new Error('The export contains no supported stories or exceeds the import limit');
  return stories.map(story => {
    const result = jsonStorySchema.safeParse(story);
    if (!result.success) throw new Error('The story export contains invalid data');
    const { memory, ...source } = result.data;
    return restoreStory({ source, memory });
  });
}

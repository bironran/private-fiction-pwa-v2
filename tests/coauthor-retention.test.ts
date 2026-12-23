import 'fake-indexeddb/auto';
import { describe, expect, test, vi } from 'vitest';
import { estimatedTokens } from '../src/background';
import { creativeVocabularyGuidance } from '../src/creativeVocabulary';
import { id, type Activity, type Proposal, type Task } from '../src/domain';
import { backgroundInputBudget, createCompletion, type Completion, type wire } from '../src/provider';
import { activityKey, derivedKey, LocalDatabase, Repository } from '../src/repository';
import { Session } from '../src/session';
import { charter, existingIdea, futureAuthor, futureIdea, futureReferent, retentionContext } from './fixtures/coauthor-retention';

type RetentionCase = {
  name: string;
  task: 'discuss' | 'brainstorm' | 'post';
  author: string;
  prior?: string;
  response: { reply: string; ideas?: unknown[]; changes?: unknown[]; importance?: string };
  proposal?: Pick<Proposal, 'kind' | 'text'>;
  alreadySaved?: boolean;
  checkNext?: boolean;
  followUp?: { author: string; ideas: string[] };
};

const future: RetentionCase = {
  name: 'future consequence', task: 'discuss', author: futureAuthor, prior: futureReferent,
  response: { reply: 'Leave room for Rell to answer it when the moment comes.', ideas: [{ text: futureIdea, target: null, type: 'plot' }], changes: [] },
  proposal: { kind: 'idea', text: futureIdea }, checkNext: true,
};
const rule = 'The lift span can only move when both counterweights are dry.';
const constraint = 'Iona will never knowingly cut a lifeline with someone still clipped into it.';
const knowledge = 'Iona suspects Suri read the duplicate roster. Suri has never seen the duplicate.';
const possible = 'The unnamed ticket might have been printed by the former bridge surveyor.';
const oneTurn = 'Stay at the foot of the bridge.';
const historicalDetail = 'In the original bridge records, apprentice riggers were paid by the district that trained them.';
const revisedBrief = 'Daro only examined the spring receipts for Orchard Wall. The weights themselves had been certified.';
const ambiguous: RetentionCase = {
  name: 'materially ambiguous subject', task: 'discuss', author: futureAuthor,
  prior: 'Rell might resign, or Daro might refuse to sign the record. Either would close the hearing.',
  response: { reply: 'Do you mean Rell won’t resign, or Daro won’t sign?' },
};
const singularRequest: RetentionCase = {
  name: 'singular request after two suggestions', task: 'brainstorm',
  prior: 'Iona could lend her gloves, or Suri could replace a torn ticket.', author: 'Remember that one for later.',
  response: { reply: 'Which one should I keep, the gloves or the ticket?', ideas: [], changes: [] },
};
const gloves = 'Iona could lend her gloves.';
const ticket = 'Suri could replace a torn ticket.';
const alternatives = `${gloves} Or ${ticket}`;
const glovesCard = { text: gloves, type: 'texture' };
const ticketCard = { text: ticket, type: 'texture' };
const cases: RetentionCase[] = [
  future,
  { ...future, name: 'future consequence in Post', task: 'post', response: { ...future.response, importance: 'worthwhile' }, checkNext: false },
  { name: 'established world rule', task: 'discuss', author: `${rule} Remember it.`,
    response: { reply: 'That’s a rule of the bridge. Here’s the fact to review.', changes: [{ kind: 'fact', text: rule }] },
    proposal: { kind: 'fact', text: rule }, checkNext: true },
  { name: 'standing character constraint', task: 'brainstorm', author: `${constraint} Keep that true throughout the story.`,
    response: { reply: 'That belongs in Iona’s standing constraints.', changes: [{ kind: 'foundation', before: charter, text: `${charter}\n\n${constraint}` }] },
    proposal: { kind: 'foundation', text: `${charter}\n\n${constraint}` } },
  { name: 'uncertain possibility', task: 'brainstorm', author: 'Maybe the old surveyor printed the unnamed ticket. Keep that possibility for later.',
    response: { reply: 'We can hold that as one explanation for the ticket.', ideas: [{ text: possible, target: null, type: 'plot' }] },
    proposal: { kind: 'idea', text: possible } },
  { name: 'asymmetric knowledge', task: 'discuss', prior: 'How much do Iona and Suri each know about that duplicate?',
    author: 'Iona thinks Suri read it, but Suri has never seen it. Make sure we remember that.',
    response: { reply: 'Iona can act on the suspicion while Suri is still in the dark.', changes: [{ kind: 'fact', text: knowledge }] },
    proposal: { kind: 'fact', text: knowledge } },
  ambiguous,
  { ...singularRequest, name: 'a short choice after reopening', followUp: { author: 'The ticket.', ideas: [ticket] } },
  { ...singularRequest, name: 'an explicit request for both after reopening', followUp: { author: 'Both, please.', ideas: [gloves, ticket] } },
  { ...ambiguous, name: 'clarification in Post', task: 'post', response: { ...ambiguous.response, importance: 'critical' } },
  { name: 'equivalent saved idea', task: 'discuss', author: 'Save the possibility of the apprentice using the wind bells to find her way.',
    prior: 'We could let the apprentice follow the bells if she can’t read the board.', alreadySaved: true,
    response: { reply: 'That possibility is already in Later, under the apprentice and the wind bells.' } },
  { name: 'one-turn direction', task: 'discuss', author: 'One direction for the next reply only. Stay at the foot of the bridge.',
    response: { reply: 'We can spend the next beat there.', changes: [{ kind: 'next', text: oneTurn }] },
    proposal: { kind: 'next', text: oneTurn }, checkNext: true },
  { name: 'ordinary narrow question', task: 'discuss', author: 'Did he give back the bowl?', prior: futureReferent,
    response: { reply: 'Yes, to the biscuit seller.' } },
  { name: 'unsolicited small creative contribution', task: 'discuss', author: 'The hearing feels finished to me.',
    response: { reply: 'Agreed. I can see Iona carrying the sound of it with her without another word about the hearing.',
      ideas: [{ text: 'On her way out, Iona taps the gallery bench in the rhythm of the falling seal.', type: 'texture' }] },
    proposal: { kind: 'idea', text: 'On her way out, Iona taps the gallery bench in the rhythm of the falling seal.' } },
];

const scenarios: (RetentionCase & { length: 'short' | 'long' })[] = [
  ...(['short', 'long'] as const).flatMap(length => cases.map(scenario => ({ ...scenario, length }))),
  { name: 'historical supplement', task: 'discuss', length: 'long', author: `Keep this in the reference material. ${historicalDetail}`,
    response: { reply: 'Here’s a supplement to the bridge records.', changes: [{ kind: 'background-supplement', text: historicalDetail }] },
    proposal: { kind: 'background-supplement', text: historicalDetail } },
  { name: 'accepted Brief correction', task: 'brainstorm', length: 'long', author: 'Record in the Brief that Daro only checked the Orchard Wall spring receipts.',
    response: { reply: 'Here’s a narrower description of what he checked.', changes: [{ kind: 'background-brief', target: 'BriefSection1',
      before: 'Daro questioned the spring trade figures. The weights themselves had been certified. Keep his doubts specific to the dates and receipts he could inspect.',
      text: revisedBrief, references: ['Source1:P1'] }] },
    proposal: { kind: 'background-brief', text: revisedBrief } },
  { ...future, name: 'off-topic reply with a promise and no actions', length: 'long' as const, proposal: undefined,
    response: { reply: 'Daro can keep checking the old trade figures. I’ll carry that into his private thoughts.' } },
];

test.each(scenarios)('$task with $length context admits an intercepted response for $name', async scenario => {
  const passphrase = 'synthetic retention test';
  const local = await LocalDatabase.open(id());
  const repo = await Repository.create(local, passphrase);
  const requests: ReturnType<typeof wire>[] = [];
  let responseDelivered = false;
  const response = JSON.stringify(scenario.response);
  const followUpResponse = JSON.stringify({ reply: '', ideas: scenario.followUp?.ideas.map(text => ({ text, type: 'plot' })) });
  const complete = createCompletion(async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as ReturnType<typeof wire>;
    if (body.max_tokens === 1024) return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"sceneCuts":[]}' } }] });
    requests.push(body);
    const content = body.stream ? 'Iona wound the loose rope around her wrist and waited.'
      : responseDelivered ? followUpResponse : response;
    if (!body.stream) responseDelivered = true;
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  });
  const session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
  const workspace = scenario.task === 'brainstorm' ? 'brainstorm' : 'writing';
  const discussion = workspace === 'brainstorm' ? 'workingDiscussion' : 'writingDiscussion';
  let locked = false;
  try {
    await session.create('The suspended bridge', 'story');
    const { source, derived } = retentionContext(session.snapshot.source!, scenario.prior ?? futureReferent, workspace, scenario.length);
    if (scenario.alreadySaved) source.ideas = [{ id: 'already-saved', state: 'later', text: existingIdea, updated: 1 }];
    source.partnership = { ...source.partnership, participation: { conversation: 'quiet', ideas: 'selective' } };
    await session.changeSource(() => source);
    await repo.update(derivedKey(source.id), [{ apply: () => ({ ...derived, fields: { foundation: charter, characters: ['Iona'] } }) }]);
    await session.open(session.snapshot.globals.entries.find(entry => entry.id === source.id));
    const settings = session.snapshot.globals.settings;
    await session.settings({ ...settings, keys: { venice: 'unit-only-retention-key' } });

    if (scenario.task === 'post') {
      session.draft('writing', scenario.author);
      await session.sendNarrative();
      await vi.waitFor(() => expect(session.postStatus(session.snapshot.source!.turns.at(-1)!)).toBe('admitted'));
    } else await session.discuss(workspace, undefined, undefined, scenario.author);

    expect(requests).toHaveLength(scenario.task === 'post' ? 2 : 1);
    const request = requests.at(-1)!;
    expect(request).toMatchObject({ model: 'google-gemma-4-31b-it', reasoning: { enabled: false }, stream: false, max_tokens: 8192 });
    const [system, user] = request.messages.map(message => message.content);
    const data = JSON.parse(user);
    const ending = [discussion, 'currentAuthor'];
    expect(Object.keys(data).slice(-ending.length)).toEqual(ending);
    expect(data[discussion].filter((item: { speaker: string }) => item.speaker !== 'epoch').at(-1)).toMatchObject({ speaker: 'partner', text: scenario.prior ?? futureReferent });
    expect(data.currentAuthor).toBe(scenario.author);
    expect(data.memory).toEqual(derived.batches[0].notes);
    expect(system).toContain('from the latest relevant exchange');
    expect(system).toContain('name both in reply and ask which');
    expect(system).toContain('Leave the unresolved choice out of ideas and changes');
    expect(system).toContain('Let the app confirm new saves');
    if (scenario.task === 'post') expect(system).toContain('set importance to "critical"');
    expect(system).toContain('regardless of novelty, who raised it or automatic idea opportunities');
    expect(system).toContain('including unsolicited contributions');
    const trace = session.diagnostics.list().find(item => item.task === scenario.task)!;
    expect(trace).toMatchObject({ outcome: 'admitted', response, omitted: [] });
    if (scenario.length === 'long') {
      const vocabulary = creativeVocabularyGuidance(settings.model)!;
      expect(system.split(vocabulary)).toHaveLength(2);
      const baselineContext = estimatedTokens(system.replace(' ' + vocabulary, '') + user);
      expect(baselineContext).toBeGreaterThan(13_000);
      expect(estimatedTokens(JSON.stringify(request))).toBeLessThanOrEqual(backgroundInputBudget(settings.model, scenario.task));
      expect(trace.background).toMatchObject({ complete: true, supplied: 83, total: 83, omittedBriefSections: 0, excludedBriefSections: 0 });
      expect(data.backgroundBrief.sections).toHaveLength(2);
      expect(data.writingDiscussion.concat(data.workingDiscussion ?? [])).toContainEqual(expect.objectContaining({ text: expect.stringContaining('doubts the spring trade figures') }));
    }
    if (scenario.alreadySaved) expect(data.savedIdeas).toContainEqual(expect.objectContaining({ text: existingIdea, state: 'later' }));

    const admitted = await repo.source(source.id);
    const saved = admitted[workspace].at(-1)!;
    const unshown = scenario.task === 'post' && scenario.response.importance === 'worthwhile';
    expect(saved.text).toBe(unshown ? '' : scenario.response.reply);
    if (scenario.task === 'post') expect(trace.post?.reply?.route).toBe(unshown ? 'unshown' : 'visible');
    expect(saved.proposals).toEqual(scenario.proposal ? [expect.objectContaining(scenario.proposal)] : []);
    expect(admitted.foundation).toBe(source.foundation);
    expect(admitted.facts).toEqual(source.facts);
    expect(admitted.directions).toEqual([]);
    expect(admitted.background).toEqual(source.background);
    expect(admitted.backgroundBrief).toEqual(source.backgroundBrief);
    const proposal = saved.proposals?.[0];
    const autoSavedIdea = workspace === 'brainstorm' && proposal?.kind === 'idea';
    expect(admitted.ideas).toEqual(autoSavedIdea ? [expect.objectContaining({ text: proposal.text, state: 'later' })] : source.ideas);
    expect(admitted.receipts).toHaveLength(autoSavedIdea ? 1 : 0);

    if (proposal && !autoSavedIdea) await session.decide(proposal, 'accepted', proposal.kind === 'idea' ? 'later' : undefined);
    const accepted = await repo.source(source.id);
    if (proposal?.kind === 'foundation') expect(accepted.foundation).toBe(proposal.text);
    if (proposal?.kind === 'fact') expect(accepted.facts.at(-1)?.text).toBe(proposal.text);
    if (proposal?.kind === 'idea') expect(accepted.ideas.at(-1)).toMatchObject({ text: proposal.text, state: 'later' });
    if (proposal?.kind === 'next') expect(accepted.directions).toMatchObject([{ text: proposal.text }]);
    if (proposal?.kind === 'background-supplement') expect(accepted.background?.at(-1)).toMatchObject({ text: proposal.text, origin: 'supplement' });
    if (proposal?.kind === 'background-brief') expect(accepted.backgroundBrief?.sections[0].text).toBe(proposal.text);

    if (scenario.checkNext) {
      await session.sendNarrative();
      const narrative = JSON.parse(requests.find(item => item.stream)!.messages[1].content);
      expect(narrative.recentCreativeDiscussion.at(-1)).toEqual(expect.objectContaining({ text: scenario.response.reply }));
      expect(narrative.activeIdeas).toEqual([]);
      expect(narrative.corrections).toEqual(accepted.facts.map(fact => fact.text));
      expect(narrative.nextReply).toEqual(accepted.directions.map(direction => direction.text));
      const turn = session.snapshot.source!.turns.at(-1)!;
      await vi.waitFor(() => expect(session.postStatus(turn)).toBe('admitted'));
      if (proposal?.kind === 'next') expect((await repo.source(source.id)).directions[0].consumed).toBe(turn.version);
    }

    await session.lock();
    locked = true;
    const reopened = await Repository.unlock(local, passphrase);
    try {
      const persisted = await reopened.source(source.id);
      expect(persisted[workspace]).toContainEqual(saved);
      expect(persisted.ideas).toEqual(accepted.ideas);
      expect(persisted.facts).toEqual(accepted.facts);
      expect(persisted.foundation).toBe(accepted.foundation);
      expect(persisted.background).toEqual(accepted.background);
      expect(persisted.backgroundBrief).toEqual(accepted.backgroundBrief);
      expect(persisted.receipts).toEqual(accepted.receipts);

      if (scenario.followUp) {
        const next = new Session(reopened, await reopened.globals(), await reopened.read<Activity>(activityKey), complete);
        try {
          await next.open(next.snapshot.globals.entries.find(entry => entry.id === source.id));
          await next.discuss('brainstorm', undefined, undefined, scenario.followUp.author);
          expect(requests).toHaveLength(2);
          const [rules, user] = requests[1].messages.map(message => message.content);
          expect(rules).toContain('including a choice that answers your question');
          const followUp = JSON.parse(user);
          expect(followUp.currentAuthor).toBe(scenario.followUp.author);
          const dialogue = followUp.workingDiscussion.filter((item: { speaker: string }) => item.speaker !== 'epoch');
          expect(dialogue.slice(-3)).toMatchObject([
            { speaker: 'partner', text: scenario.prior },
            { speaker: 'author', text: scenario.author },
            { speaker: 'partner', text: scenario.response.reply },
          ]);
          const retained = await reopened.source(source.id);
          expect(retained.ideas).toMatchObject(scenario.followUp.ideas.map(text => ({ text, state: 'later' })));
          expect(retained.receipts).toHaveLength(scenario.followUp.ideas.length);
        } finally { await next.lock(); }
      }
    } finally { reopened.clear(); }
  } finally {
    if (!locked) await session.lock();
    local.db.close();
  }
});

describe.each(['Discuss', 'combined submission'] as const)('%s idea commands', submission => {
  const save = 'Save that for later.';
  const use = 'Use that now.';
  const clarify = 'Which one do you mean, the gloves or the ticket?';
  const intervening = 'Does Suri still have the torn ticket?';
  const commands = [
    { name: 'two conversational alternatives with one card', reply: alternatives, cards: [glovesCard], command: save, select: true },
    { name: 'two conversational alternatives with two cards', reply: alternatives, cards: [glovesCard, ticketCard], command: use },
    { name: 'one card and a next-reply proposal', reply: '', cards: [glovesCard], command: save, otherProposal: true },
    { name: 'one standalone card to save', reply: '', cards: [glovesCard], command: save, state: 'later' },
    { name: 'one standalone card to use', reply: '', cards: [glovesCard], command: use, state: 'now' },
    { name: 'an explicit linked-card command', reply: alternatives, cards: [glovesCard], command: 'Save the linked idea for later.', state: 'later' },
    { name: 'a card before intervening author discussion', reply: '', cards: [glovesCard], command: use, intervening: true },
  ];

  test.each(commands)('$name', async scenario => {
    const passphrase = 'synthetic idea command test';
    const local = await LocalDatabase.open(id());
    let repo = await Repository.create(local, passphrase);
    let scope: string;
    let response: RetentionCase['response'] = { reply: scenario.reply, ideas: [...scenario.cards] };
    if (scenario.otherProposal) response.changes = [{ kind: 'next', text: 'Linger on the bridge for one more beat.' }];
    const requests: { task: Task; data: Record<string, unknown>; savedIdeas: number; receipts: number }[] = [];
    const complete: Completion = async ({ task, messages }) => {
      if (task === 'situation-marker') return '{"sceneCuts":[]}';
      const { ideas, receipts } = await repo.source(scope);
      const data = JSON.parse(messages[1].content);
      requests.push({ task, data, savedIdeas: ideas.length, receipts: receipts.length });
      if (task === 'narrative') return 'Iona waited at the foot of the bridge.';
      if (data.currentAuthor === intervening) throw new Error('Synthetic interruption after discussion save');
      return JSON.stringify(response);
    };
    let session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
    try {
      await session.create('The bridge toll', 'story');
      scope = session.snapshot.source!.id;
      const { settings } = session.snapshot.globals;
      await session.settings({ ...settings, keys: { venice: 'unit-only-retention-key' } });
      expect(await session.discuss('writing', undefined, undefined, 'What could happen at the toll?')).toBe(true);
      const offer = session.snapshot.source!.writing.at(-1)!;
      const proposals = offer.proposals!;
      expect(proposals).toHaveLength(scenario.cards.length + (scenario.otherProposal ? 1 : 0));
      if (scenario.intervening) {
        expect(await session.discuss('writing', undefined, undefined, intervening)).toBe(false);
        expect(session.snapshot.source!.writing.at(-1)).toMatchObject({ kind: 'author', text: intervening });
      }

      requests.length = 0;
      const { state } = scenario;
      response = { reply: state ? 'We can go with the gloves.' : clarify, importance: 'critical' };
      session.draft('writing', scenario.command);
      if (submission === 'Discuss') {
        expect(await session.discuss('writing')).toBe(true);
      } else {
        session.draft('story', 'Iona stopped at the toll bench.');
        await session.sendNarrative();
        const turn = session.snapshot.source!.turns.at(-1)!;
        await vi.waitFor(() => expect(session.postStatus(turn)).toBe('admitted'));
        expect(requests[0].data).toMatchObject({
          currentDiscussion: scenario.command, activeIdeas: state === 'now' ? [gloves] : [],
        });
      }
      expect(requests.map(request => request.task)).toEqual(submission === 'Discuss' ? ['discuss'] : ['narrative', 'post']);
      const outgoing = requests.at(-1)!.data;
      expect(outgoing.currentAuthor).toBe(scenario.command);
      expect(outgoing.recentPresentedIdeas).toEqual(proposals.filter(proposal => proposal.kind === 'idea').map(proposal =>
        expect.objectContaining({ proposalId: proposal.id, text: proposal.text, disposition: state ? 'accepted' : 'unreviewed' })));
      if (state) {
        const saved = await repo.source(scope);
        expect(saved.ideas).toMatchObject([{ text: gloves, state, proposal: proposals[0].id }]);
        expect(saved.receipts).toMatchObject([{ id: proposals[0].id, selection: 'accepted', object: saved.ideas[0].id }]);
        await session.undo(saved.receipts[0]);
        expect(await repo.source(scope)).toMatchObject({ ideas: [], receipts: [] });
        return;
      }

      expect(outgoing.savedIdeas).toBeUndefined();
      expect(requests.map(({ savedIdeas, receipts }) => [savedIdeas, receipts])).toEqual(requests.map(() => [0, 0]));
      await session.lock();
      repo = await Repository.unlock(local, passphrase);
      session = new Session(repo, await repo.globals(), await repo.read<Activity>(activityKey), complete);
      await session.open(session.snapshot.globals.entries.find(entry => entry.id === scope));
      const reopened = session.snapshot.source!;
      expect(reopened.ideas).toEqual([]);
      expect(reopened.receipts).toEqual([]);
      expect(reopened.directions).toEqual([]);
      expect(reopened.writing).toContainEqual(offer);
      expect(reopened.writing.at(-1)).toMatchObject({ kind: 'partner', text: clarify, proposals: [] });

      if (scenario.select) {
        response = { reply: '', ideas: [ticketCard] };
        expect(await session.discuss('writing', undefined, undefined, 'The ticket.')).toBe(true);
        expect(requests.at(-1)!.data).toMatchObject({
          currentAuthor: 'The ticket.',
          writingDiscussion: expect.arrayContaining([expect.objectContaining({ speaker: 'partner', text: clarify })]),
          recentPresentedIdeas: [expect.objectContaining({ proposalId: proposals[0].id, disposition: 'unreviewed' })],
        });
        const chosen = session.snapshot.source!.writing.at(-1)!.proposals!;
        expect(chosen).toMatchObject([{ kind: 'idea', text: ticket }]);
        expect(session.snapshot.source!.ideas).toEqual([]);
        expect(session.snapshot.source!.receipts).toEqual([]);
        await session.decide(chosen[0], 'accepted', 'later');
        const saved = await repo.source(scope);
        expect(saved.ideas).toMatchObject([{ text: ticket, state: 'later' }]);
        expect(saved.receipts).toMatchObject([{ id: chosen[0].id, selection: 'accepted' }]);
      }
    } finally {
      await session.lock();
      local.db.close();
    }
  });
});

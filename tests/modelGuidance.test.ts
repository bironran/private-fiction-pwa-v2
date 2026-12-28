import { expect, test } from 'vitest';
import { newBackgroundPart, requestTokens } from '../src/background';
import { emptyDerived, emptyDrafts, initialGlobals, newSource, type Model } from '../src/domain';
import { guidanceByProvider } from '../src/modelGuidanceCatalog';
import { modelGuidance } from '../src/modelGuidance';
import { recommendedModels, validModelId, type Provider } from '../src/providerConfig';
import { packet } from '../src/prompts';
import { resolveModel, wire } from '../src/provider';
import { previewRequest } from '../src/requestPreview';
import { selectiveCraft } from '../src/writingPrompts';

test('guidance looks up the provider and trimmed ID exactly and never expands the model menu', () => {
  for (const provider of Object.keys(recommendedModels) as Exclude<Provider, 'custom'>[]) {
    const choices = recommendedModels[provider];
    for (const item of choices) expect(modelGuidance(provider, item.id).basis).not.toBe('unknown');
    const ids = Object.keys(guidanceByProvider[provider]);
    expect(ids.length).toBeGreaterThan(choices.length);
    expect(ids.every(id => validModelId(id, provider) && modelGuidance(provider, id).basis !== 'unknown')).toBe(true);
  }
  expect(modelGuidance('hypercove', ' mistral-5-flash ')).toMatchObject({ recommended: 'selective', basis: 'trialS' });
  expect(modelGuidance('venice', 'mistral-5-flash').basis).toBe('transferS');
  expect(modelGuidance('huggingface', 'google/gemma-4-31B-it').basis).toBe('transferC');
  expect(modelGuidance('hypercove', 'kimi-k3.2-flash').recommended).toBe('guided');
  expect(modelGuidance('hypercove', 'gemma-4-31b-it').warning).toMatch(/longer roleplay/);
  expect(modelGuidance('venice', 'google-gemma-4-31b-it').warning).toBeUndefined();
  expect(modelGuidance('openrouter', 'meta-llama/llama-guard-4-12b').warning).toMatch(/narrow task/);
  for (const name of ['MISTRAL-5-FLASH', 'mistral-5-flash:other', 'unknown', '__proto__', 'constructor']) {
    expect(modelGuidance('hypercove', name)).toMatchObject({ recommended: 'guided', basis: 'unknown', warning: undefined });
  }
  expect(modelGuidance('custom', 'mistral-5-flash').basis).toBe('unknown');
});

const plain: Model = {provider:'hypercove',id:'mistral-5-flash'};
const selective: Model = {...plain, narrativeGuidance:'selective'};
const settings = {...initialGlobals().settings, model:selective, systemPromptVersion:'2.3' as const};
const source = newSource('Water clock', 'story', settings);
source.background = [newBackgroundPart('A note', 'The clock runs twelve minutes fast.', 'paste')];
const derived = emptyDerived();
const input = { operation:'fixture', mode:'write' as const, input:'I point at the dial.', pov:'' };

test('only v2.3 Narrative changes and catalog advice never changes a previously saved request', () => {
  const withModel = (model: Model, version: '2.1'|'2.2'|'2.3', task: 'narrative'|'brainstorm'|'discuss'|'post'|'summary'|'memory') =>
    packet(task, source, derived, input, undefined, undefined, { model, systemPromptVersion: version }).messages;
  for (const version of ['2.1','2.2','2.3'] as const) {
    for (const task of ['narrative','brainstorm','discuss','post','summary','memory'] as const) {
      const standard = withModel(plain, version, task);
      expect(withModel({...plain,narrativeGuidance:'guided'}, version, task)).toEqual(standard);
      const variant = withModel(selective,version,task);
      if (task!=='narrative' || version!=='2.3') { expect(variant).toEqual(standard); continue; }
      expect(variant[1]).toEqual(standard[1]);
      expect(variant[0].content).toContain(selectiveCraft);
      expect(variant[0].content).toContain('Do not treat proposed or inferred voices as observations');
      expect(variant[0].content).not.toContain('Use supported dialogue and accepted voice guidance');
      expect(variant[0].content).not.toContain('three developed paragraphs');
      expect(standard[0].content).toContain('three developed paragraphs');
    }
  }
  const model = resolveModel(settings,'narrative');
  const messages = withModel(model,'2.3','narrative');
  expect(wire(model,'narrative',messages)).toEqual(wire(plain,'narrative',messages));
  const preview = previewRequest({source,derived,settings,drafts:{...emptyDrafts(),story:input.input,mode:'write'},viewpoint:''});
  expect(preview?.estimatedTokens).toEqual(requestTokens(JSON.stringify(wire(model,'narrative',messages))));
});

test('Selective preserves author preferences, viewpoint and revision authority', () => {
  const story = structuredClone(source);
  story.narrativeStyle = { profiles: ['dialogue'] };
  story.writingInstructions = 'Let the clerk speak in fragments.';
  story.partnership.voice = 'alternating-fixed';
  story.partnership.fixedViewpoint = 'Jo';
  for (const revision of [undefined, {action:'retry' as const,instructions:'Wait.'},
    {action:'edit' as const,instructions:'Shorten.',previousReply:'The water dripped.'}]) {
    const [rules,user] = packet('narrative',story,derived,input,undefined,undefined,
      {model:selective, systemPromptVersion:'2.3', revision}).messages;
    expect(rules.content).toContain(selectiveCraft);
    expect(rules.content).toContain('Keep the speakers and actors');
    expect(rules.content).toContain('These are craft suggestions');
    expect(rules.content).toContain('writingInstructions contains');
    expect(JSON.parse(user.content).writingInstructions).toBe(story.writingInstructions);
    if (revision) expect(rules.content).toContain('Replace the latest reply');
  }
});

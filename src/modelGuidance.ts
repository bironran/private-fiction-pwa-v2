import type { Provider } from './providerConfig';
import { guidanceByProvider } from './modelGuidanceCatalog';

export type NarrativeGuidance = 'guided' | 'selective';
export const guidanceLabels = { guided: 'Guided', selective: 'Selective' } as const;
export const guidanceDescriptions = {
  guided: 'Gives more direction on prose, pacing and character voice.',
  selective: 'Leaves length and rhythm open. Focuses on voice, choices and consequences.',
};

export const warnings = {
  batch: 'This ID is listed for batch requests only. Choose a chat model for interactive writing.',
  paused: 'The provider marked this route unavailable. Check its current status or choose another model.',
  unconfirmed: 'This ID appears in the documentation but was missing from the provider’s public catalog. Check availability before use.',
  specialist: 'This model is built for a narrow task. Neither prompt is likely to work well for both fiction and story management.',
  media: 'This route specializes in media. Check that it can stream prose and return plain JSON for story tools.',
  focused: 'This model specializes in another task. Try a general chat model if it struggles with dialogue or character control.',
  small: 'This small model may lose track of character ownership or story facts over several turns.',
  tinyContext: 'The listed context is no larger than the app’s 8,192-token reply allowance. Writing requests may fail with either prompt.',
  context: 'Longer requests may exceed the listed context window. Changing prompts alone may not be enough.',
  output: 'The listed output limit is below the app’s 8,192-token request. The provider may reject or shorten replies.',
  long: 'In longer roleplay trials, this route often lost track of choices and scene details. Check continuity as you go.',
  truncated: 'Some writing trials ended before this route returned any visible prose. A different prompt may not fix this.',
  agency: 'In writing trials this model sometimes spoke for the author’s character. Check who makes each choice.',
  continuity: 'In writing trials this model sometimes treated examples as events. Check story facts before continuing.',
  pov: 'In writing trials this model sometimes switched viewpoint or took over the author’s actions. Check first-person scenes.',
};

export const recommendationNotes = {
  trialS: 'Selective worked better in a small long-form roleplay comparison on this provider.',
  trialC: 'Guided is our starting choice after a small long-form roleplay comparison on this provider.',
  shortC: 'Guided helped in shorter writing trials. Longer stories are untested.',
  transferS: 'Estimated from a related model on another provider. Results here may differ.',
  transferC: 'Estimated from a related model on another provider. Results here may differ.',
  fictionS: 'Estimate for a fiction or roleplay model. Try Guided if it needs more direction.',
  variable: 'The underlying model can change. Guided is a starting point.',
  standard: 'Guided is the general starting point. Prompt fit is unverified.',
  unknown: 'No specific recommendation for this ID. Guided is the starting point.',
};

type Entry = readonly [keyof typeof recommendationNotes, (keyof typeof warnings)?];
const catalog: Record<Exclude<Provider, 'custom'>, Readonly<Record<string, Entry>>> = guidanceByProvider;

// Advisory only. Never infer endpoint capabilities or alter a request from a catalog match.
export function modelGuidance(provider: Provider, id: string) {
  const table = provider === 'custom' ? undefined : catalog[provider];
  const key = id.trim();
  const [basis, issue] = table && Object.hasOwn(table, key) ? table[key] : ['unknown'] as const;
  const recommended: NarrativeGuidance =
    basis === 'trialS' || basis === 'transferS' || basis === 'fictionS' ? 'selective' : 'guided';
  return { recommended, basis, note: recommendationNotes[basis], warning: issue ? warnings[issue] : undefined };
}

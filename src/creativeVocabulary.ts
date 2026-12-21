import type { Model } from './domain';

const gemma31bModelIds: Partial<Record<Model['provider'], string>> = {
  venice: 'google-gemma-4-31b-it',
  openrouter: 'google/gemma-4-31b-it',
  huggingface: 'google/gemma-4-31B-it',
};

const gemma31bGuidance = 'Avoid using “clinical” or “clinically” figuratively. Reserve these words for their literal medical meaning. When describing a character, relationship, action or creative possibility, identify the specific quality you mean and express it naturally. Avoid replacing one habitual adjective with another. Follow explicit author wording requests and preserve quotations and other wording that must remain exact.';

export function creativeVocabularyGuidance(model?: Model) {
  return model && gemma31bModelIds[model.provider] === model.id ? gemma31bGuidance : undefined;
}

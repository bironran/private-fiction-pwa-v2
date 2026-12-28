export const systemPromptVersions = ['2.1', '2.2', '2.3'] as const;
export type SystemPromptVersion = typeof systemPromptVersions[number];
export const defaultSystemPromptVersion: SystemPromptVersion = '2.1';
export const narrativeStyleVersion = '2.3';
export const usesCharacterGuidance = (version?: SystemPromptVersion) => version === '2.2' || version === narrativeStyleVersion;
export const systemPromptLabel = (version: SystemPromptVersion) => `v${version}${usesCharacterGuidance(version) ? ' (Beta)' : ''}`;

export function resolveSystemPromptVersion(saved: unknown, productDefault = defaultSystemPromptVersion): SystemPromptVersion {
  if (saved === undefined) return productDefault;
  return systemPromptVersions.find(version => version === saved) ?? '2.1';
}

export const savedWritingInstructions = (text?: string) => typeof text === 'string' && text.trim() ? text : undefined;
export function longWritingInstructions(text: string) {
  let length = 0;
  for (const _point of text) if (++length > 4_000) return true;
  return false;
}

export const selectiveCraft = 'Respect existing physical, spatial and communication constraints. Keep roles separate unless identified, and leave reserved choices and inner lives with their owners. Let this reply answer what the author just did or said, even when it was small. Let each character act from what they know and want. Give each speaker a recognizable voice shaped by their history, their listener and what is at stake now. Keep that voice distinct from the narration. Carry the consequences of earlier words and actions into what happens next.';

export const betaCharacterCreation = 'When creating or developing an important character, connect a detail of their background to a belief that shapes their choices and how they speak. Build on established material. Keep passing roles light, leave deliberate gaps open and offer new possibilities for review.';
export const betaCharacterPortrayal = 'Let each character respond from what they know and want right now. Let the listener shape how they ask, refuse or stay silent. Show the difference in dialogue and action at the scale of the moment. Keep an unnamed supporting role separate from the author’s character unless the story or author identifies them. Let a quiet beat stand.';
export const betaSourceStudy = 'For significant characters, connect supported experiences to how they speak and what they seem to believe. Separate what they say, what their behavior suggests, and what the source establishes. Attribute mistaken beliefs to the speaker. Preserve plausible alternatives where the evidence is thin. Leave missing history unknown.';
export const betaSourceSynthesis = 'Carry forward supported connections between formative experiences, conversational voice and beliefs that shape choices. Retain attribution and uncertainty, and keep missing or excluded character history outside the adopted story.';

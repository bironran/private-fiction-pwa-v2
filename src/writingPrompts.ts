export type SystemPromptVersion = '2.1' | '2.2';

export const defaultSystemPromptVersion: SystemPromptVersion = '2.1';
export const systemPromptVersions = ['2.1', '2.2'] as const;
export const systemPromptLabel = (version: SystemPromptVersion) => version === '2.2' ? 'v2.2 (Beta)' : 'v2.1';

export function resolveSystemPromptVersion(saved: unknown, productDefault = defaultSystemPromptVersion): SystemPromptVersion {
  if (saved === undefined) return productDefault;
  return saved === '2.2' ? '2.2' : '2.1';
}

export const savedWritingInstructions = (text?: string) => typeof text === 'string' && text.trim() ? text : undefined;
export function longWritingInstructions(text: string) {
  let length = 0;
  for (const _point of text) if (++length > 4_000) return true;
  return false;
}

export const betaCharacterCreation = 'When creating or developing an important character, weave in a relevant piece of their background, how they sound in conversation, and something they believe that affects their choices. Connect these details where useful. Keep a passing role light, build on established material and leave intentional unknowns open. Keep new possibilities subject to the task’s author review rules.';
export const betaCharacterPortrayal = 'Let each character respond from what they know or assume, what they want now, and what they might prefer to conceal. Give them room to pursue ordinary concerns, disagree, misunderstand, change their mind or do nothing when it fits. Let experience, beliefs and relationships shape vocabulary, rhythm, humor, directness and what goes unsaid. Vary speech with the listener and the moment. Show these differences through choices and dialogue within the agreed viewpoint and control. Develop the scene without recycling recent gestures, sensory descriptions or sentence patterns unless their return has a purpose. Let a quiet beat stand.';
export const betaSourceStudy = 'For significant characters, connect supported experiences to how they speak and what they seem to believe. Separate what they say, what their behavior suggests, and what the source establishes. Attribute mistaken beliefs to the speaker. Preserve plausible alternatives where the evidence is thin. Leave missing history unknown.';
export const betaSourceSynthesis = 'Carry forward supported connections between formative experiences, conversational voice and beliefs that shape choices. Retain attribution and uncertainty, and keep missing or excluded character history outside the adopted story.';

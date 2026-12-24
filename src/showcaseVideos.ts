import { environment } from './environment';
export const showcaseChannelUrl = 'https://www.youtube.com/channel/UCykh7lxqaqxYbytBXPHyNIw/';
export const showcasePlayerOrigin = 'https://www.youtube-nocookie.com';

type ShowcaseConcept = 'writing' | 'situations' | 'brainstorm' | 'story-builder' | 'story-builder-background';
type GuideDestination = 'coauthor' | 'ideas' | 'brainstorm' | 'generators' | 'foundation';

export interface ShowcaseVideo {
  concept: ShowcaseConcept;
  label: string;
  title: string;
  description: string;
  duration: string;
  youtubeId: string;
  watchUrl: string;
  thumbnail: string;
  guideDestination: GuideDestination;
}

function video(details: Omit<ShowcaseVideo, 'watchUrl' | 'thumbnail'>): ShowcaseVideo {
  return {
    ...details,
    watchUrl: `https://www.youtube.com/watch?v=${details.youtubeId}`,
    thumbnail: `${environment.base}showcase/${details.concept}.webp`,
  };
}

export const writingVideo = video({
  concept: 'writing', label: 'Writing', title: 'Meet your AI coauthor', duration: '1:12',
  youtubeId: 'a-Ooq5RODeE', guideDestination: 'coauthor',
  description: 'Pause the scene to talk with Coauthor. See how one creative decision shapes the next passage.',
});

export const showcaseVideos: readonly ShowcaseVideo[] = [
  writingVideo,
  video({
    concept: 'situations', label: 'Ideas and situations', title: 'Save it for the right moment', duration: '1:29',
    youtubeId: 'RZmfxCyYjOs', guideDestination: 'ideas',
    description: 'Save a clue for Ada’s return to her childhood bedroom. Watch it come back without a reminder.',
  }),
  video({
    concept: 'brainstorm', label: 'Brainstorm', title: 'Explore possibilities together', duration: '1:06',
    youtubeId: 'hWnG1Aa7j6k', guideDestination: 'brainstorm',
    description: 'Follow a hunch with Coauthor and save a possibility for later.',
  }),
  video({
    concept: 'story-builder', label: 'Story Builder', title: 'Story Builder workflow (v2.3)', duration: '1:35',
    youtubeId: 'UpbN0PZcRMo', guideDestination: 'generators',
    description: 'A disconnected phone rings. Watch a secret knock go from a suggestion in chat to the opening lines of a lighthouse mystery.',
  }),
  video({
    concept: 'story-builder-background', label: 'Story Builder + Background', title: 'Return to a world you love', duration: '1:18',
    youtubeId: 'LAmrR6IonA0', guideDestination: 'foundation',
    description: 'Bring an established world into the conversation and decide where its story goes next.',
  }),
];

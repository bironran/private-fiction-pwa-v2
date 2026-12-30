import { BackgroundGuide, type BackgroundHelp } from './BackgroundGuide';
import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AboutLink, type ArticleSlug } from './AboutLink';
import { AIConnection, useAIConnection } from './AIConnection';
import { reasoningRecommendation } from './providerConfig';
import { DriveConnection } from './DriveConnection';
import { DemoLink } from './DemoLink';
import { chapters, GuideChapter } from './GuideChapters';
import { Icon, type IconName } from './Icon';
import { RedditLink } from './RedditLink';
import { ShowcaseDialog, ShowcaseVideoCard } from './Showcase';
import { showcaseVideos, writingVideo } from './showcaseVideos';
import type { Session } from './session';
import { Dialog } from './ui';

export type GuideEntry = 'welcome' | 'contents' | 'ai' | 'existing-material';
type Page = GuideEntry | 'drive' | number;

const setupTopics = [
  { page: 'ai', label: 'Connect an AI provider', icon: 'key' },
  { page: 'drive', label: 'Google Drive and backups', icon: 'cloud' },
] as const;
const chapterArticles: Partial<Record<typeof chapters[number]['id'], { slug: ArticleSlug; title: string }>> = {
  coauthor: { slug: 'ai-roleplay', title: 'Private AI roleplay without a subscription' },
  ideas: { slug: 'story-memory', title: 'How story memory works' },
  foundation: { slug: 'story-memory', title: 'How story memory works' },
  pov: { slug: 'character-agency', title: 'Keeping control of your character' },
  generators: { slug: 'story-builder', title: 'Planning stories and creating characters' },
};
const overview = [
  { title: 'Connect your AI', text: 'Enable AI-assisted writing and brainstorming.', icon: 'key' },
  { title: 'Connect Google Drive', text: 'Keep your encrypted vault synchronized. Optional.', icon: 'cloud' },
  { title: 'Discover your creative workspace', text: 'A quick introduction to writing with Coauthor.', icon: 'book' },
] as const;

const mediaQuery = '(prefers-color-scheme: dark)';
function subscribeTheme(update: () => void) {
  const media = matchMedia(mediaQuery);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

function Topic({ icon, children, onClick }: { icon: IconName; children: ReactNode; onClick: () => void }) {
  return <button type="button" className="guide-topic" onClick={onClick}>
    <Icon name={icon} /><span>{children}</span><Icon name="chevron" />
  </button>;
}

type ReadingPage = 'contents' | 'existing-material' | number;

function GuideReading({ page, go, setup, scrollToTop }: {
  page: ReadingPage; go: (page: ReadingPage) => void; setup?: ReactNode; scrollToTop: () => void;
}) {
  const [backgroundTopic, setBackgroundTopic] = useState<BackgroundHelp>(0);
  if (page === 'contents') return <>
    <p>Everything you need to get started, at your own pace.</p>
    <h4>Interactive demos</h4>
    <div className="guide-demos">
      <DemoLink className="guide-link" demo="writing">Write together</DemoLink>
      <DemoLink className="guide-link" demo="story-builder-premise">Start with one line</DemoLink>
      <DemoLink className="guide-link" demo="story-builder">Start with background</DemoLink>
    </div>
    {setup}
    <h4>Your creative workspace</h4>
    <div className="guide-topics">{chapters.map(({ title, icon }, index) =>
      <Topic key={title} icon={icon} onClick={() => go(index)}>{title}</Topic>)}
      <Topic icon="book" onClick={() => go('existing-material')}>Writing with existing material</Topic>
    </div>
  </>;
  if (page === 'existing-material') return <BackgroundGuide topic={backgroundTopic} choose={next => {
    setBackgroundTopic(next);
    scrollToTop();
  }} />;
  const chapter = chapters[page];
  const article = chapterArticles[chapter.id];
  const video = showcaseVideos.find(video => video.guideDestination === chapter.id);
  const videoCard = video && <ShowcaseVideoCard key={video.concept} video={video} />;
  return <>
    <GuideChapter chapter={page} existingMaterial={() => go('existing-material')}
      introVideo={chapter.id === 'generators' ? videoCard : undefined} />
    {chapter.id === 'coauthor' && <DemoLink className="guide-link" demo="writing">Try it — Write with Coauthor</DemoLink>}
    {chapter.id === 'generators' && <div className="guide-demos">
      <DemoLink className="guide-link" demo="story-builder-premise">Try it · Start with one line and sketch Mara</DemoLink>
      <DemoLink className="guide-link" demo="story-builder">Try it · Start with background</DemoLink>
    </div>}
    {chapter.id !== 'generators' && videoCard}
    {article && <p><AboutLink article={article.slug}>{article.title}</AboutLink></p>}
  </>;
}

export function PreviewGuide({ close }: { close: () => void }) {
  const [page, go] = useState<ReadingPage>('contents');
  const heading = useRef<HTMLHeadingElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    content.current?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [page]);
  return <Dialog title="Guide" className="guide-dialog" close={close} headerAction={<RedditLink />}>
    <div className="guide-content" ref={content}>
      <h3 ref={heading} tabIndex={-1}>{typeof page === 'number' ? chapters[page].title :
        page === 'existing-material' ? 'Writing with existing material' : 'Private Fiction Guide'}</h3>
      <GuideReading page={page} go={go} scrollToTop={() => content.current?.scrollTo(0, 0)} />
    </div>
    <footer className="guide-footer">
      {page !== 'contents' && <button type="button" onClick={() => go('contents')}>Contents</button>}
      <button type="button" className="primary" onClick={close}>Close</button>
    </footer>
  </Dialog>;
}

export function Guide({ entry, session, close }: { entry: GuideEntry; session: Session; close: () => void }) {
  const onboarding = entry === 'welcome';
  const [page, setPage] = useState<Page>(entry);
  const [trail, setTrail] = useState<Page[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savingTheme, setSavingTheme] = useState(false);
  const [themeError, setThemeError] = useState('');
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const connection = useAIConnection(session, onboarding);
  const active = useRef(true);
  const content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const formId = useId();
  const systemDark = useSyncExternalStore(subscribeTheme, () => matchMedia(mediaQuery).matches);
  const { settings } = session.snapshot.globals;
  const dark = settings.theme === 'system' ? systemDark : settings.theme === 'dark';
  const themeLabel = dark ? 'Switch to light theme' : 'Switch to dark theme';
  const canEdit = !session.readOnly;
  const chapter = typeof page === 'number' ? chapters[page] : undefined;

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [page]);

  function go(next: Page, back = [...trail, page]) {
    connection.leave();
    setSaveError('');
    setTrail(back);
    setPage(next);
  }
  function closeGuide() {
    active.current = false;
    connection.leave();
    close();
  }
  function afterSetup(next: Page) {
    if (!onboarding || trail.at(-1) === 'contents') go('contents', []);
    else go(next);
  }
  function back() {
    if (onboarding && trail.length) go(trail[trail.length - 1], trail.slice(0, -1));
    else go('contents', []);
  }
  function start() {
    go(session.hasProvider() ? session.driveConnected ? 0 : 'drive' : 'ai');
  }
  function leaveAI() {
    connection.reset();
    afterSetup(session.driveConnected ? 0 : 'drive');
  }
  async function saveAI() {
    if (!connection.valid || saving || !canEdit) return;
    connection.stopTest();
    setSaveError('');
    setSaving(true);
    const saved = await connection.save(connection.baseline, setSaveError);
    if (!active.current || session.lockSignal.aborted) return;
    setSaving(false);
    if (saved) leaveAI();
  }
  async function toggleTheme() {
    if (savingTheme || !canEdit) return;
    setThemeError('');
    setSavingTheme(true);
    const baseline = session.snapshot.globals.settings;
    await session.settings({ ...baseline, theme: dark ? 'light' : 'dark' }, baseline, setThemeError);
    if (active.current && !session.lockSignal.aborted) setSavingTheme(false);
  }

  const title = chapter?.title ?? (page === 'welcome' ? 'Welcome to Private Fiction' : page === 'ai' ? 'Connect your AI' :
    page === 'drive' ? 'Your stories, on all your devices' :
      page === 'existing-material' ? 'Writing with existing material' : 'Private Fiction Guide');
  return <Dialog title={onboarding ? 'Getting started' : 'Guide'} className="guide-dialog" close={closeGuide}
    heading={<><span className="wordmark" aria-hidden="true">pf.</span> {onboarding ? 'Getting started' : 'Guide'}</>}
    headerAction={<>
      {!onboarding && <RedditLink />}
      <button className="guide-theme" type="button" aria-label={themeLabel} title={canEdit ? themeLabel : 'Theme can be changed in the editable tab'}
        disabled={!canEdit || savingTheme} onClick={() => void toggleTheme()}><Icon name={dark ? 'sun' : 'moon'} /></button>
    </>}>
    <div className="guide-content" ref={content}>
      {themeError && <p className="warning" role="alert">{themeError}</p>}
      {chapter && <div className="guide-chapter-nav">
        <small>Guide · {Number(page) + 1} of {chapters.length}</small>
        <button type="button" onClick={() => go('contents', [])}>Contents</button>
      </div>}
      <h3 ref={heading} tabIndex={-1}>{title}</h3>
      {page === 'welcome' && <>
        <p>Your private space to write stories, imagine new worlds and develop ideas with your AI Coauthor.</p>
        <ShowcaseVideoCard video={writingVideo} welcome />
        <button type="button" className="guide-link" aria-haspopup="dialog" onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setShowcaseOpen(true);
        }}>Discover Private Fiction</button>
        <ul className="guide-overview">
          {overview.map(({ title, text, icon }) => <li key={icon}><Icon name={icon} /><span><strong>{title}</strong><small>{text}</small></span></li>)}
        </ul>
        <p className="guide-note">You can skip any step and return to the Guide whenever you like. Writing without AI is also supported.</p>
      </>}
      {(page === 'contents' || page === 'existing-material' || typeof page === 'number') && <GuideReading page={page} go={go}
        scrollToTop={() => content.current?.scrollTo(0, 0)} setup={<>
        <h4>Setup</h4>
        <div className="guide-topics">{setupTopics.map(({ page, label, icon }) =>
          <Topic key={page} icon={icon} onClick={() => go(page)}>{label}</Topic>)}</div>
      </>} />}
      {page === 'ai' && <>
        <p>Connect one AI provider from your own account. Choose Venice, OpenRouter, Hugging Face, NanoGPT, Hypercove or a Custom endpoint.</p>
        <p>For a named provider, choose from its recommended models or enter an exact Model ID. For a Custom endpoint, enter the ID from your endpoint’s catalog.</p>
        <p className="guide-note"><AboutLink article="cost">How much does AI writing cost?</AboutLink>{' · '}
          <AboutLink article="models">Choosing an AI model</AboutLink></p>
        {!canEdit && <p className="muted">Open the editable tab to change or test the connection.</p>}
        <form id={formId} onSubmit={event => { event.preventDefault(); void saveAI(); }}>
          <AIConnection connection={connection} showHelp disabled={!canEdit || saving} />
        </form>
        <p className="guide-note">{reasoningRecommendation} Test sends a short synthetic JSON prompt. A reasoning model can connect successfully and use the test allowance before it finishes a visible reply.</p>
        <p className="guide-note">Custom requires a trusted HTTPS endpoint that allows browser requests. The app asks for approval on each device, even if Drive syncs the key. Hosting permits HTTPS connections in the browser’s content security policy. Endpoint approval is enforced by the app.</p>
      </>}
      {page === 'drive' && <>
        <p>Connect Google Drive to synchronize your encrypted vault between your computer, phone and other devices.</p>
        <ul className="guide-overview">
          <li><Icon name="lock" />Encrypted before upload</li>
          <li><Icon name="cloud" />Stored in the app’s hidden Drive folder</li>
          <li><Icon name="wifi" />Continue writing locally while offline</li>
        </ul>
        {!canEdit && <p className="muted">Open the editable tab to connect Google Drive.</p>}
        <DriveConnection session={session} guide />
        <p className="guide-note">Keep your vault passphrase and a separate encrypted backup. Manage sync and backups in <strong>Settings → Drive &amp; data</strong>.</p>
        <p><AboutLink article="privacy">How your stories stay private</AboutLink></p>
      </>}
    </div>
    <footer className="guide-footer">
      {saveError && <p className="warning" role="alert">{saveError}</p>}
      {page === 'welcome' && <>
        <button type="button" onClick={closeGuide}>Skip for now</button>
        <button type="button" className="primary" onClick={start}>Get started</button>
      </>}
      {page === 'contents' && <button type="button" className="primary" onClick={closeGuide}>{onboarding ? 'Start writing' : 'Close'}</button>}
      {page === 'ai' && <>
        <button type="button" disabled={saving} onClick={back}>Back</button>
        <button type="button" disabled={saving} onClick={leaveAI}>Skip</button>
        <button type="submit" form={formId} className="primary" disabled={!canEdit || !connection.valid || saving}>
          {saving ? 'Saving…' : 'Save & continue'}
        </button>
      </>}
      {page === 'drive' && <>
        <button type="button" onClick={back}>Back</button>
        {!session.driveConnected && <button type="button" onClick={() => afterSetup(0)}>Skip</button>}
        <button type="button" className="primary" onClick={() => afterSetup(0)}>Next</button>
      </>}
      {page === 'existing-material' && <>
        <button type="button" onClick={() => trail.length ? go(trail[trail.length - 1], trail.slice(0, -1)) : go('contents', [])}>Back</button>
        <button type="button" className="primary" onClick={closeGuide}>Close</button>
      </>}
      {typeof page === 'number' && <>
        <button type="button" onClick={back}>Back</button>
        <button type="button" onClick={closeGuide}>{onboarding ? 'Start writing' : 'Close'}</button>
        {page === chapters.length - 1
          ? <button type="button" className="primary" onClick={onboarding ? closeGuide : back}>Finish</button>
          : <button type="button" className="primary" onClick={() => go(page + 1)}>Next</button>}
      </>}
    </footer>
    {showcaseOpen && <ShowcaseDialog close={() => setShowcaseOpen(false)} startLabel="Continue setup"
      start={() => setShowcaseOpen(false)} />}
  </Dialog>;
}

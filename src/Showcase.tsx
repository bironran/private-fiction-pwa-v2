import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AboutLink } from './AboutLink';
import { DemoLink } from './DemoLink';
import { RedditLink } from './RedditLink';
import { showcaseChannelUrl, showcasePlayerOrigin, showcaseVideos, type ShowcaseVideo } from './showcaseVideos';
import { Dialog } from './ui';
import './showcase.css';

const disclosure = 'Playback connects to YouTube.';

function VideoPlayer({ video, close }: { video: ShowcaseVideo; close: () => void }) {
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const disconnect = () => setOffline(true);
    window.addEventListener('offline', disconnect);
    return () => window.removeEventListener('offline', disconnect);
  }, []);

  return <Dialog title={video.title} className="showcase-player" close={close}>
    {offline || failed
      ? <p role="status" className="showcase-player-notice">{offline
        ? 'Video playback needs an internet connection. Try again when you’re back online.'
        : 'The video player is unavailable.'}</p>
      : <iframe title={`${video.title} · YouTube player`}
        src={`${showcasePlayerOrigin}/embed/${video.youtubeId}?autoplay=1&cc_load_policy=1&playsinline=1&rel=0`}
        referrerPolicy="strict-origin" allow="autoplay; encrypted-media" allowFullScreen
        onError={() => setFailed(true)} />}
    <p>{video.description}</p>
    <div className="showcase-player-links">
      <a href={video.watchUrl} target="_blank" rel="noopener noreferrer">Watch on YouTube</a>
      {!offline && !failed && <small>Use this link if the player is blocked or unavailable.</small>}
    </div>
  </Dialog>;
}

export function ShowcaseVideoCard({ video, variant = 'compact', disclosureId, welcome = false, reading }: {
  video: ShowcaseVideo; variant?: 'feature' | 'gallery' | 'compact'; disclosureId?: string; welcome?: boolean; reading?: ReactNode;
}) {
  const [playing, setPlaying] = useState(false);
  const noteId = useId();
  const demos = useRef<HTMLHeadingElement>(null);
  const durationId = useId();
  const title = welcome ? 'Meet your Coauthor' : video.title;
  return <article className={`showcase-video showcase-video-${variant}`}>
    <button type="button" className="showcase-play" aria-label={`Play ${title}`}
      aria-haspopup="dialog" aria-describedby={`${durationId} ${disclosureId ?? noteId}`} onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        setPlaying(true);
      }}>
      <span className="showcase-thumb">
        <img src={video.thumbnail} alt="" loading={variant === 'feature' ? 'eager' : 'lazy'}
          decoding="async" onError={event => { event.currentTarget.hidden = true; }} />
        <span className="showcase-play-badge"><span aria-hidden="true">▶ Play</span><span id={durationId}>{video.duration}</span></span>
      </span>
      <span className="showcase-video-copy">
        <span className="showcase-concept">{welcome ? 'Optional introduction' : video.label}</span>
        <span className="showcase-video-title">{title}</span>
        <span className="showcase-video-description">{welcome ? 'See what writing together feels like.' : video.description}</span>
        {!disclosureId && <small id={noteId}>{disclosure}</small>}
      </span>
    </button>
    {reading && <p className="showcase-reading-link">{reading}</p>}
    {playing && createPortal(<VideoPlayer video={video} close={() => setPlaying(false)} />, document.body)}
  </article>;
}

type ShowcaseAction = { startLabel: string; start: () => void };

export function Showcase({ startLabel, start, inDialog = false }: ShowcaseAction & { inDialog?: boolean }) {
  const noteId = useId();
  const demos = useRef<HTMLHeadingElement>(null);
  const [intro, ...more] = showcaseVideos;
  const Tagline = inDialog ? 'h3' : 'h1';
  return <section className="showcase" aria-label="Discover Private Fiction">
    <header className="showcase-intro">
      {!inDialog && <p className="showcase-intro-label">Discover Private Fiction</p>}
      <Tagline>Write the story.<br /><span>Talk about the story.</span></Tagline>
      <p className="showcase-subtitle">Two conversations. One creative partner.</p>
      <p>Write what happens in Story. Talk it through with Coauthor, where you can disagree, explore possibilities and decide together what happens next. Your conversation can shape the fiction while staying outside it.</p>
      <div className="showcase-actions">
        <button type="button" className="primary" onClick={start}>{startLabel}</button>
        <a href={`#${noteId}-demos`} onClick={event => {
          event.preventDefault();
          demos.current?.focus();
          demos.current?.scrollIntoView({ block: 'start' });
        }}>Try a demo without a key</a>
      </div>
      <p className="showcase-cost">Write locally for free. AI replies use your own provider key and may cost money.</p>
      <div className="showcase-actions showcase-social">
        <a href={showcaseChannelUrl} target="_blank" rel="noopener noreferrer">Visit our YouTube channel <span aria-hidden="true">↗</span></a>
        <RedditLink />
        <AboutLink>About Private Fiction</AboutLink>
      </div>
    </header>
    <section className="showcase-demos" aria-labelledby={noteId + '-demos'}>
      <h2 id={noteId + '-demos'} ref={demos} tabIndex={-1}>Try Private Fiction</h2>
      <p>See what it feels like to write with an AI creative partner. These guided demos open in a new tab and need no account, API key or setup.</p>
      <div className="showcase-demo-grid">
        <article>
          <h3>Write together</h3>
          <p>Ask Coauthor for a subtle clue. Disagree about what happens next. Watch your conversation change the story.</p>
          <DemoLink demo="writing">Try the writing demo</DemoLink>
        </article>
        <article>
          <h3>Start with one line</h3>
          <p>Sketch a lighthouse keeper with Coauthor. See how a childhood ritual changes the way she answers a call.</p>
          <DemoLink demo="story-builder-premise">Try Story Builder</DemoLink>
        </article>
        <article>
          <h3>Start with background</h3>
          <p>Build a story from notes or reference material. See how sequel notes shape a statesman’s private voice and the opening.</p>
          <DemoLink demo="story-builder">Try the background demo</DemoLink>
        </article>
      </div>
    </section>
    <small className="showcase-disclosure" id={noteId}>{disclosure}</small>
    <ShowcaseVideoCard video={intro} variant="feature" disclosureId={noteId}
      reading={<AboutLink article="character-agency">Keeping control of your character</AboutLink>} />
    <div className="showcase-gallery">
      {more.map(video => <ShowcaseVideoCard key={video.concept} video={video} variant="gallery" disclosureId={noteId}
        reading={video.concept === 'situations' ? <AboutLink article="story-memory">How story memory works</AboutLink> :
          video.concept === 'story-builder' ? <AboutLink article="story-builder">Planning stories and creating characters</AboutLink> : undefined} />)}
    </div>
  </section>;
}

export function ShowcaseDialog({ close, ...action }: ShowcaseAction & { close: () => void }) {
  return createPortal(<Dialog title="Discover Private Fiction" className="showcase-dialog" close={close}>
    <Showcase {...action} inDialog />
  </Dialog>, document.body);
}

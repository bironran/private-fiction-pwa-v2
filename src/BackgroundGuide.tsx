import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Dialog } from './ui';
import { DemoLink } from './DemoLink';

const topics = ['Bring your own world', 'Choose your story', 'Let Coauthor read', 'Make it yours'] as const;
export type BackgroundHelp = 0 | 1 | 2 | 3;

export function BackgroundGuide({ topic, choose }: { topic: BackgroundHelp; choose: (topic: BackgroundHelp) => void }) {
  return <>
    <nav className="background-guide-topics" aria-label="Writing with existing material topics">
      {topics.map((name, index) => <button type="button" key={name} className="outline" aria-pressed={index === topic}
        onClick={() => choose(index as BackgroundHelp)}>{name}</button>)}
    </nav>
    {topic === 0 && <>
      <h4>Bring your own world</h4>
      <p>Open <strong>Background &amp; reference → Add background</strong>. Paste text, import TXT, TEXT, Markdown or ZIP, or review an original PNG or JSON character card. Check the files and their reading order before saving.</p>
      <p>Use short reference notes directly. In a generator you can prepare a larger collection before adding reviewed material to your story. For an ordinary story, you can open a separate generator to prepare the collection.</p>
      <p>Keep your original files. Source preparation encrypts them on this device. Copies, sync and standard backups carry your reviewed Background and direction.</p>
      <DemoLink className="guide-link" demo="story-builder">Try it — Build a story from background material</DemoLink>
    </>}
    {topic === 1 && <>
      <h4>Choose your story</h4>
      <ul>
        <li><strong>Use as reference.</strong> Keep the harbor’s rules and atmosphere for inspiration.</li>
        <li><strong>Continue the story.</strong> Start after Mara closes the lighthouse.</li>
        <li><strong>Same world, new story.</strong> Follow a new crew a century later.</li>
        <li><strong>Same characters, new plot.</strong> Let Mara and her crew investigate a different mystery.</li>
        <li><strong>Replay the original story.</strong> Begin at the lighthouse and let your choices change events.</li>
        <li><strong>Or something else…</strong> “Keep the academy’s magic rules and only two characters. Move the detective’s investigation to the harbor.”</li>
      </ul>
      <p>You decide what carries into your story when you review the proposed Background and direction.</p>
    </>}
    {topic === 2 && <>
      <h4>Let Coauthor read</h4>
      <p><strong>Automatic</strong> can review document openings and suggest how far to read each one. Approve the openings first, then edit the recommended passage counts before approving close reading. Continue the story starts with the chosen reading scope.</p>
      <p><strong>Comprehensive</strong> reads all selected passages. <strong>Quick</strong> samples parts of the collection and can miss important details.</p>
      <p>Check the request counts and token allowances before approving each batch. Your provider may charge for requests already sent when you pause. Saved passages can be used again after you reopen.</p>
      <div className="card guide-example">Choose scope → Approve a batch → Review what Coauthor read</div>
    </>}
    {topic === 3 && <>
      <h4>Make it yours</h4>
      <p>Review the coverage and source passages, then edit and select the sections you want to keep. Apply a reviewed Foundation addition or accept the material as reference only. Foundation and Opening suggestions are separate actions.</p>
      <p><strong>Background insights (Brief)</strong> is optional study of saved Background. A <strong>discussion summary</strong> preserves what you discussed with Coauthor. Review either before accepting it.</p>
      <p>Copies and exports can carry saved Background, Brief and reviewed Foundation direction. Keep the original files separately if you want to prepare them again on another device.</p>
    </>}
  </>;
}

export function BackgroundSheet({ title, topic, close, actions, children, className = '' }: {
  title: string; topic: BackgroundHelp; close: () => void; actions?: ReactNode; children: ReactNode; className?: string;
}) {
  const [help, setHelp] = useState<BackgroundHelp>();
  const reading = useRef<HTMLDivElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLSpanElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (help !== undefined) {
      guide.current?.scrollTo(0, 0);
      if (!wasOpen.current) heading.current?.focus({ preventScroll: true });
    } else if (wasOpen.current) {
      opener.current?.focus({ preventScroll: true });
    }
    wasOpen.current = help !== undefined;
  }, [help]);
  useLayoutEffect(() => { reading.current?.scrollTo(0, 0); }, [title]);

  const showingHelp = help !== undefined;
  const label = showingHelp ? 'Writing with existing material' : title;
  const back = () => setHelp(undefined);
  return <Dialog title={label} heading={<span ref={heading} tabIndex={-1}>{label}</span>}
    className={`preparation-sheet background-dialog background-sheet ${className}`} close={showingHelp ? back : close}
    headerAction={!showingHelp && <button type="button" ref={opener} className="preparation-link" onClick={() => setHelp(topic)}>Help</button>}>
    <div className="preparation-body background-sheet-body" ref={reading} hidden={showingHelp}>{children}</div>
    {actions && <footer className="preparation-footer background-sheet-footer" hidden={showingHelp}>{actions}</footer>}
    {showingHelp && <>
      <div ref={guide} className="preparation-body background-sheet-body"><BackgroundGuide topic={help} choose={setHelp} /></div>
      <footer className="preparation-footer"><button type="button" className="primary" onClick={back}>Back to {title.toLowerCase()}</button></footer>
    </>}
  </Dialog>;
}

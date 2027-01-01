import { SensoryBatchDialog } from './SensoryBatchDialog';
import { SketchOptions, SketchSupplement, StorySketchMenu, StoryTools } from './StoryBuilderNotes';
import type { DocumentNavigation } from './StoryDocument';
import { Dialog } from './ui';
import { NarrativeStyleDialog } from './NarrativeStyleDialog';
import { WritingInstructionsDialog } from './WritingInstructionsDialog';
import type { ScenePosition } from './scenes';
import { LibraryShelf, LibraryStart } from './LibraryShelf';
import { BackgroundSheet } from './BackgroundGuide';
import type { SourceReviewDraft } from './SourceAdaptationDialog';
import { environment } from './environment';
import { BackgroundDialog, BackgroundReference, type FoundationView } from './BackgroundPane';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { ConversationPane, DevelopmentPane, StoryPane, type CreationIntent, type Panel } from './Panes';
import { Panels } from './Panels';
import { Icon, type IconName } from './Icon';
import { limitedContinuity, uniqueTitle, type Entry, type Workspace } from './domain';
import { showStorySetup } from './preparationState';
import type { Session } from './session';
import { DiscussionSummaryReview, PreparationDetail, QuickStorySetup, ReviewStory, type ReviewDraft } from './StoryPreparation';
import { useViewport } from './ui';

type Overlay = { panel?: Panel; parents: Panel[]; scope?: string };
type PanelFocus = { kind: 'library'; target: Entry['kind'] } | { kind: 'composer'; scope?: string } |
  { kind: 'connection'; scope?: string; chain?: string };

export function App({ session, lock, newVault }: { session: Session; lock: () => Promise<void>; newVault?: boolean }) {
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const storagePressure = useSyncExternalStore(session.syncDiagnostics.subscribe, session.syncDiagnostics.storagePressure);
  const { globals, source } = state;
  const [workspace, setWorkspace] = useState<Workspace>('writing');
  const [mobile, setMobile] = useState('story');
  const [view, setView] = useState<'ideas' | 'memory' | 'tools'>('ideas');
  const [dockWidth, setDockWidth] = useState(window.innerWidth);
  const [tools, setTools] = useState<{ scope: string; notes: boolean; filter?: string; expanded?: boolean }>();
  const [documentFocus, setDocumentFocus] = useState<{ scope: string; navigation: DocumentNavigation; back: Overlay; mobile: string; top?: number; trigger?: HTMLElement }>();
  const [foundationView, selectFoundation] = useState<FoundationView>('foundation');
  const [overlay, setOverlay] = useState<Overlay>(() => ({ panel: newVault ? { kind: 'guide', entry: 'welcome' } : undefined, parents: [] }));
  const recoveryPanel = overlay.panel?.kind === 'settings' && overlay.panel.aiConnection;
  const panel = (!overlay.scope || overlay.scope === source?.id) && !(recoveryPanel && session.readOnly)
    ? overlay.panel : undefined;
  const sourceReviewDraft = useRef<SourceReviewDraft | undefined>(undefined);
  const [reviewDraft, setReviewDraft] = useState<ReviewDraft>();
  const [split, setSplit] = useState<Partial<Record<Workspace, number>>>({});
  const [seen, setSeen] = useState<string>();
  const [dismissedPressure, setDismissedPressure] = useState<typeof storagePressure>();
  const [sceneReturn, setSceneReturn] = useState<{ scope: string; trigger: string; top: number; pane: 'writing' | 'memory' | 'ideas' }>();
  const shell = useRef<HTMLDivElement>(null);
  const focusAfterPanel = useRef<PanelFocus>(undefined);
  const lastEntry = source && globals.entries.find(entry => entry.id === source.id);
  const title = lastEntry?.title ?? source?.title;
  const work = source?.kind === 'project' ? 'brainstorm' : workspace;
  const pane = work === 'writing' ? (mobile === 'coauthor' ? 'coauthor' : 'story') :
    (mobile === 'ideas' || mobile === 'memory' ? mobile : 'coauthor');
  const width = split[work] ?? (work === 'writing' ? 58 : 49);
  const dockTools = dockWidth > 760 && dockWidth * width / 100 >= 360 && dockWidth * (100 - width) / 100 >= 340;
  const currentView = source?.kind === 'project' && dockTools ? view : view === 'tools' ? 'ideas' : view;
  const latestReply = source?.writing.findLast(message => message.kind === 'partner');
  const unread = Boolean(latestReply && latestReply.id !== seen && (mobile !== 'coauthor' || work !== 'writing'));
  const lastComposer = useRef<{ scope: string; workspace: Workspace | undefined } | undefined>(undefined);
  const menus = useRef<HTMLDetailsElement>(null);
  const newStory = useRef<HTMLButtonElement>(null);
  const newGenerator = useRef<HTMLButtonElement>(null);

  useViewport();

  useLayoutEffect(() => {
    if (panel) return;
    const target = focusAfterPanel.current;
    focusAfterPanel.current = undefined;
    if (!target || session.readOnly || session.lockSignal.aborted) return;
    if (target.kind === 'library') {
      (target.target === 'story' ? newStory : newGenerator).current?.focus({ preventScroll: true });
      return;
    }
    if (target.scope !== source?.id) return;
    const current = shell.current?.querySelector('.pane.mobile-active');
    const composer = current?.querySelector<HTMLElement>('.composer textarea');
    if (target.kind === 'connection') {
      const connect = document.querySelector<HTMLElement>('.recovery-toast [data-connect-ai]');
      const retry = Array.from(shell.current?.querySelectorAll<HTMLElement>('[data-retry-discussion]') ?? [])
        .find(item => item.dataset.retryDiscussion === target.chain && item.getClientRects().length > 0);
      (connect ?? retry ?? composer)?.focus({ preventScroll: true });
    } else {
      composer?.focus({ preventScroll: true });
    }
  }, [panel, source?.id, session, work, pane]);

  useEffect(() => {
    let current = true;
    void session.resumeDevice().then(next => {
      if (next && current) {
        setWorkspace(next);
        setMobile(next === 'writing' ? 'story' : 'coauthor');
      }
    });
    return () => { current = false; };
  }, [session]);

  useEffect(() => {
    const clearPanel = () => { setOverlay({ parents: [] }); setReviewDraft(undefined); };
    session.lockSignal.addEventListener('abort', clearPanel, { once: true });
    return () => session.lockSignal.removeEventListener('abort', clearPanel);
  }, [session]);

  useEffect(() => {
    if (recoveryPanel && (session.readOnly || overlay.scope !== source?.id)) setOverlay({ parents: [] });
  }, [recoveryPanel, session.readOnly, overlay.scope, source?.id]);

  useEffect(() => {
    setSceneReturn(undefined);
    setDocumentFocus(undefined);
    setTools(undefined);
    setView(source?.kind === 'project' ? 'tools' : 'ideas');
  }, [source?.id, source?.kind]);

  useEffect(() => {
    const element = shell.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => setDockWidth(entries[0].contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [source?.id]);

  useEffect(() => { if (!storagePressure) setDismissedPressure(undefined); }, [storagePressure]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = globals.settings.theme;
    // Preserve the nonsensitive appearance on the lock screen.
    return () => { root.dataset.theme = globals.settings.theme; };
  }, [globals.settings.theme]);

  useEffect(() => {
    const ms = globals.settings.idleMinutes * 60_000;
    let timer: ReturnType<typeof setTimeout>;
    let last = Date.now();
    const arm = () => {
      clearTimeout(timer);
      last = Date.now();
      timer = setTimeout(() => void lock(), ms);
    };
    const check = () => {
      if (document.visibilityState === 'hidden') session.checkpoint();
      else if (Date.now() - last >= ms) void lock();
      else session.resumeDriveOnForeground();
    };
    const events = ['pointerdown', 'keydown', 'touchstart'];
    events.forEach(name => window.addEventListener(name, arm, { passive: true }));
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pagehide', session.checkpoint);
    window.addEventListener('pageshow', check);
    arm();
    return () => {
      clearTimeout(timer);
      events.forEach(name => window.removeEventListener(name, arm));
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pagehide', session.checkpoint);
      window.removeEventListener('pageshow', check);
    };
  }, [globals.settings.idleMinutes, lock, session]);

  useEffect(() => {
    if (latestReply && work === 'writing' && (mobile === 'coauthor' || !matchMedia('(max-width: 760px)').matches)) setSeen(latestReply.id);
  }, [latestReply, work, mobile]);

  function switchWorkspace(next: Workspace) {
    if (next !== work) session.leaveBackground();
    setWorkspace(next);
    session.rememberWorkspace(next);
    setMobile(next === 'writing' ? 'story' : 'coauthor');
    session.checkpoint();
  }

  useEffect(() => {
    const reviewMemory = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== source?.id) return;
      setOverlay({ parents: [] });
      choose('memory');
      requestAnimationFrame(() => {
        const details = document.querySelector<HTMLDetailsElement>('#remembered-details');
        if (details) { details.open = true; details.scrollIntoView({ block: 'nearest' }); }
      });
    };
    window.addEventListener('pf-review-memory', reviewMemory);
    return () => window.removeEventListener('pf-review-memory', reviewMemory);
  }, [source?.id, work]);

  function jumpScene(position: ScenePosition, trigger?: HTMLElement) {
    if (!source) return;
    if (trigger) {
      const from = work === 'writing' ? 'writing' : trigger.closest('[aria-label="Ideas"]') ? 'ideas' : 'memory';
      setSceneReturn({ scope: source.id, trigger: trigger.dataset.sceneJump ?? '',
        top: trigger.closest('.reading')?.scrollTop ?? session.readingPosition(from), pane: from });
    }
    switchWorkspace('writing');
    requestAnimationFrame(() => {
      const story = shell.current?.querySelector<HTMLElement>('.story-reading');
      const target = document.getElementById(`turn-${position.version}`)?.querySelector<HTMLElement>(`[data-story-field="${position.field}"]`);
      if (!story || !target) return;
      const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
      let remaining = position.at;
      let node = walker.nextNode();
      while (node && remaining >= (node.textContent?.length ?? 0)) {
        remaining -= node.textContent?.length ?? 0;
        node = walker.nextNode();
      }
      if (node) {
        const range = document.createRange();
        range.setStart(node, remaining);
        range.setEnd(node, Math.min(remaining + 45, node.textContent?.length ?? 0));
        story.scrollTop += range.getBoundingClientRect().top - story.getBoundingClientRect().top - 18;
        story.focus({ preventScroll: true });
        if (typeof Highlight === 'function' && CSS.highlights) {
          const highlight = new Highlight(range);
          CSS.highlights.set('situation-preview', highlight);
          setTimeout(() => {
            if (CSS.highlights.get('situation-preview') === highlight) CSS.highlights.delete('situation-preview');
          }, 3000);
        } else {
          target.classList.add('scene-jump-highlight');
          setTimeout(() => target.classList.remove('scene-jump-highlight'), 3000);
        }
      }
    });
  }

  function returnToScenes() {
    if (!sceneReturn || sceneReturn.scope !== source?.id) return;
    const { trigger, top, pane } = sceneReturn;
    setSceneReturn(undefined);
    CSS.highlights?.delete('situation-preview');
    if (pane !== 'writing') {
      switchWorkspace('brainstorm');
      choose(pane);
    } else {
      setMobile('coauthor');
    }
    requestAnimationFrame(() => {
      const reading = shell.current?.querySelector<HTMLElement>(pane === 'writing' ? '.chat-reading' : '.material-reading');
      const button = reading?.querySelector<HTMLElement>(`[data-scene-jump="${CSS.escape(trigger)}"]`);
      if (button) {
        button.closest('details.scene-row')?.setAttribute('open', '');
        button.closest('details.scene-list')?.setAttribute('open', '');
        button.closest('details.memory-disclosure')?.setAttribute('open', '');
        button.focus({ preventScroll: true });
      } else reading?.focus({ preventScroll: true });
      if (reading) reading.scrollTop = top;
    });
  }

  function openSituationReview(group: string) {
    switchWorkspace('writing');
    setMobile('coauthor');
    requestAnimationFrame(() => {
      const card = document.getElementById(`situation-review-${group}`);
      card?.scrollIntoView({ block: 'nearest' });
      card?.focus({ preventScroll: true });
    });
  }

  function reviewSceneTiming(idea: string) {
    switchWorkspace('brainstorm');
    choose('ideas');
    requestAnimationFrame(() => {
      const target = shell.current?.querySelector<HTMLElement>(`[data-idea-review="${CSS.escape(idea)}"]`);
      target?.scrollIntoView({ block: 'nearest' });
      target?.querySelector('button')?.focus({ preventScroll: true });
    });
  }

  function jump(version: string) {
    switchWorkspace('writing');
    requestAnimationFrame(() => document.getElementById(`turn-${version}`)?.scrollIntoView({ block: 'start' }));
  }

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (!event.altKey || !source || panel) return;
      if (event.key.toLowerCase() === 'b' && source.kind === 'story') {
        event.preventDefault();
        switchWorkspace(work === 'writing' ? 'brainstorm' : 'writing');
      }
      if (event.key === '1' || event.key === '2') {
        event.preventDefault();
        const chosen = event.key === '1' ? work === 'writing' ? 'story' : 'coauthor' : work === 'writing' ? 'coauthor' : currentView;
        setMobile(chosen);
        requestAnimationFrame(() => {
          const name = chosen === 'story' ? 'Story draft' : chosen === 'coauthor' ? work === 'writing' ? 'Writing Coauthor draft' : 'Brainstorm draft' : 'Foundation';
          document.querySelector<HTMLElement>(`[aria-label="${name}"]`)?.focus();
        });
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [work, source, currentView, panel]);

  const choose = (next: 'memory' | 'ideas' | 'tools') => { setView(next); if (next !== 'tools') setMobile(next); };
  function showStoryTools(next: { notes: boolean; filter?: string }) {
    if (source?.kind !== 'project') return;
    setTools({ scope: source.id, expanded: true, ...next });
    if (dockTools) {
      setView('tools');
      setOverlay({ parents: [] });
    } else {
      setMobile('coauthor');
      setOverlay({ panel: { kind: 'story-tools' }, scope: source.id, parents: [] });
    }
  }
  function openDocument(navigation: DocumentNavigation) {
    if (source?.kind !== 'project') return;
    const back = overlay.panel ? overlay : { parents: [] };
    setDocumentFocus({ scope: source.id, navigation, back, mobile,
      top: shell.current?.querySelector('.chat-reading')?.scrollTop, trigger: document.activeElement as HTMLElement | null ?? undefined });
    if (session.proposalDiscussion) session.detachProposal();
    setOverlay({ parents: [] });
    setMobile('coauthor');
  }
  function closeDocument() {
    if (!documentFocus || !source) return;
    const { top, trigger, back, mobile: previousPane } = documentFocus;
    setDocumentFocus(undefined);
    setOverlay(back);
    setMobile(previousPane);
    if (reviewDraft && (back.panel?.kind === 'review-story' || back.parents.some(parent => parent.kind === 'review-story'))) {
      const field = documentFocus.navigation.field;
      setReviewDraft({ ...reviewDraft, source: { ...reviewDraft.source, [field]: source[field] } });
    }
    requestAnimationFrame(() => {
      const reading = shell.current?.querySelector('.chat-reading');
      if (reading && top !== undefined) reading.scrollTop = top;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    });
  }

  function closeMenu() {
    if (menus.current?.open) {
      menus.current.querySelector('summary')?.focus();
      menus.current.open = false;
    }
  }
  function openPanel(next: Panel) {
    closeMenu();
    if (source?.kind === 'project') {
      if (next.kind === 'story-document') { openDocument(next.navigation); return; }
      if (next.kind === 'rewrite-directions') {
        const field = source.brainstorm.find(row => row.id === next.origin.message)?.proposals?.find(row => row.id === next.origin.proposal)?.kind;
        if (field === 'foundation' || field === 'opening') openDocument({ field, origin: next.origin });
        return;
      }
      if (next.kind === 'story-tools' || next.kind === 'prepare-story' || next.kind === 'organize-notes') {
        showStoryTools({ notes: next.kind === 'organize-notes', filter: next.kind === 'organize-notes' ? next.owner : undefined });
        return;
      }
    }
    if (next.kind === 'references') selectFoundation('background');
    const scoped = next.kind === 'prepare-story' || next.kind === 'quick-setup' || next.kind === 'references' ||
      next.kind === 'story-settings' || next.kind === 'sketch-options' || next.kind === 'story-sketch-menu' || next.kind === 'sensory-batch' || next.kind === 'save-sketch' ||
      next.kind === 'foundation' || next.kind === 'opening-editor' || next.kind === 'project-text' || next.kind === 'proposal' || next.kind === 'rewrite-directions';
    setOverlay({ panel: next, parents: [], scope: scoped ? source?.id : undefined });
  }
  function drillPanel(next: Panel, creationParent?: Extract<Panel, { kind: 'new' }>) {
    if (source?.kind === 'project' && next.kind === 'story-document') { openDocument(next.navigation); return; }
    if (source?.kind === 'project' && next.kind === 'organize-notes') { openPanel(next); return; }
    if (next.kind === 'references') selectFoundation('background');
    setOverlay(value => value.panel !== overlay.panel ? value : {
      panel: next, scope: source?.id, parents: panel ? [...value.parents, creationParent ?? panel] : [],
    });
  }
  function replacePanel(next: Panel) {
    setOverlay(value => ({ ...value, panel: next }));
  }
  function closePanel(savedField?: import('./domain').MaterialField, editOpening = false) {
    if (!panel) return;
    setOverlay(value => {
      if (value.panel !== panel) return value;
      const parent = value.parents.at(-1);
      return parent ? { ...value, panel: editOpening && parent.kind === 'new' ? { ...parent, returnFocus: 'opening' } : parent,
        parents: value.parents.slice(0, -1) } : { parents: [] };
    });
    if (panel.kind === 'review-story') setReviewDraft(undefined);
    if (savedField && documentFocus?.navigation.field === savedField) {
      setDocumentFocus({ ...documentFocus, navigation: { field: savedField, savedOnly: true } });
    }
    if (overlay.parents.at(-1)?.kind === 'review-story') {
      const saved = session.snapshot.source;
      if (saved) setReviewDraft(draft => {
        if (draft?.source.id !== saved.id) return draft;
        if (savedField) return { ...draft, source: { ...draft.source, [savedField]: saved[savedField] } };
        if (panel.kind === 'discussion-summary') return { ...draft, source: { ...draft.source, facts: saved.facts, writing: saved.writing } };
        if (panel.kind === 'partnership' || panel.kind === 'personality') return { ...draft, source: { ...draft.source, partnership: saved.partnership } };
        if (panel.kind === 'story-settings') return { ...draft, source: { ...draft.source, partnership: saved.partnership,
          writingInstructions: saved.writingInstructions, narrativeStyle: saved.narrativeStyle } };
        return draft;
      });
    }
    if (panel.kind === 'guide' && panel.entry === 'welcome') focusAfterPanel.current = { kind: 'library', target: 'story' };
    if (panel.kind === 'settings' && panel.aiConnection) {
      focusAfterPanel.current = { kind: 'connection', scope: overlay.scope, chain: panel.connectionChain };
    }
    if (panel.kind === 'new' && !panel.intent) focusAfterPanel.current = { kind: 'library', target: panel.target };
  }
  function finishBackground() {
    const parent = overlay.parents.at(-1);
    if (parent?.kind !== 'references') { closePanel(); return; }
    const parents = overlay.parents.slice(0, -1);
    const origin = parents.pop();
    const saved = session.snapshot.source;
    if (origin?.kind === 'review-story' && saved) {
      setReviewDraft(draft => draft?.source.id === saved.id ? {
        ...draft, source: { ...draft.source, background: saved.background, backgroundBrief: saved.backgroundBrief,
          ...(panel?.kind === 'background' && panel.panel.view === 'adapt-source' && { foundation: saved.foundation }) },
      } : draft);
    }
    setOverlay(value => value.panel === panel ? { ...value, panel: origin, parents } : value);
  }
  function reviewStory(fromPreparation = false) {
    if (!source || source.kind !== 'project') return;
    closeMenu();
    setReviewDraft(draft => draft?.source.id === source.id ? draft : { source, title: uniqueTitle(title ?? source.title, globals.entries, 'story'),
      options: { ideas: true, summaries: true, opening: true, background: true } });
    setOverlay({ panel: { kind: 'review-story' }, scope: source.id, parents: fromPreparation && panel ? [panel] : [] });
  }
  function onCreated(scope: string, after?: Panel, intent?: CreationIntent) {
    const saved = session.snapshot.source;
    if (session.lockSignal.aborted || saved?.id !== scope || session.readOnly) return;
    switchWorkspace(saved.kind === 'project' ? 'brainstorm' : 'writing');
    selectFoundation('foundation');
    const setup: Panel | undefined = saved.kind === 'project' || intent ? undefined :
      !session.readOnly && showStorySetup(session.snapshot.globals.settings) ? { kind: 'quick-setup' } : undefined;
    const panel = intent === 'passage' ? { kind: 'passage' } as const : after ?? setup;
    if (intent === 'play' || intent === 'idea') focusAfterPanel.current = { kind: 'composer', scope };
    setOverlay({ panel, scope, parents: after && setup ? [setup] : [] });
  }
  function closeSensoryBatch() {
    closePanel();
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>('dialog[open] [data-sensory-entry]') ??
        shell.current?.querySelector<HTMLElement>('[data-sensory-entry]');
      target?.focus({ preventScroll: true });
    });
  }
  function goToDiscussion(focus = true) {
    setDocumentFocus(undefined);
    setOverlay({ parents: [] });
    switchWorkspace('brainstorm');
    if (focus) requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('[aria-label="Brainstorm draft"]')?.focus());
  }
  function discussBackground(candidate?: string) {
    goToDiscussion();
    session.discussBackground(candidate);
  }
  async function openSource(entry?: Entry) {
    if (menus.current) menus.current.open = false;
    if (entry?.id !== source?.id) {
      sourceReviewDraft.current = undefined;
      selectFoundation('foundation');
      setOverlay({ parents: [] });
      setReviewDraft(undefined);
    }
    switchWorkspace(entry?.kind === 'project' ? 'brainstorm' : 'writing');
    await session.open(entry);
  }

  const localSaveFailure = state.quotaSaveFailed || session.draftSaveFailed || session.editSaveFailed;
  const canConnectAI = Boolean(state.error && state.needsAIConnection && !localSaveFailure &&
    !state.staleForwardDraft && storagePressure !== 'full' && !session.readOnly);
  const compactConnection = Boolean(source && canConnectAI);
  const ordinaryConnection = compactConnection && globals.settings.model?.provider !== 'custom';
  const recoveryNotice = (state.error || session.draftSaveFailed || session.editSaveFailed) &&
    !(state.staleForwardDraft && state.needsAIConnection && !localSaveFailure) &&
    <div className={`error-toast recovery-toast${compactConnection ? ' connection-notice' : ''}`} role="alert">
      <span className="connection-notice-copy">{ordinaryConnection ? <>
        <span className="connection-full-copy">Connect your AI provider to get a reply. Your writing is still here.</span>
        <span className="connection-short-copy">Connect AI to get a reply.<span> Your writing is still here.</span></span>
      </> : (localSaveFailure && state.needsAIConnection ? '' : state.error) ||
        (session.editSaveFailed ? 'An edit still needs a local save.' : 'Recovery information still needs a local save.')}</span>
      {canConnectAI && <>
        <button type="button" className="primary" data-connect-ai onClick={() => drillPanel({ kind: 'settings', aiConnection: true, connectionChain: state.errorChain })}>Connect AI</button>
        <button type="button" onClick={() => drillPanel({ kind: 'guide', entry: 'ai' })}>Guide</button>
      </>}
      {session.editSaveFailed && <><button type="button" onClick={() => void session.retryEdit()}>Retry edit</button><button type="button" onClick={session.discardEdit.bind(session)}>Discard unsaved edit</button></>}
      {session.draftSaveFailed && <button type="button" onClick={() => void session.retryDraftSave()}>Retry recovery save</button>}
      {session.unsavedInput && <button type="button" onClick={() => openPanel({ kind: 'unsaved-input' })}>Copy unsaved input…</button>}
      {(state.quotaSaveFailed || storagePressure === 'full') && <button type="button" onClick={() => openPanel({ kind: 'settings', driveData: true, savedBackup: true })}>Back up saved writing…</button>}
      {state.errorChain && <button type="button" aria-label={canConnectAI ? 'Diagnostics' : 'View diagnostics'}
        title={compactConnection ? 'Diagnostics' : undefined} onClick={() => openPanel({ kind: 'diagnostics', chain: state.errorChain })}>
        <span className="connection-action-label">{canConnectAI ? 'Diagnostics' : 'View diagnostics'}</span>
        {compactConnection && <span className="connection-action-icon"><Icon name="activity" /></span>}
      </button>}
      <button type="button" aria-label="Dismiss notice" title={compactConnection ? 'Dismiss notice' : undefined} onClick={session.dismiss}>
        <span className="connection-action-label">{canConnectAI ? 'Dismiss' : '×'}</span>
        {compactConnection && <span className="connection-action-icon"><Icon name="close" /></span>}
      </button>
    </div>;

  const emptyLibrary = !state.downloadingSource && !globals.entries.some(entry => !entry.deleted);
  const downloadNotice = state.downloadingSource === 'project' ? 'Downloading generator…' :
    state.downloadingSource === 'story' ? 'Downloading story…' : undefined;
  const localNotice = downloadNotice ?? (state.optimize ? 'Optimizing story storage' : session.readOnly ? 'Read-only tab' :
    state.saving ? 'Saving…' : state.stream ? 'Writing…' : state.error ? 'Needs attention' : undefined);
  const reducedMemory = state.damaged || (source && limitedContinuity(source, state.derived));
  const syncLabels: Record<string, string> = {
    Synced: 'Synced', 'Syncing…': 'Syncing…', 'Pending upload': 'Upload pending', 'Pending remote refresh': 'Refresh pending',
    'Uncertain publication': 'Upload uncertain', 'Review saved versions': 'Review versions', 'Connecting…': 'Connecting…',
  };
  const driveNotice = state.driveStatus && syncLabels[state.driveStatus] ? state.driveStatus : undefined;
  const showReducedMemory = reducedMemory && (!driveNotice || driveNotice === 'Synced');
  const notice = localNotice ?? (showReducedMemory ? 'Saved on this device · reduced memory' : driveNotice ?? 'Saved on this device');
  const mobileNotice = downloadNotice ?? (state.optimize ? 'Optimizing' : session.readOnly ? 'Read-only' : state.saving ? 'Saving…' :
    state.stream ? 'Writing…' : state.error ? 'Attention' : showReducedMemory ? 'Limited memory' : driveNotice ? syncLabels[driveNotice] : 'Saved');
  const panes = work === 'writing' ? ['story', 'coauthor'] : ['coauthor', 'ideas', 'memory'];
  const driveAttention = ['Drive sync needs attention', 'Uncertain publication', 'Review saved versions'].includes(state.driveStatus ?? '') && !localNotice;
  const driveReconnect = state.driveStatus === 'Drive connection needs attention' && !localNotice;
  const showSyncAttention = () => openPanel({ kind: 'sync-diagnostics', ...session.syncDiagnostics.latestAttention() });
  const menuItem = (icon: IconName, label: string, action: () => unknown, disabled = false) =>
    <button type="button" onClick={action} disabled={disabled}><Icon name={icon} /><span>{label}</span></button>;

  return <main className="app" onFocusCapture={event => {
    if (!source || !(event.target instanceof HTMLTextAreaElement)) return;
    const name = event.target.name;
    if (name === 'story-draft' || name === 'revision-draft' || name === 'writing-coauthor-draft' || name === 'brainstorm-draft') {
      lastComposer.current = { scope: source.id, workspace: name === 'writing-coauthor-draft' ? 'writing' : name === 'brainstorm-draft' ? 'brainstorm' : undefined };
    }
  }}>
    <header className="app-header" data-generator={source?.kind === 'project' || undefined}>
      <button type="button" className="wordmark" aria-label="Open library" onClick={() => void openSource()}>{environment.beta ? 'Beta' : 'pf.'}</button>
      {title && <span className="app-title truncate">{title}</span>}
      {source?.kind === 'story' && <nav className="segmented workspace-tabs" aria-label="Workspaces">
        <button type="button" aria-pressed={work === 'writing'} onClick={() => switchWorkspace('writing')}>Writing</button>
        <button type="button" aria-pressed={work === 'brainstorm'} onClick={() => switchWorkspace('brainstorm')}>Brainstorm</button>
      </nav>}
      <div className="header-end">
        {driveReconnect ? <span className="save-status drive-reconnect" title={state.driveError}>
          <span role="status" aria-label="Drive connection needs attention">
            <span className="desktop-status" aria-hidden="true">Drive needs attention</span>
            <span className="mobile-status" aria-hidden="true">Drive</span>
          </span>
          <button type="button" aria-label="Connect Google Drive" disabled={session.driveConnecting} onClick={() => void session.connectDrive()}>Connect</button>
        </span> : driveAttention ? <button type="button" className="save-status sync-attention" title={driveNotice}
          aria-label={driveNotice ?? 'Sync needs attention'} onClick={showSyncAttention}>{driveNotice ? syncLabels[driveNotice] : 'Sync needs attention'}</button> :
        <span className="save-status" role="status" title={notice} aria-label={notice} data-downloading={downloadNotice ? true : undefined}>
          <span className="desktop-status">{notice}</span>
          <span className="mobile-status" aria-hidden="true">{mobileNotice}</span>
        </span>}
        {source?.kind === 'project' && <button className="primary project-create" type="button" disabled={session.readOnly} aria-label="Review & create story"
          onClick={() => reviewStory()}><span className="project-create-full">Review &amp; create story</span><span className="project-create-short">Create story</span></button>}
        {source && <button type="button" className="library-button" onClick={() => void openSource()}>Library</button>}
        <details className="app-menu" ref={menus} onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }}>
          <summary aria-label="App menu">···</summary>
          <div className="popover menu-items">
            <div className="menu-group">
              {menuItem('settings', 'Settings', () => openPanel({ kind: 'settings' }))}
              {menuItem('book', 'Guide', () => openPanel({ kind: 'guide', entry: 'contents' }))}
              {menuItem('book', 'Discover Private Fiction', () => openPanel({ kind: 'showcase' }))}
            </div>
            {source && <div className="menu-group">
              {menuItem('pencil', 'Rename', () => openPanel({ kind: 'rename' }))}
              {source.kind === 'project'
                ? <>{menuItem('settings', 'Story settings…', () => openPanel({ kind: 'story-settings' }))}
                  {menuItem('copy', 'Save as / Duplicate…', () => openPanel({ kind: 'copy', target: 'project' }), session.readOnly)}</>
                : <>
                  {menuItem('book', 'Story setup…', () => openPanel({ kind: 'quick-setup' }))}
                  {menuItem('users', 'POV & agency', () => openPanel({ kind: 'partnership' }))}
                  {menuItem('fork', 'Fork / Save as…', () => openPanel({ kind: 'copy', target: 'story' }))}
                  {menuItem('copy', 'Create story generator', () => openPanel({ kind: 'copy', target: 'project' }))}
                </>}
            </div>}
            <div className="menu-group">
              {(state.driveConflicts['1'] || (source && state.driveConflicts[`2.1/${source.id}`])) &&
                menuItem('cloudAlert', 'Review Drive versions', () => openPanel({ kind: 'settings', driveData: true }))}
              {source?.kind === 'story' && menuItem('database', 'Optimize story storage', () => {
                menus.current!.open = false; void session.optimize();
              })}
              {menuItem('activity', 'Diagnostics', () => openPanel({ kind: 'diagnostics' }))}
              {menuItem('cloud', 'Sync diagnostics', () => openPanel({ kind: 'sync-diagnostics' }))}
            </div>
            {lastEntry && !lastEntry.deleted && <div className="menu-group">{menuItem('folderMinus', 'Remove from library',
              () => openPanel({ kind: 'remove-source', entry: lastEntry }), session.readOnly)}</div>}
            <div className="menu-group">{menuItem('lock', 'Lock vault', lock)}</div>
          </div>
        </details>
      </div>
    </header>
    {!source ? <section className="library">
      <div className="library-heading">
        <div><span className="eyebrow">Private Fiction</span><h1>Library</h1></div>
        <button type="button" className="outline" disabled={session.readOnly} onClick={() => openPanel({ kind: 'import', archive: true })}>Import PF archive</button>
        <div className="library-create">
          <button type="button" className="primary" ref={newStory} disabled={session.readOnly} onClick={() => openPanel({ kind: 'new', target: 'story' })}>
            <span aria-hidden="true">+</span> New story
          </button>
          <button type="button" className="outline accent" aria-label="New story generator" ref={newGenerator} disabled={session.readOnly}
            onClick={() => openPanel({ kind: 'new', target: 'project' })}>
            <span aria-hidden="true">+</span> <span className="generator-label-full">New story generator</span><span className="generator-label-short">New generator</span>
          </button>
        </div>
      </div>
      {emptyLibrary && <LibraryStart disabled={session.readOnly} start={intent =>
        openPanel({ kind: 'new', target: intent === 'idea' ? 'project' : 'story', intent })} />}
      <LibraryShelf session={session} globals={globals} showEmptyMessages={!emptyLibrary}
        open={entry => void openSource(entry)} remove={entry => openPanel({ kind: 'remove-source', entry })} />
    </section> : <>
      {state.staleForwardDraft && <div className="error-toast recovery-toast" role="status">
        <span>The story changed since these drafts were saved.</span>
        <details><summary>Review recovered text</summary>{Object.entries(state.staleForwardDraft).map(([name, text]) =>
          text && <p key={name}><strong>{name === 'write' ? 'Write' : 'Instruction'}</strong> {text}</p>)}</details>
        <button type="button" onClick={() => session.reviewForwardDraft(true)}>Use drafts</button>
        <button type="button" onClick={() => session.reviewForwardDraft(false)}>Discard recovered drafts</button>
      </div>}
      <nav className="mobile-panes" aria-label="Panes">
        {panes.map(name => <button key={name} type="button" aria-pressed={name === pane} onClick={() => name === 'ideas' || name === 'memory' ? choose(name) : setMobile(name)}>
          {name === 'coauthor' ? 'Coauthor' : name[0].toUpperCase() + name.slice(1)}{name === 'coauthor' && work === 'writing' && unread && <span className="unread" aria-label="Unread reply" />}
        </button>)}
      </nav>
      <div className={`workspace ${work}${source.kind === 'project' ? dockTools ? ' project-docked' : ' project-narrow' : ''}`} ref={shell} key={source.id} style={{ '--left': `${width}%` } as CSSProperties}>
        {work === 'writing' ? <StoryPane session={session} source={source} active={pane === 'story'} open={openPanel} connectionNotice={compactConnection && recoveryNotice} sceneBack={sceneReturn?.scope === source.id ? returnToScenes : undefined}
          sceneBackLabel={sceneReturn?.pane === 'writing' ? 'Back to Coauthor' : sceneReturn?.pane === 'ideas' ? 'Back to Ideas' : undefined} /> :
          <ConversationPane key="brainstorm" session={session} source={source} active={pane === 'coauthor'} open={openPanel} connectionNotice={compactConnection && recoveryNotice} workspace="brainstorm" jump={jump}
            discuss={goToDiscussion} navigation={documentFocus?.scope === source.id ? documentFocus.navigation : undefined} closeDocument={closeDocument} />}
        <div role="separator" aria-label="Resize panes" aria-orientation="vertical" aria-valuemin={35} aria-valuemax={66} aria-valuenow={Math.round(width)} tabIndex={0}
          className="divider" onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)} onPointerMove={event => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId) || !shell.current) return;
            const box = shell.current.getBoundingClientRect();
            setSplit(value => ({ ...value, [work]: Math.max(35, Math.min(66, (event.clientX - box.left) / box.width * 100)) }));
          }} onKeyDown={event => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              setSplit(value => ({ ...value, [work]: Math.max(35, Math.min(66, width + (event.key === 'ArrowLeft' ? -2 : 2))) }));
            }
          }} />
        {work === 'writing' ? <ConversationPane key="writing" session={session} source={source} active={pane === 'coauthor'} open={openPanel} connectionNotice={compactConnection && recoveryNotice} workspace="writing" jump={jump} sceneJump={jumpScene} reviewTiming={reviewSceneTiming} /> :
          <DevelopmentPane key={currentView} session={session} source={source} active={pane === 'ideas' || pane === 'memory'} open={openPanel} view={currentView} choose={choose}
            connectionNotice={compactConnection && recoveryNotice} storyTools={{ source, session, open: openPanel, discuss: goToDiscussion, review: () => reviewStory(),
              notes: tools?.scope === source.id && !!tools.notes, filter: tools?.scope === source.id ? tools.filter : undefined,
              compact: dockTools && !(tools?.scope === source.id && tools.expanded),
              expand: () => setTools({ scope: source.id, notes: false, expanded: true }),
              back: () => setTools({ scope: source.id, notes: false, expanded: true }) }}
            foundationView={foundationView} selectFoundation={selectFoundation} sceneJump={jumpScene} openSituationReview={openSituationReview} />}
      </div>
    </>}
    {source && state.driveConflicts[`2.1/${source.id}`] && !state.error && !state.syncNotice && !session.draftSaveFailed && !session.editSaveFailed && <div className="error-toast" role="status">
      <span>Two versions were saved.</span><button type="button" onClick={() => {
        const stream = session.syncDiagnostics.streamAlias(`2.1/${source.id}`);
        const event = session.syncDiagnostics.events().findLast(item => item.stream === stream && item.outcome === 'preserved');
        openPanel({ kind: 'sync-diagnostics', stream, sequence: event?.sequence });
      }}>View sync diagnostics</button>
    </div>}
    {state.syncNotice && !state.error && !session.draftSaveFailed && !session.editSaveFailed && <div className="error-toast" role="status">
      <span>{state.syncNotice.text}</span><button type="button" onClick={() => openPanel({ kind: 'sync-diagnostics', ...state.syncNotice })}>View sync diagnostics</button>
      <button type="button" aria-label="Dismiss sync notice" onClick={session.dismissSyncNotice}>×</button>
    </div>}
    {storagePressure && storagePressure !== dismissedPressure && !state.error && !state.syncNotice &&
      !session.draftSaveFailed && !session.editSaveFailed && !(source && state.driveConflicts[`2.1/${source.id}`]) &&
      <div className="error-toast storage-warning" role="status">
        <span>{storagePressure === 'full' ?
          'Local storage is nearly full according to the browser’s estimate. Back up your writing.' :
          'The sync queue is growing. Your pending changes are retained on this device.'}</span>
        <button type="button" onClick={() => openPanel({ kind: 'settings', driveData: true })}>Drive &amp; data</button>
        <button type="button" aria-label="Dismiss storage warning" onClick={() => setDismissedPressure(storagePressure)}>×</button>
      </div>}
    {state.continuityWarning && <div className="error-toast" role="status"><span>{state.continuityWarning}</span></div>}
    {!compactConnection && recoveryNotice}
    {source && state.backgroundNotice && !state.error && !state.syncNotice && !storagePressure &&
      !state.driveConflicts[`2.1/${source.id}`] && <div className="error-toast" role="status">
      <span>Reduced background coverage in a recent request.</span>
      <button type="button" onClick={() => openPanel({ kind: 'diagnostics', chain: state.backgroundNotice!.chain })}>View diagnostics</button>
      <button type="button" aria-label="Dismiss background coverage notice" onClick={session.dismissBackgroundNotice}>×</button>
    </div>}
    {panel?.kind === 'story-tools' && source?.kind === 'project' && <Dialog title="Story tools" className="preparation-sheet story-tools-sheet" close={closePanel}
      headerAction={<button type="button" onClick={() => drillPanel({ kind: 'story-settings' })}>Story settings</button>}>
      <StoryTools source={source} session={session} open={next => next.kind === 'organize-notes' ? openPanel(next) : drillPanel(next)}
        discuss={goToDiscussion} review={() => reviewStory(true)} notes={tools?.scope === source.id && !!tools.notes}
        filter={tools?.scope === source.id ? tools.filter : undefined} back={() => setTools({ scope: source.id, notes: false })} />
    </Dialog>}
    {panel?.kind === 'story-settings' && source?.kind === 'project' && <Dialog title="Story settings" className="preparation-sheet" close={closePanel}>
      <div className="preparation-body story-settings">
        <button type="button" onClick={() => drillPanel({ kind: 'rename' })}>Title</button>
        <button type="button" onClick={() => drillPanel({ kind: 'partnership' })}>POV &amp; agency</button>
        <button type="button" onClick={() => drillPanel({ kind: 'personality' })}>Coauthor personality</button>
        <button type="button" onClick={() => drillPanel({ kind: 'story-narrative-style' })}>Narrative style</button>
        <button type="button" onClick={() => drillPanel({ kind: 'story-writing-instructions' })}>Custom writing instructions</button>
        <button type="button" onClick={() => drillPanel({ kind: 'references' })}>Background &amp; reference</button>
      </div>
    </Dialog>}
    {panel?.kind === 'story-narrative-style' && source && <NarrativeStyleDialog source={source} session={session} close={closePanel}
      settings={() => drillPanel({ kind: 'settings' })} />}
    {panel?.kind === 'story-writing-instructions' && source && <WritingInstructionsDialog source={source} session={session} close={closePanel} />}
    {panel?.kind === 'story-sketch-menu' && source?.kind === 'story' && work === 'brainstorm' &&
      <StorySketchMenu source={source} session={session} close={closePanel} discuss={goToDiscussion} open={drillPanel} />}
    {panel?.kind === 'sketch-options' && source && work === 'brainstorm' && <SketchOptions source={source} session={session} close={closePanel} discuss={goToDiscussion} open={drillPanel} />}
    {source && <SensoryBatchDialog key={`sensory-batch:${source.id}`} source={source} session={session} open={panel?.kind === 'sensory-batch'} close={closeSensoryBatch} done={goToDiscussion} />}
    {panel?.kind === 'save-sketch' && source && work === 'brainstorm' &&
      <SketchSupplement source={source} session={session} message={panel.message} seed={panel.seed} close={closePanel} />}
    {panel?.kind === 'review-story' && source?.kind === 'project' && reviewDraft?.source.id === source.id &&
      <ReviewStory source={source} session={session} close={closePanel} edit={drillPanel} draft={reviewDraft} change={setReviewDraft}
        created={() => { setReviewDraft(undefined); setOverlay({ parents: [] }); switchWorkspace('writing'); }} />}
    {panel?.kind === 'quick-setup' && source?.kind === 'story' && <QuickStorySetup source={source} session={session} close={closePanel} edit={drillPanel} />}
    {panel?.kind === 'references' && source && <BackgroundSheet title="Background & reference" topic={0} close={closePanel}
      actions={<button type="button" onClick={() => closePanel()}>Back</button>}>
      <BackgroundReference source={source} session={session} open={panel => drillPanel({ kind: 'background', panel })}
        diagnostics={chain => drillPanel({ kind: 'diagnostics', chain })} />
    </BackgroundSheet>}
    {panel?.kind === 'discussion-summary' && source && <DiscussionSummaryReview source={source} session={session} close={closePanel} />}
    {panel?.kind === 'starting-ideas' && source && <PreparationDetail title="Starting ideas" close={closePanel}>
      {source.ideas.length ? <ul>{source.ideas.map(idea => <li key={idea.id}><small>{idea.state}</small><p>{idea.text}</p></li>)}</ul> : <p>No saved ideas yet.</p>}
    </PreparationDetail>}
    {panel?.kind === 'background' && source && <BackgroundDialog key={source.id} panel={panel.panel} session={session} source={source}
      close={closePanel} change={panel => replacePanel({ kind: 'background', panel })} discuss={discussBackground} discussAdaptation={goToDiscussion}
      saved={finishBackground} reviewDraft={sourceReviewDraft}
      cards={returning => setOverlay(value => ({ ...value, panel: { kind: 'character-cards', from: 'background' },
        parents: returning ? [...value.parents, { kind: 'background', panel: { view: 'add', returning, scope: source.id } }] : value.parents }))}
      createGenerator={(scope, seed) => onCreated(scope, { kind: 'background', panel: { view: 'add', seed, scope } })}
      diagnostics={chain => drillPanel({ kind: 'diagnostics', chain })} />}
    {panel && <Panels key={panel.kind === 'new' ? panel.intent ?? panel.kind : panel.kind} panel={panel} open={overlay.parents.length ? replacePanel : openPanel} drill={drillPanel} close={() => closePanel()} backToOpening={() => closePanel(undefined, true)} materialSaved={closePanel}
      session={session} title={title} lock={lock} switchWorkspace={switchWorkspace} onCreated={onCreated}
      currentWorkspace={work} previewWorkspace={work === 'brainstorm' ? 'brainstorm' : lastComposer.current?.scope === source?.id ? lastComposer.current?.workspace : undefined} />}
  </main>;
}

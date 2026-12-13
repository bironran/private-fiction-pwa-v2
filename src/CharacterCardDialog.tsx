import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { estimatedTokens, sourceTokens } from './background';
import { cardFields, cardImportBytes, mapCardText, readCharacterCards, type CardField } from './characterCardImport';
import {
  appendFoundation, applyCharacterImport, cardAgreementProblem, cardDestinations, cardFoundationPromptLimit, cardMaterial, characterAgreement,
  characterImportMacros, characterImportParts, characterRoster, importPlanProblem, initialCardSelection, nameKey,
  type CardSelection, type CardUse, type CharacterImportPlan,
} from './characterCardPlan';
import { clearCardOpening, openingEvidence, suggestCardAgreement } from './characterCardPrescan';
import { foundationFields, newSource, same, storyVoices, type Entry, type Partnership, type Source, type Workspace } from './domain';
import { FocalCharacterFields, NarrationFields } from './PartnershipFields';
import { providers } from './providerConfig';
import type { Session } from './session';
import { Dialog } from './ui';

const voiceNames: Record<Partnership['voice'], string> = {
  ...storyVoices, first: 'Selected first person', second: 'Second person', 'partner-first': 'Coauthor first person',
};
type NarrationEdit = Partial<Pick<Partnership, 'voice' | 'agency' | 'limited' | 'tense' | 'authorViewpoint' | 'fixedViewpoint' | 'selectedViewpoint'>>;
type Mapping = {
  name: string; user: string; usesPlayer: boolean; destination: Exclude<CardSelection['destination'], 'automatic'>;
  detail: string; tokens: number; scenarioOmitted: boolean;
};
type Review = {
  hasFoundation: boolean; plan: CharacterImportPlan; mappings: Mapping[]; agreement: Partnership;
  reasons: string[]; suggestion?: string; openingIdentity?: { name: string; user: string };
};
const fields = Object.keys(cardFields) as CardField[];

function CardIdentity({ selection, match, update, names }: {
  selection: CardSelection; match?: string; update: (delta: Partial<CardSelection>) => void; names: string[];
}) {
  const fieldNames = useId();
  const { card } = selection;
  return <section className="card card-import-item">
    <h4>{card.name.slice(0, 180)}{selection.use === 'skip' && ' · Skipped'}</h4>
    {card.warnings.map(warning => <small className="warning" key={warning}>{warning}</small>)}
    {selection.use !== 'skip' && <>
      <label>Character name in story<input value={selection.name} maxLength={120} onChange={event => update({ name: event.target.value, useExisting: false })} /></label>
      {match && <label className="check"><input type="checkbox" checked={Boolean(selection.useExisting)} onChange={event => update({ useExisting: event.target.checked })} /> Use existing name “{match}”</label>}
      {match && !selection.useExisting && <small>Choose the existing character, enter another name, or <button type="button" onClick={() => update({ use: 'skip' })}>Skip card</button></small>}
      {selection.usesPlayer && <>
        <label>Who does the card's player character ({'{{user}}'}) refer to?<input list={fieldNames} value={selection.user} maxLength={120}
          onChange={event => update({ user: event.target.value, userOwner: undefined })} placeholder="Fictional name" /></label>
        <datalist id={fieldNames}>{[...new Set(names)].map(name => <option key={name} value={name} />)}</datalist>
      </>}
    </>}
  </section>;
}

function CardOptions({ selection, existingOwner, playerOwner, existingStory, update }: {
  selection: CardSelection; existingOwner?: Partnership['characters'][number]['owner'];
  playerOwner?: Partnership['characters'][number]['owner']; existingStory: boolean; update: (delta: Partial<CardSelection>) => void;
}) {
  const [showLore, setShowLore] = useState(false);
  const { card } = selection;
  return <details className="card">
    <summary>{selection.name || card.name} · Card settings</summary>
    <p className="muted">{selection.filename} · V{card.version}{card.nickname && ` · Card nickname ${card.nickname}`}</p>
    <label>Use as<select value={selection.use} onChange={event => update({ use: event.target.value as CardUse })}>
      <option value="adopt">Character in this story</option><option value="reference">Background reference</option><option value="skip">Skip card</option>
    </select></label>
    {selection.use !== 'skip' && <>
      <label>Destination and processing<select value={selection.use === 'reference' && selection.destination === 'foundation' ? 'background' : selection.destination}
        onChange={event => update({ destination: event.target.value as CardSelection['destination'] })}>
        {Object.entries(cardDestinations).filter(([key]) => key !== 'foundation' || selection.use === 'adopt')
          .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      {selection.use === 'adopt' && <>
        <label>Ownership<select value={selection.owner ?? ''} onChange={event => update({ owner: event.target.value as CardSelection['owner'] || undefined })}>
          <option value="">{existingOwner ? 'Keep existing ownership' : 'Automatic · Coauthor'}</option>
          <option value="author">You</option><option value="coauthor">Coauthor</option>
        </select></label>
        {selection.user.trim() && playerOwner !== 'author' && <label className="check"><input type="checkbox" checked={selection.userOwner ?? !playerOwner}
          onChange={event => update({ userOwner: event.target.checked })} /> {playerOwner === 'coauthor' ? 'Reassign this player character to you' : 'Assign this player character to you'}</label>}
      </>}
      {fields.filter(key => card.fields[key].trim() && key !== 'scenario').map(key => <label className="check" key={key}>
        <input type="checkbox" checked={Boolean(selection.fields[key])} onChange={event => update({ fields: { ...selection.fields, [key]: event.target.checked } })} /> {cardFields[key]}
      </label>)}
      {card.fields.scenario.trim() && <label>Starting situation<select
        value={selection.fields.scenario === undefined ? '' : String(selection.fields.scenario)} onChange={event => update({
          fields: { ...selection.fields, scenario: event.target.value ? event.target.value === 'true' : undefined },
        })}>
        <option value="">{existingStory ? 'Automatic · include in Background' : 'Automatic · include'}</option>
        <option value="true">Include as a possible situation</option><option value="false">Omit</option>
      </select></label>}
      {card.lore.length > 0 && <details onToggle={event => setShowLore(event.currentTarget.open)}>
        <summary>Lore · {selection.lore.length} of {card.lore.length} selected</summary>
        {showLore && <>
          <p className="muted">Lore is Background reference. Characters do not automatically know it. Original triggers and reveal rules do not carry over.</p>
          {card.lore.map((item, index) => <details className="card" key={index}>
            <summary>{item.label.slice(0, 150)} · {item.enabled ? 'Enabled' : 'Disabled in card'} · ~{estimatedTokens(item.text).toLocaleString()} tokens</summary>
            <label className="check"><input type="checkbox" checked={selection.lore.includes(index)} onChange={event => update({ lore: event.target.checked
              ? [...selection.lore, index] : selection.lore.filter(selected => selected !== index) })} /> Include as Background</label>
            <p className="card-import-text">{item.text}</p>
          </details>)}
        </>}
      </details>}
      {card.metadata.length > 0 && <details><summary>Creator information</summary>
        {card.metadata.map(item => <section key={item.label}><strong>{item.label}</strong><p className="card-import-text">{item.text}</p></section>)}
      </details>}
    </>}
  </details>;
}

function AgreementReview({ value, changes, previous }: { value: Partnership; changes: boolean; previous?: Partnership }) {
  if (!changes) return <p className="muted">Uses your saved POV and ownership agreement.</p>;
  const previousOwners = new Map(previous?.characters.map(person => [person.name, person.owner]));
  const changedOwners = value.characters.filter(character => previousOwners.get(character.name) !== character.owner);
  const transition = (after: string, before?: string) => before && before !== after ? `${before} → ${after}` : after;
  const knowledge = (limited: boolean) => limited ? 'Limited to viewpoint knowledge' : 'Viewpoint knowledge unrestricted';
  const tense = (choice: Partnership['tense']) => choice === 'past' ? 'Past tense' : choice === 'present' ? 'Present tense' : 'Tense follows the text';
  return <section>
    <h3>POV &amp; agency</h3>
    <p>{transition(voiceNames[value.voice], previous && voiceNames[previous.voice])}
      {value.voice === 'alternating-fixed' && value.fixedViewpoint && ` · AI viewpoint ${transition(value.fixedViewpoint, previous?.fixedViewpoint)}`}
      {(value.voice === 'shared-first' || value.voice === 'alternating-first-second') && value.authorViewpoint &&
        ` · Focal character ${transition(value.authorViewpoint, previous?.authorViewpoint)}`}</p>
    <p>Agency {transition(value.agency, previous?.agency)} · {transition(knowledge(value.limited), previous && knowledge(previous.limited))}
      {' '}· {transition(tense(value.tense), previous && tense(previous.tense))}</p>
    {(!previous || (previous.selectedViewpoint ?? '') !== (value.selectedViewpoint ?? '')) &&
      <p>Your POV {transition(value.selectedViewpoint || 'Narrator / No POV', previous && (previous.selectedViewpoint || 'Narrator / No POV'))}</p>}
    {changedOwners.length > 0 && <ul>{changedOwners.map(character => <li key={character.name}>
      {character.name} · {previousOwners.has(character.name) && `${previousOwners.get(character.name) === 'author' ? 'You' : 'Coauthor'} → `}
      {character.owner === 'author' ? 'You' : 'Coauthor'}</li>)}</ul>}
  </section>;
}

export function CharacterCardDialog({ session, source, close, switchWorkspace, analyze }: {
  session: Session; source?: Source; close: () => void; switchWorkspace: (workspace: Workspace) => void;
  analyze: (scope: string, providerUnchanged: boolean) => void;
}) {
  const [original, setOriginal] = useState(source);
  const [initial] = useState(() => newSource('', 'story', session.snapshot.globals.settings).partnership);
  const [cards, setCards] = useState<CardSelection[]>([]);
  const [failures, setFailures] = useState<{ filename: string; error: string }[]>([]);
  const [title, setTitle] = useState('');
  const [edit, setEdit] = useState<NarrationEdit>({});
  const [advanced, setAdvanced] = useState(false);
  const [applySuggestion, setApplySuggestion] = useState(false);
  const [opening, setOpening] = useState<string>();
  const [review, setReview] = useState<Review>();
  const [edited, setEdited] = useState(false);
  const [allowLiteral, setAllowLiteral] = useState(false);
  const [replaceOpening, setReplaceOpening] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const readRun = useRef<AbortController | undefined>(undefined);
  const saveInProgress = useRef(false);
  const mounted = useRef(false);
  const step = useRef<HTMLHeadingElement>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const inReview = Boolean(review);
  const hasCards = cards.length > 0;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; readRun.current?.abort(); };
  }, []);
  useLayoutEffect(() => { step.current?.focus(); }, [inReview, hasCards]);

  const base = original?.partnership ?? initial;
  const roster = useMemo(() => characterRoster(cards, base.characters), [cards, base.characters]);
  const { characters, resolved } = roster;
  const named = original && foundationFields(original, session.snapshot.derived)?.characters;
  const names = [...characters.map(person => person.name), ...(named ?? []), ...resolved.flatMap(person => person?.name ? [person.name] : [])];
  const includesCharacter = cards.some(card => card.use === 'adopt');
  const authors = characters.filter(person => person.owner === 'author');
  const existingStory = original?.kind === 'story';
  const openings = existingStory ? [] : cards.flatMap((card, i) => {
    if (card.use !== 'adopt') return [];
    return card.card.greetings.flatMap((text, index) => text.trim() ? [{
      id: `${i}/${index}`, i, text,
      label: `${resolved[i]?.name || card.card.name} · ${index ? 'Alternate ' + index : 'First greeting'}`,
    }] : []);
  });

  function setup() {
    const automaticOpening = opening !== undefined || existingStory ? undefined : clearCardOpening(cards, resolved, original?.opening);
    const chosen = openings.find(option => option.id === (opening ?? automaticOpening));
    const provisional = { ...base, characters };
    const suggested = suggestCardAgreement(provisional, cards, resolved, opening === undefined ? undefined : chosen);
    const suggestedDelta = Object.entries(suggested.changes).some(([key, value]) => base[key as keyof Partnership] !== value);
    const apply = !original || applySuggestion;
    const agreement: Partnership = { ...provisional, ...(apply && suggested.changes), ...edit };
    if (agreement.voice !== 'alternating-fixed' && edit.voice !== undefined) agreement.fixedViewpoint = undefined;
    if ((agreement.voice === 'shared-first' || agreement.voice === 'alternating-first-second') &&
      !authors.some(person => person.name === agreement.authorViewpoint) && authors.length === 1) agreement.authorViewpoint = authors[0].name;
    if (original && agreement.selectedViewpoint && !authors.some(person => person.name === agreement.selectedViewpoint)) agreement.selectedViewpoint = '';
    if (!original) {
      agreement.selectedViewpoint = edit.selectedViewpoint ?? (authors.length === 1 ? authors[0].name : undefined);
      if (agreement.selectedViewpoint && !authors.some(person => person.name === agreement.selectedViewpoint)) agreement.selectedViewpoint = '';
    }
    const suggestion = original && !apply && suggestedDelta ? [
      suggested.changes.voice && voiceNames[suggested.changes.voice], suggested.changes.tense && `${suggested.changes.tense} tense`,
      suggested.changes.agency && `${suggested.changes.agency} agency`, suggested.changes.limited && 'limited viewpoint knowledge',
    ].filter(Boolean).join(' · ') : undefined;
    return { chosen, agreement, suggestion, suggestedDelta, reasons: suggested.reasons };
  }

  // Mapping and prescan are bounded by the file limit. Only calculate settings
  // while their controls are visible, or when building the frozen review.
  function trySetup() {
    try { return setup(); }
    catch (failure) { return failure instanceof Error ? failure.message : 'The preview could not be prepared.'; }
  }
  const settings = !review && advanced && !roster.error ? trySetup() : undefined;
  const controls = typeof settings === 'object' ? settings : undefined;
  const setupError = typeof settings === 'string' ? settings : '';
  const agreement = controls?.agreement ?? { ...base, ...edit, characters };

  async function read(files: File[]) {
    readRun.current?.abort();
    const run = new AbortController();
    readRun.current = run;
    const signal = AbortSignal.any([run.signal, session.lockSignal]);
    const establishedAuthors = base.characters.filter(person => person.owner === 'author');
    const player = establishedAuthors.find(person => person.name === session.currentViewpoint)?.name ??
      (establishedAuthors.length === 1 ? establishedAuthors[0].name : '');
    setError('');
    setLoading(true);
    setCards([]);
    setFailures([]);
    setOpening(undefined);
    setEdit({});
    setAdvanced(false);
    setApplySuggestion(false);
    try {
      const results = await readCharacterCards(files, signal, navigator.language);
      const usable = results.flatMap(result => 'card' in result
        ? [initialCardSelection(result.card, result.filename, player)] : []);
      setFailures(results.filter(result => 'error' in result));
      setCards(usable);
      if (!original && usable.length) setTitle((usable[0].name + (usable.length > 1 ? ' and company' : '')).slice(0, 180));
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : 'The files could not be read.');
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }

  function reviewImport() {
    if (roster.error) { setError(roster.error); return; }
    if (!original && !title.trim()) { setError('Enter a title for the story or project.'); return; }
    const prepared = trySetup();
    if (typeof prepared === 'string') { setError(prepared); return; }
    const { chosen, agreement, suggestion, reasons } = prepared;
    const changed = includesCharacter && !same(characterAgreement(agreement), characterAgreement(base));
    if (changed) {
      const problem = cardAgreementProblem(agreement);
      if (problem) { setError(`${problem} Review ownership or POV & agency in Advanced options.`); return; }
    }
    const plan: CharacterImportPlan = { foundation: '', background: [], ...(changed && { agreement: characterAgreement(agreement) }) };
    const mappings: Mapping[] = [];
    let openingIdentity: Review['openingIdentity'];
    try {
      let charactersInPreview = 0;
      for (const [i, card] of cards.entries()) {
        const selection = resolved[i];
        if (!selection) continue;
        const { name, user } = selection;
        const { foundation, background, ...scan } = cardMaterial(card, name, user,
          appendFoundation(original?.foundation ?? '', plan.foundation), existingStory);
        plan.foundation = appendFoundation(plan.foundation, foundation);
        plan.background.push(...background);
        if (chosen?.i === i) {
          openingIdentity = { name, user };
          plan.opening = mapCardText(chosen.text, name, user);
        }
        charactersInPreview += foundation.length + background.reduce((sum, part) => sum + part.text.length, 0)
          + (chosen?.i === i ? plan.opening?.length ?? 0 : 0);
        if (charactersInPreview > cardImportBytes) throw new Error('The review is too large. Select fewer fields or shorter placeholder mappings.');
        mappings.push({ name, user, usesPlayer: card.usesPlayer, ...scan });
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The preview could not be prepared.');
      return;
    }
    setError('');
    setEdited(false);
    setAllowLiteral(false);
    setReplaceOpening(false);
    setReview({ hasFoundation: Boolean(plan.foundation), plan, mappings, agreement, reasons, suggestion, openingIdentity });
  }

  const problem = review && importPlanProblem(original, review.plan);
  const macros = useMemo(() => review && characterImportMacros(review.plan), [review]);
  const settingsSnapshot = session.snapshot.globals.settings;
  const wantsAnalysis = !!review?.plan.background.length && review.mappings.some(mapping => mapping.destination === 'analyze');
  const canAnalyze = wantsAnalysis && session.hasProvider() && navigator.onLine;
  const unconfirmed = Boolean((macros?.supported.length && !allowLiteral) || (original?.opening && review?.plan.opening !== undefined && !replaceOpening));

  async function save(kind?: Entry['kind'], withAnalysis = false) {
    if (!review || problem || unconfirmed || (withAnalysis && !canAnalyze) || saveInProgress.current ||
      session.characterImportBusy || session.readOnly || session.lockSignal.aborted) return;
    saveInProgress.current = true;
    setSaving(true);
    setError('');
    try {
      let target = original?.id;
      if (original) {
        const issue = await session.saveCharacterImport(original, review.plan);
        if (issue) { setError(issue); return; }
      } else if (kind) {
        const plan = review.plan;
        const parts = characterImportParts(plan);
        const saved = await session.create(title, kind, fresh => {
          target = fresh.id;
          return applyCharacterImport(fresh, plan, parts);
        });
        if (!saved) { setError(session.snapshot.error || 'The new story or project could not be saved. Try again.'); return; }
        if (session.snapshot.source?.id === target) switchWorkspace(kind === 'story' ? 'writing' : 'brainstorm');
      }
      if (!mounted.current || session.lockSignal.aborted) return;
      if (withAnalysis && target && session.snapshot.source?.id === target) {
        const current = session.snapshot.globals.settings;
        analyze(target, navigator.onLine && same(current.model, settingsSnapshot.model) && same(current.custom, settingsSnapshot.custom));
      } else close();
    } catch {
      if (!session.lockSignal.aborted) setError('The import could not be saved. Try again.');
    } finally {
      saveInProgress.current = false;
      if (mounted.current && !session.lockSignal.aborted) setSaving(false);
    }
  }

  function changeText(plan: CharacterImportPlan) {
    if (review) setReview({ ...review, plan });
    setEdited(true);
    setAllowLiteral(false);
    setError('');
  }

  function updateCard(index: number, delta: Partial<CardSelection>) {
    setError('');
    setCards(previous => previous.map((card, i) => i === index ? { ...card, ...delta } : card));
  }

  const foundation = review && appendFoundation(original?.foundation ?? '', review.plan.foundation);
  const backgroundTokens = review ? sourceTokens(original?.background ?? []) +
    review.plan.background.reduce((sum, part) => sum + estimatedTokens(part.text), 0) : 0;
  const openingScan = review?.plan.opening && review.openingIdentity ? openingEvidence(review.plan.opening, review.openingIdentity) : undefined;
  const openingMismatch = review && openingScan && ((openingScan.person && (openingScan.person === 'third') !== (review.agreement.voice === 'third')) ||
    (openingScan.tense && review.agreement.tense && review.agreement.tense !== 'text' && openingScan.tense !== review.agreement.tense));
  const disabled = saving || session.readOnly || session.characterImportBusy || Boolean(problem) || unconfirmed;
  const staleScope = original && source?.id !== original.id;
  return <Dialog title="Import character cards" className="background-dialog card-import-dialog" close={() => { if (!saveInProgress.current) close(); }}>
    <div className="card-import-content">{staleScope ? <p role="alert">This story changed. Close the preview and reopen the import in the intended story.</p> : review ? <>
      <h3 ref={step} tabIndex={-1}>Review import{!original && ` · ${title}`}</h3>
      {failures.length > 0 && <p className="warning">{failures.length} unreadable {failures.length === 1 ? 'file will' : 'files will'} be left out.</p>}
      <ul className="card-import-summary">{review.mappings.map(({ name, user, usesPlayer, destination, detail, tokens, scenarioOmitted }, index) =>
        <li key={index}><strong>{name}</strong> · {cardDestinations[destination]} · ~{tokens.toLocaleString()} tokens
          <small>{detail}{scenarioOmitted && ' Starting situation left out of Foundation.'}</small>
          <small>{'{{char}}'} → {name}{usesPlayer && ` · {{user}} → ${user || 'left literal'}`}</small>
        </li>)}</ul>
      {macros?.supported.length ? <label className="check warning"><input type="checkbox" checked={allowLiteral} disabled={saving}
        onChange={event => setAllowLiteral(event.target.checked)} /> Keep these placeholders as literal text: {macros.supported.slice(0, 5).join(', ')}</label> : null}
      {macros?.other.length ? <p className="muted">Other macros stay as literal text: {macros.other.slice(0, 5).join(', ')}.</p> : null}
      {review.hasFoundation && <details open={review.plan.foundation.length < 800 || undefined}><summary>Foundation text</summary>
        <label>Foundation text to append<textarea className="background-editor" value={review.plan.foundation}
          readOnly={saving} onChange={event => changeText({ ...review.plan, foundation: event.target.value })} /></label>
      </details>}
      {Boolean(review.plan.foundation.trim()) && (foundation?.length ?? 0) > cardFoundationPromptLimit &&
        <p className="warning">Creative requests use the first 16,000 characters of Foundation. Some appended text may be outside that range.</p>}
      {review.plan.background.length > 0 && <details>
        <summary>Background text · {review.plan.background.length} {review.plan.background.length === 1 ? 'part' : 'parts'}</summary>
        {review.plan.background.some(part => part.text.startsWith('Lore reference — ')) &&
          <p className="muted">Lore stays reference material. Original triggers and reveal schedules do not carry over.</p>}
        {review.plan.background.map((part, index) => <details className="card" key={index}>
          <summary>{part.title}</summary><label>Background text to append<textarea className="background-editor" readOnly={saving} value={part.text}
            onChange={event => changeText({ ...review.plan, background: review.plan.background.map(item => item === part ? { ...item, text: event.target.value } : item) })} /></label>
          <button type="button" disabled={saving} onClick={() => changeText({ ...review.plan, background: review.plan.background.filter(item => item !== part) })}>Remove this part</button>
        </details>)}
      </details>}
      <AgreementReview value={review.agreement} changes={Boolean(review.plan.agreement)} previous={original?.partnership} />
      {review.suggestion ? <p className="muted">Suggested in Advanced options: {review.suggestion}. {review.reasons.join(' · ')}.</p> :
        review.reasons.length > 0 && includesCharacter && <p className="muted">Card evidence: {review.reasons.join(' · ')}.</p>}
      {review.plan.opening !== undefined && <section>
        {original?.opening && <>
          <details><summary>Current project opening</summary><p className="card-import-text">{original.opening}</p></details>
          <label className="check"><input type="checkbox" checked={replaceOpening} disabled={saving} onChange={event => setReplaceOpening(event.target.checked)} /> Replace the current project opening</label>
        </>}
        <label>Proposed opening<textarea className="background-editor" readOnly={saving} value={review.plan.opening}
          onChange={event => changeText({ ...review.plan, opening: event.target.value })} /></label>
        <p className="muted">{original ? 'This saves an Opening draft for later review.' :
          'Create story makes this prose the first passage. Story Builder saves it as an Opening draft.'}</p>
        {openingMismatch && <p className="warning">The opening may differ from the reviewed voice or tense. Edit it here or revisit POV &amp; agency in Advanced options.</p>}
        <button type="button" disabled={saving} onClick={() => changeText({ ...review.plan, opening: undefined })}>Leave opening unused</button>
      </section>}
      {wantsAnalysis && original?.backgroundBrief &&
        <p className="muted">You can add comments and confirm regeneration after saving. The accepted Brief stays in use until you accept a replacement.</p>}
      {canAnalyze && <p className="muted">Large readings can use up to 7 stages in batches, with one retry per stage.</p>}
      {canAnalyze && !original && <details>
        <summary>Use in Story Builder</summary>
        <div className="actions">
          <button type="button" className="outline" disabled={disabled} onClick={() => void save('project')}>Use in Story Builder without analysis</button>
          <button type="button" className="outline" disabled={disabled} onClick={() => void save('project', true)}>Use in Story Builder &amp; analyze</button>
        </div>
      </details>}
      {problem && <p className="warning" role="alert">{problem}</p>}
      {error && <p className="warning" role="alert">{error}</p>}
      {session.characterImportBusy && <p className="muted">Save is available after the current writing action.</p>}
    </> : <>
      <div hidden={hasCards}><label>Choose PNG or JSON cards<input ref={filePicker} type="file" accept=".png,.json,image/png,application/json" multiple data-dialog-focus
        disabled={session.readOnly} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) void read(files);
        }} /></label></div>
      {loading && <p role="status">Reading cards…</p>}
      {failures.length > 0 && <ul className="warning" aria-label="Unreadable cards">{failures.map(({ filename, error }, index) =>
        <li key={index}>{filename} · {error}</li>)}</ul>}
      {cards.length > 0 && <>
        <h3 ref={step} tabIndex={-1}>Who’s in the story?</h3>
        {!original && <label>Title<input value={title} maxLength={180} onChange={event => setTitle(event.target.value)} /></label>}
        {cards.map((card, index) => <CardIdentity key={index} selection={card} match={resolved[index]?.match}
          names={names} update={delta => updateCard(index, delta)} />)}
        <details open={advanced} onToggle={event => setAdvanced(event.currentTarget.open)}>
          <summary>Advanced options</summary>
          {cards.map((card, index) => <CardOptions key={index} selection={card}
            existingOwner={base.characters.find(person => nameKey(person.name) === nameKey(card.name))?.owner}
            playerOwner={base.characters.find(person => nameKey(person.name) === nameKey(card.user))?.owner}
            existingStory={existingStory} update={delta => updateCard(index, delta)} />)}
          {includesCharacter && <details>
            <summary>POV &amp; agency · {voiceNames[agreement.voice]}</summary>
            {original && controls?.suggestedDelta && <label className="check"><input type="checkbox" checked={applySuggestion}
              onChange={event => setApplySuggestion(event.target.checked)} /> Apply suggested settings ({controls.reasons.join(' · ')})</label>}
            <NarrationFields value={agreement} setValue={value => {
              const changes: NarrationEdit = {};
              const keys = ['voice', 'agency', 'limited', 'tense', 'fixedViewpoint', 'authorViewpoint'] as const;
              for (const key of keys) if (value[key] !== agreement[key]) Object.assign(changes, { [key]: value[key] });
              setEdit({ ...edit, ...changes });
            }} disabled={session.readOnly} />
            <FocalCharacterFields value={agreement} setValue={value => setEdit({ ...edit,
              ...(value.fixedViewpoint !== agreement.fixedViewpoint && { fixedViewpoint: value.fixedViewpoint }),
              ...(value.authorViewpoint !== agreement.authorViewpoint && { authorViewpoint: value.authorViewpoint }),
            })} disabled={session.readOnly} />
            {!original && <label>Your POV<select value={agreement.selectedViewpoint ?? ''} onChange={event => setEdit({ ...edit, selectedViewpoint: event.target.value })}>
              <option value="">Narrator / No POV</option>{authors.map(person => <option key={person.name} value={person.name}>{person.name}</option>)}
            </select></label>}
          </details>}
          {openings.length > 0 && <label>Greeting for the opening<select value={opening ?? 'automatic'} onChange={event => setOpening(event.target.value === 'automatic' ? undefined : event.target.value)}>
            <option value="automatic">Automatic{controls?.chosen ? ` · ${controls.chosen.label}` : ''}</option>
            <option value="">{original?.opening ? 'Keep existing opening' : 'No opening'}</option>
            {openings.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select></label>}
        </details>
      </>}
      {(error || setupError) && <p className="warning" role="alert">{error || setupError}</p>}
    </>}</div>
    {!staleScope && (review ?
      <div className="card-import-footer">
        {wantsAnalysis && <p className="muted">{canAnalyze
          ? `${providers[settingsSnapshot.model.provider].label} · ~${backgroundTokens.toLocaleString()} Background tokens · usually 3–5 requests. Charges may apply.`
          : 'Analysis is unavailable. Save the import and analyze it later from Background.'}</p>}
        <div className="actions background-dialog-actions card-import-actions">
        <button type="button" disabled={saving} onClick={() => {
          setReview(undefined); setError('');
          if (source && source.id === original?.id && source !== original) { setOriginal(source); setEdit({}); }
        }}>{edited ? 'Discard edits & go back' : 'Change selections'}</button>
        {!original && !canAnalyze && <button type="button" className="outline" disabled={disabled} onClick={() => void save('project')}>Use in Story Builder</button>}
        <button type="button" className={canAnalyze ? 'outline' : 'primary'} disabled={disabled}
          onClick={() => void save(original ? undefined : 'story')}>{saving ? 'Saving…' : original ? wantsAnalysis ? 'Import only' : 'Save import' :
            wantsAnalysis ? 'Create story without analysis' : 'Create story'}</button>
        {canAnalyze && <button type="button" className="primary" disabled={disabled} onClick={() => void save(original ? undefined : 'story', true)}>
          {original ? 'Import & analyze' : 'Create story & analyze'}
        </button>}
        </div>
      </div>
    : cards.length > 0 &&
        <div className="actions background-dialog-actions card-import-actions">
          <button type="button" onClick={() => filePicker.current?.click()}>Choose different files</button>
          <button type="button" onClick={close}>Cancel</button>
          <button type="button" className="primary" disabled={session.readOnly || !cards.some(card => card.use !== 'skip')} onClick={reviewImport}>Review import</button></div>
    )}
  </Dialog>;
}

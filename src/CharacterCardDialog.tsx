import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { estimatedTokens, sourceTokens } from './background';
import { cardFields, cardImportBytes, literalCardMacros, readCharacterCards, type CardField } from './characterCardImport';
import {
  appendFoundation, applyCharacterImport, cardAgreementProblem, cardFoundationPromptLimit, cardMaterial, characterAgreement, characterImportParts,
  characterRoster, importPlanProblem, initialCardSelection, type CardSelection, type CardUse, type CharacterImportPlan,
} from './characterCardPlan';
import { foundationFields, newSource, same, storyVoices, type Entry, type Partnership, type Source, type Workspace } from './domain';
import { FocalCharacterFields, NarrationFields } from './PartnershipFields';
import type { Session } from './session';
import { Dialog } from './ui';

const voiceNames: Record<Partnership['voice'], string> = {
  ...storyVoices, first: 'Selected first person', second: 'Second person', 'partner-first': 'Coauthor first person',
};
type NarrationEdit = Partial<Pick<Partnership, 'voice' | 'agency' | 'limited' | 'tense' | 'authorViewpoint' | 'fixedViewpoint' | 'selectedViewpoint'>>;
type Review = { hasFoundation: boolean; plan: CharacterImportPlan; mappings: { name: string; alias: string; user: string }[]; macros: string[] };
const fields = Object.keys(cardFields) as CardField[];

function CardOptions({ selection, match, fallback, update, names, open }: {
  selection: CardSelection; match?: string; fallback: string; update: (delta: Partial<CardSelection>) => void; names: string[]; open: boolean;
}) {
  const fieldNames = useId();
  const [showLore, setShowLore] = useState(false);
  const { card } = selection;
  const usesUser = useMemo(() => [...Object.values(card.fields), ...card.greetings, ...card.lore.map(entry => entry.text)]
    .some(text => /\{\{user\}\}/iu.test(text)), [card]);
  const estimate = useMemo(() => estimatedTokens(Object.values(card.fields).join('\n')), [card]);
  const included = selection.use !== 'skip';
  return <details className="card card-import-item" open={open || undefined}>
    <summary>{card.name.slice(0, 180)} · V{card.version}{!included && ' · Skipped'}</summary>
    <p className="muted">{selection.filename} · ~{estimate.toLocaleString()} tokens</p>
    {card.warnings.map(warning => <p key={warning} className="warning">{warning}</p>)}
    <label>Use as<select value={selection.use} onChange={event => update({ use: event.target.value as CardUse })}>
      <option value="adopt">Character in this story</option><option value="reference">Background reference</option><option value="skip">Skip card</option>
    </select></label>
    {included && <>
      <label>Name in story<input value={selection.name} maxLength={120} onChange={event => update({ name: event.target.value, useExisting: false })} /></label>
      {match && <label className="check"><input type="checkbox" checked={Boolean(selection.useExisting)} onChange={event => update({ useExisting: event.target.checked })} /> Use existing name “{match}”</label>}
      {match && !selection.useExisting && <small>Choose the existing character, enter another name, or skip this card.</small>}
      {selection.use === 'adopt' && <label>Ownership<select value={selection.owner ?? ''} onChange={event => update({ owner: event.target.value as CardSelection['owner'] || undefined })}>
        <option value="">{match ? 'Keep existing ownership' : 'Unassigned'}</option>
        <option value="author">You</option><option value="coauthor">Coauthor</option>
      </select></label>}
      {usesUser && <>
        <label>Replace {'{{user}}'} with<input list={fieldNames} value={selection.user ?? fallback} maxLength={120}
          onChange={event => update({ user: event.target.value })} placeholder="Leave literal or enter a fictional name" /></label>
        <datalist id={fieldNames}>{[...new Set([...names, 'your character'])].map(name => <option key={name} value={name} />)}</datalist>
        {selection.use === 'adopt' && (selection.user ?? fallback).trim() && (selection.user ?? fallback).trim().toLowerCase() !== 'your character' &&
          <label className="check"><input type="checkbox" checked={selection.userOwner} onChange={event => update({ userOwner: event.target.checked })} /> Assign this fictional character to you</label>}
      </>}
      <details>
        <summary>Fields and {'{{char}}'} mapping</summary>
        {card.nickname && <small>Card nickname · {card.nickname}</small>}
        <label>Alias for {'{{char}}'}<input value={selection.alias} placeholder="Use name in story" maxLength={120} onChange={event => update({ alias: event.target.value })} /></label>
        {fields.filter(key => card.fields[key].trim()).map(key => <label className="check" key={key}>
          <input type="checkbox" checked={selection.fields[key]} onChange={event => update({ fields: { ...selection.fields, [key]: event.target.checked } })} /> {cardFields[key]}
        </label>)}
      </details>
      {card.lore.length > 0 && <details onToggle={event => setShowLore(event.currentTarget.open)}>
        <summary>Lore · {selection.lore.length} of {card.lore.length} selected</summary>
        {showLore && <>
          <p className="muted">Selected entries become Background available within the context budget. Original triggers and reveal rules do not carry over.</p>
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

export function CharacterCardDialog({ session, source, reference = false, close, switchWorkspace }: {
  session: Session; source?: Source; reference?: boolean; close: () => void; switchWorkspace: (workspace: Workspace) => void;
}) {
  const [original, setOriginal] = useState(source);
  const [initial] = useState(() => source?.partnership ?? newSource('', 'story', session.snapshot.globals.settings).partnership);
  const [cards, setCards] = useState<CardSelection[]>([]);
  const [failures, setFailures] = useState<{ filename: string; error: string }[]>([]);
  const [title, setTitle] = useState('');
  const [yourName, setYourName] = useState('');
  const [edit, setEdit] = useState<NarrationEdit>({});
  const [opening, setOpening] = useState('');
  const [review, setReview] = useState<Review>();
  const [edited, setEdited] = useState(false);
  const [replaceOpening, setReplaceOpening] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const readRun = useRef<AbortController | undefined>(undefined);
  const saveInProgress = useRef(false);
  const step = useRef<HTMLHeadingElement>(null);
  const inReview = Boolean(review);
  useEffect(() => () => readRun.current?.abort(), []);
  useLayoutEffect(() => { step.current?.focus(); }, [inReview]);

  const base = original?.partnership ?? initial;
  const author = yourName.trim();
  const { characters, resolved, error: rosterError } = characterRoster(cards, base.characters, author);
  const named = original && foundationFields(original, session.snapshot.derived)?.characters;
  const names = [...characters.map(person => person.name), ...(named ?? []), ...resolved.flatMap(person => person?.name ? [person.name] : [])];
  const adopted = cards.filter(card => card.use === 'adopt');
  const includesCharacter = adopted.length > 0;
  const single = adopted.length === 1 && cards.filter(card => card.use !== 'skip').length === 1 ? adopted[0] : undefined;
  const singleName = single ? resolved[cards.indexOf(single)]?.name : undefined;
  const selectedDefault = author || (single?.owner === 'author' ? singleName : undefined);
  const suggested: Partnership = !original && single?.owner && singleName ? {
    ...base, voice: single.owner === 'author' ? 'shared-first' : 'alternating-fixed',
    fixedViewpoint: single.owner === 'coauthor' ? singleName : undefined,
    authorViewpoint: single.owner === 'author' ? singleName : undefined,
    limited: true, tense: 'text', selectedViewpoint: selectedDefault,
  } : { ...base, ...(!original && { selectedViewpoint: selectedDefault }) };
  const agreement: Partnership = { ...suggested, ...edit, characters };
  const authors = characters.filter(person => person.owner === 'author');
  if (includesCharacter && (!original || !same(characterAgreement(agreement), characterAgreement(base)))) {
    if (original) agreement.selectedViewpoint = session.currentViewpoint;
    if (agreement.voice !== 'alternating-fixed' && edit.voice !== undefined) agreement.fixedViewpoint = undefined;
    if ((agreement.voice === 'shared-first' || agreement.voice === 'alternating-first-second') &&
      !authors.some(person => person.name === agreement.authorViewpoint) && authors.length === 1) agreement.authorViewpoint = authors[0].name;
    if (agreement.selectedViewpoint && !authors.some(person => person.name === agreement.selectedViewpoint)) agreement.selectedViewpoint = '';
  }
  const changedAgreement = includesCharacter && (!original || !same(characterAgreement(agreement), characterAgreement(base)));
  const openings = original?.kind === 'story' ? [] : cards.flatMap((card, i) => {
    if (card.use !== 'adopt') return [];
    return card.card.greetings.flatMap((text, index) => text.trim() ? [{
      id: `${i}/${index}`, i, text,
      label: `${resolved[i]?.name || card.card.name} · ${index ? 'Alternate ' + index : 'First greeting'}`,
    }] : []);
  });
  const chosen = openings.find(option => option.id === opening);

  async function read(files: File[]) {
    readRun.current?.abort();
    const run = new AbortController();
    readRun.current = run;
    const signal = AbortSignal.any([run.signal, session.lockSignal]);
    setError('');
    setLoading(true);
    setCards([]);
    setFailures([]);
    setOpening('');
    setEdit({});
    try {
      const results = await readCharacterCards(files, signal, navigator.language);
      const usable = results.flatMap(result => 'card' in result
        ? [initialCardSelection(result.card, result.filename, original, reference)] : []);
      if (!original && usable.length === 1) usable[0].owner = 'coauthor';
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
    if (rosterError) { setError(rosterError); return; }
    if (!original && !title.trim()) { setError('Enter a title for the story or project.'); return; }
    const plan: CharacterImportPlan = { foundation: '', background: [],
      ...(changedAgreement && { agreement: characterAgreement(agreement) }) };
    const foundations: string[] = [];
    const mappings: Review['mappings'] = [];
    try {
      let charactersInPreview = 0;
      for (const [i, card] of cards.entries()) {
        const selection = resolved[i];
        if (!selection) continue;
        const { name, user } = selection;
        const material = cardMaterial(card, name, user);
        if (material.foundation) foundations.push(material.foundation);
        plan.background.push(...material.background);
        if (chosen?.i === i) plan.opening = material.map(chosen.text);
        charactersInPreview += material.foundation.length + material.background.reduce((sum, part) => sum + part.text.length, 0)
          + (chosen?.i === i ? plan.opening?.length ?? 0 : 0);
        if (charactersInPreview > cardImportBytes) throw new Error('The review is too large. Select fewer fields or shorter placeholder mappings.');
        mappings.push({ name, alias: card.alias.trim() || name, user });
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The preview could not be prepared.');
      return;
    }
    plan.foundation = foundations.join('\n\n');
    const invalid = importPlanProblem(original, plan);
    // Let the writer shorten oversized material in the exact-text review.
    if (invalid && !plan.foundation && !plan.background.length && plan.opening === undefined && !plan.agreement) { setError(invalid); return; }
    if (plan.agreement && cardAgreementProblem(plan.agreement)) { setError(invalid ?? 'Review the POV agreement.'); return; }
    const macros = [...new Set([plan.foundation, ...plan.background.map(part => part.text), plan.opening ?? ''].flatMap(literalCardMacros))];
    setError('');
    setEdited(false);
    setReplaceOpening(false);
    setReview({ hasFoundation: Boolean(plan.foundation), plan, mappings, macros });
  }

  const problem = review && importPlanProblem(original, review.plan);
  async function save(kind?: Entry['kind']) {
    if (!review || problem || saveInProgress.current || session.characterImportBusy || session.readOnly || session.lockSignal.aborted) return;
    if (original?.opening && review.plan.opening !== undefined && !replaceOpening) return;
    saveInProgress.current = true;
    setSaving(true);
    setError('');
    try {
      if (original) {
        const issue = await session.saveCharacterImport(original, review.plan);
        if (issue) { setError(issue); return; }
      } else if (kind) {
        const plan = review.plan;
        const parts = characterImportParts(plan);
        const saved = await session.create(title, kind, fresh => applyCharacterImport(fresh, plan, parts));
        if (!saved) { setError(session.snapshot.error || 'The new story or project could not be saved. Try again.'); return; }
        switchWorkspace(kind === 'story' ? 'writing' : 'brainstorm');
      }
      close();
    } catch {
      if (!session.lockSignal.aborted) setError('The import could not be saved. Try again.');
    } finally {
      saveInProgress.current = false;
      if (!session.lockSignal.aborted) setSaving(false);
    }
  }

  function changeText(plan: CharacterImportPlan) {
    if (review) setReview({ ...review, plan });
    setEdited(true);
    setError('');
  }

  const disabled = saving || session.readOnly || session.characterImportBusy;
  const foundation = review && appendFoundation(original?.foundation ?? '', review.plan.foundation);
  const foundationTokens = foundation ? estimatedTokens(foundation) : 0;
  const backgroundTokens = review ? sourceTokens(original?.background ?? []) +
    review.plan.background.reduce((sum, part) => sum + estimatedTokens(part.text), 0) : 0;
  const staleScope = original && source?.id !== original.id;
  return <Dialog title="Import character cards" className="background-dialog card-import-dialog" close={() => { if (!saveInProgress.current) close(); }}>
    <div className="card-import-content">{staleScope ? <p role="alert">This story changed. Close the preview and reopen the import in the intended story.</p> : review ? <>
      <h3 ref={step} tabIndex={-1}>Review import{!original && ` · ${title}`}</h3>
      {failures.length > 0 && <p className="warning">{failures.length} unreadable {failures.length === 1 ? 'file will' : 'files will'} be left out.</p>}
      <details><summary>Names and placeholders</summary>
        <ul>{review.mappings.map(({ name, alias, user }, index) => <li key={index}>{name} · {'{{char}}'} → {alias} · {'{{user}}'} → {user || 'left literal'}</li>)}</ul>
      </details>
      {review.macros.length > 0 && <p className="warning">{review.macros.length} distinct literal {review.macros.length === 1 ? 'placeholder or macro' : 'placeholders or macros'} in the generated preview. Review {review.macros.slice(0, 5).join(', ')}.</p>}
      {review.hasFoundation && <label>Foundation text to append<textarea className="background-editor" value={review.plan.foundation}
        readOnly={saving} onChange={event => changeText({ ...review.plan, foundation: event.target.value })} /></label>}
      {(review.plan.foundation.trim() || review.plan.background.length > 0) && <p className="muted">
        Foundation ~{estimatedTokens(review.plan.foundation).toLocaleString()} added, ~{foundationTokens.toLocaleString()} total tokens ·
        {' '}Background ~{review.plan.background.reduce((sum, part) => sum + estimatedTokens(part.text), 0).toLocaleString()} added, ~{backgroundTokens.toLocaleString()} total tokens
      </p>}
      {Boolean(review.plan.foundation.trim()) && (foundation?.length ?? 0) > cardFoundationPromptLimit &&
        <p className="warning">Creative requests use the first 16,000 characters of Foundation. Some appended text may be outside that range.</p>}
      {(foundationTokens > 4000 || backgroundTokens > 4000) && <p className="warning">Large material may increase model latency and cost or exceed the available context budget.</p>}
      {review.plan.background.map((part, index) => <details className="card" key={index} open={review.plan.background.length === 1 || undefined}>
        <summary>{part.title}</summary><label>Background text to append<textarea className="background-editor" readOnly={saving} value={part.text}
          onChange={event => changeText({ ...review.plan, background: review.plan.background.map((item, i) => i === index ? { ...item, text: event.target.value } : item) })} /></label>
        <button type="button" disabled={saving} onClick={() => changeText({ ...review.plan, background: review.plan.background.filter((_, i) => i !== index) })}>Remove this part</button>
      </details>)}
      <AgreementReview value={agreement} changes={Boolean(review.plan.agreement)} previous={original && { ...original.partnership, selectedViewpoint: session.currentViewpoint }} />
      {review.plan.opening !== undefined && <section>
        {original?.opening && <>
          <details><summary>Current project opening</summary><p className="card-import-text">{original.opening}</p></details>
          <label className="check"><input type="checkbox" checked={replaceOpening} disabled={saving} onChange={event => setReplaceOpening(event.target.checked)} /> Replace the current project opening</label>
        </>}
        <label>Proposed opening<textarea className="background-editor" readOnly={saving} value={review.plan.opening}
          onChange={event => changeText({ ...review.plan, opening: event.target.value })} /></label>
        <p className="warning">{original ? 'This saves a project draft for later review.' :
          'Create story makes this prose part of the story. Story Builder saves it as a draft.'} Check its voice, tense and choices for your characters before saving.</p>
        <button type="button" disabled={saving} onClick={() => changeText({ ...review.plan, opening: undefined })}>Leave opening unused</button>
      </section>}
      {problem && <p className="warning" role="alert">{problem}</p>}
      {error && <p className="warning" role="alert">{error}</p>}
      {session.characterImportBusy && <p className="muted">Save is available after the current writing action.</p>}
    </> : <>
      <label>Choose PNG or JSON cards<input type="file" accept=".png,.json,image/png,application/json" multiple data-dialog-focus
        disabled={session.readOnly} onChange={event => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          if (files.length) void read(files);
        }} /></label>
      {loading && <p role="status">Reading cards…</p>}
      {failures.length > 0 && <ul className="warning" aria-label="Unreadable cards">{failures.map(({ filename, error }, index) =>
        <li key={index}>{filename} · {error}</li>)}</ul>}
      {cards.length > 0 && <>
        <h3 ref={step} tabIndex={-1}>Choose what to import</h3>
        {!original && <>
          <label>Title<input value={title} maxLength={180} onChange={event => setTitle(event.target.value)} /></label>
          {includesCharacter && <label>Your character (optional)<input maxLength={120} value={yourName} onChange={event => setYourName(event.target.value)}
            placeholder="Fictional name you control" /></label>}
        </>}
        {cards.map((card, index) => <CardOptions key={index} selection={card} match={resolved[index]?.match}
          fallback={author} names={names} open={index === 0} update={delta => setCards(previous => previous.map((item, i) => i === index ? { ...item, ...delta } : item))} />)}
        {includesCharacter && <details>
          <summary>POV &amp; agency · {voiceNames[agreement.voice]}</summary>
          <NarrationFields value={agreement} setValue={value => {
            const changes: NarrationEdit = {};
            const keys = ['voice', 'agency', 'limited', 'tense', 'fixedViewpoint', 'authorViewpoint'] as const;
            for (const key of keys) {
              if (value[key] !== agreement[key]) Object.assign(changes, { [key]: value[key] });
            }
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
        {openings.length > 0 && <details>
          <summary>Opening · {chosen?.label ?? (original?.opening ? 'Keep existing' : 'None')}</summary>
          <label>Greeting for the opening<select value={chosen?.id ?? ''} onChange={event => setOpening(event.target.value)}>
            <option value="">{original?.opening ? 'Keep existing opening' : 'No opening'}</option>
            {openings.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select></label>
        </details>}
        {error && <p className="warning" role="alert">{error}</p>}
      </>}
      {!cards.length && error && <p className="warning" role="alert">{error}</p>}
    </>}</div>
    {!staleScope && (review ?
      <div className="actions background-dialog-actions card-import-actions">
        <button type="button" disabled={saving} onClick={() => {
          setReview(undefined); setError('');
          if (source && source.id === original?.id && source !== original) { setOriginal(source); setEdit({}); }
        }}>{edited ? 'Discard edits & go back' : 'Change selections'}</button>
        {!original && <button type="button" className="outline" disabled={disabled || Boolean(problem)} onClick={() => void save('project')}>Use in Story Builder</button>}
        <button type="button" className="primary" disabled={disabled || Boolean(problem) || Boolean(original?.opening && review.plan.opening !== undefined && !replaceOpening)}
          onClick={() => void save(original ? undefined : 'story')}>{saving ? 'Saving…' : original ? 'Save import' : 'Create story'}</button>
      </div>
    : cards.length > 0 &&
        <div className="actions background-dialog-actions card-import-actions"><button type="button" onClick={close}>Cancel</button>
          <button type="button" className="primary" disabled={session.readOnly || !cards.some(card => card.use !== 'skip')} onClick={reviewImport}>Review import</button></div>
    )}
  </Dialog>;
}

import { SavedFact } from './SavedFact';
import { useRef, useState } from 'react';
import { detailEvidenceCurrent, detailKey, priorDraftMask, resolveProposal, sameSpan, summaryForDetailRecheck, supersededDetail, type DetailReview, type ProposalReference } from './planning';
import { same, type Source } from './domain';
import type { Session } from './session';
import { Dialog } from './ui';

export function RememberedDetails({ session, source, owner, review, summary, organize }: {
  session: Session; source: Source; owner: string; review: DetailReview;
  organize?: () => void;
  summary?: { disabled: boolean; accept: (selected: { id: string; text: string }[]) => Promise<void> };
}) {
  const inputs = session.detailInputs(owner);
  const [editing, setEditing] = useState<string>();
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const current = session.detailReviewCurrent(owner, review);
  const rows = review.rows.map((row, index) => {
    const input = inputs[row.id] ?? { text: row.text, selected: false };
    const superseded = supersededDetail(source, detailKey(input.text));
    const fact = superseded?.fact ?? source.facts.find(fact => row.compare === fact.id);
    const duplicate = source.facts.some(fact => !fact.legacy && detailKey(fact.text) === detailKey(input.text));
    const receipt = source.receipts.find(receipt => receipt.id === row.id);
    return { ...row, ...input, original: row.text, index, fact, duplicate, superseded, receipt, cited: detailEvidenceCurrent(source, row) };
  });
  const selectable = rows.filter(row => current && row.cited && !row.duplicate && (!row.superseded || row.replaces) && (!row.fact || row.compared || same(row.replaces, row.fact)) &&
    !row.receipt && (!row.wordingCheck || row.wordingApproved) && row.text.trim());
  const selected = selectable.filter(row => row.selected).map(({ id, text }) => ({ id, text }));
  const open = rows.filter(row => !row.receipt && !row.duplicate);
  const ready = current ? open.filter(row => row.cited).length : 0;
  const earlier = open.length - ready;
  const changedSummary = !current && open.some(row => row.cited) && summaryForDetailRecheck(source, session.snapshot.derived, owner, review);
  const saved = rows.filter(row => row.receipt?.selection === 'accepted' &&
    source.facts.some(fact => fact.id === row.receipt?.object && fact.text && !fact.legacy)).length;
  const disabled = saving || session.readOnly || session.busy('summary') || session.busy('brainstorm');
  async function act(save: () => Promise<unknown>) {
    if (disabled || pending.current) return;
    pending.current = true;
    setSaving(true);
    try { await save(); } finally { pending.current = false; setSaving(false); }
  }
  const select = (checked: boolean) => session.editDetailInputs(owner, Object.fromEntries(rows.map(row =>
    [row.id, { text: row.text, selected: checked && selectable.includes(row), wordingApproved: row.wordingApproved, compared: row.compared, replaces: row.replaces }])));
  return <>
    {(rows.length > 0 || review.partial) && <details className="card remembered-review" open={rows.length < 5 || undefined}>
      <summary>Remembered details · {saved} saved · {current ? `${ready} to review` : `${earlier} from earlier review`}</summary>
      {earlier > 0 && <p role="status">Earlier review · Update before saving</p>}
      {changedSummary && <details><summary>Review against the accepted summary</summary>
        <blockquote>{changedSummary.text}</blockquote>
        <button type="button" disabled={disabled}
          onClick={() => void act(() => session.recheckDetailReview(owner, review, changedSummary))}>Review details again</button>
      </details>}
      {review.partial && <div role="status"><p>Some suggested details could not be reviewed.</p>
        {organize && <button type="button" onClick={organize}>Organize notes</button>}</div>}
      {!!selectable.length && <div className="actions">
        <button type="button" disabled={disabled} onClick={() => select(true)}>Select all</button>
        {organize && <button type="button" disabled={disabled} onClick={() => void act(() => session.saveDetailReview(owner, review,
          selectable.filter(row => !row.fact && !row.wordingCheck).map(({ id, text }) => ({ id, text }))))}>Keep all eligible details</button>}
        <button type="button" disabled={disabled || !selected.length} onClick={() => select(false)}>Clear selection</button>
      </div>}
      <ol className="detail-review-rows">
        {rows.map(row => <li key={row.id}>
          {row.receipt?.selection === 'rejected' ? <small>Dismissed</small> : <>
            {!row.receipt && !row.duplicate && <label className="check"><input type="checkbox" disabled={disabled || !selectable.includes(row)}
              checked={row.selected && selectable.includes(row)} onChange={event => session.editDetailInputs(owner, {
                ...inputs, [row.id]: { text: row.text, selected: event.target.checked, wordingApproved: row.wordingApproved, compared: row.compared, replaces: row.replaces },
              })} /> Select detail {row.index + 1}</label>}
            {!row.receipt && <small>{row.suggested ? 'Suggested' : 'From your discussion'}</small>}
            {editing === row.id ? <textarea aria-label={`Detail ${row.index + 1} wording`} maxLength={1200} value={row.text}
              onChange={event => session.editDetailInputs(owner, { ...inputs, [row.id]: { text: event.target.value, selected: row.selected } })} />
              : !row.receipt && <p>{row.text}</p>}
            {row.wordingCheck && !row.wordingApproved && !row.receipt && <div className="actions">
              <small>The proposed exact wording differs from the cited source.</small>
              <button type="button" disabled={disabled} onClick={() => session.editDetailInputs(owner, {
                ...inputs, [row.id]: { text: row.text, selected: false, wordingApproved: true, compared: row.compared, replaces: row.replaces },
              })}>Use reviewed wording</button>
            </div>}
            {row.fact && !row.duplicate && !row.receipt && <div className="warning"><p>Compare with the saved detail: {row.fact.text}</p>
              <a href="#remembered-details" onClick={event => {
                event.preventDefault();
                window.dispatchEvent(new CustomEvent('pf-review-memory', { detail: source.id }));
              }}>Review existing detail</a>
              {row.compare === row.fact.id && !row.fact.legacy && <button type="button" disabled={disabled || same(row.replaces, row.fact)}
                onClick={() => session.editDetailInputs(owner, {
                  ...inputs, [row.id]: { text: row.text, selected: true, wordingApproved: row.wordingApproved, replaces: row.fact },
                })}>{same(row.replaces, row.fact) ? 'Replacement selected' : 'Replace this saved detail'}</button>}
              {!row.superseded && detailKey(row.text) !== detailKey(row.original) && <button type="button" disabled={disabled || row.compared}
                onClick={() => session.editDetailInputs(owner, {
                  ...inputs, [row.id]: { text: row.text, selected: false, wordingApproved: row.wordingApproved, compared: true },
                })}>{row.compared ? 'Compared with saved detail' : 'Use as a separate detail'}</button>}
            </div>}
            {row.receipt?.selection === 'accepted' ? <div>
              {row.receipt.object && <SavedFact session={session} scope={source.id} factId={row.receipt.object}
                fact={source.facts.find(fact => fact.id === row.receipt?.object)} removed />}
              <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('pf-review-memory', { detail: source.id }))}>View in Memory</button>
              <button type="button" disabled={disabled || source.facts.find(fact => fact.id === row.receipt?.object)?.text !== row.receipt.text} onClick={() => void act(() => session.undo(row.receipt!))}>Undo</button>
            </div> : row.duplicate ? <small>Already saved</small> : <div className="actions">
              <button type="button" disabled={disabled} onClick={() => setEditing(editing === row.id ? undefined : row.id)}>{editing === row.id ? 'Done editing' : 'Edit'}</button>
              <button type="button" disabled={disabled} onClick={() => void act(async () => {
                if (await session.dismissDetail(owner, review, row.id)) {
                  const next = { ...session.detailInputs(owner) };
                  delete next[row.id];
                  session.editDetailInputs(owner, next);
                }
              })}>Dismiss</button>
            </div>}
            {!row.receipt && <details><summary>Source</summary>{row.from.map(ref => {
              const message = source.brainstorm.find(message => message.id === ref.message);
              const value = message?.text.slice(ref.start, ref.end);
              const position = value?.indexOf(row.text) ?? -1;
              return <blockquote key={ref.message}>{message && sameSpan(ref, message) ? <><small>{message.kind === 'author' ? 'You' : 'Coauthor'}</small>
                <p>{position < 0 ? value : value!.slice(Math.max(0, position - 100), position + row.text.length + 100)}</p></> :
                message ? 'Source message changed' : 'Source message unavailable'}</blockquote>;
            })}</details>}
          </>}
        </li>)}
      </ol>
      <button type="button" className="outline" disabled={disabled || !selected.length}
        onClick={() => void act(() => session.saveDetailReview(owner, review, selected))}>Save selected details ({selected.length})</button>
    </details>}
    {summary && <div className="actions">
      <button className="primary" type="button" disabled={summary.disabled || disabled}
        onClick={() => void act(() => summary.accept([]))}>{selected.length ? 'Accept summary only' : 'Accept summary'}</button>
      {!!selected.length && <button className="primary" type="button" disabled={summary.disabled || disabled}
        onClick={() => void act(() => summary.accept(selected))}>Accept summary &amp; save {selected.length} details</button>}
    </div>}
  </>;
}

export function RewriteDirections({ source, session, origin, close }: {
  source: Source; session: Session; origin: ProposalReference; close: () => void;
}) {
  const proposal = resolveProposal(source, origin)?.proposal;
  const { directions, keepWords } = session.directionsFor(origin);
  if (!proposal) return <Dialog title="Proposal unavailable" close={close}><p>The earlier version changed or was removed.</p></Dialog>;
  const unsafe = priorDraftMask(source, origin)(directions) !== directions;
  const disabled = session.readOnly || session.busy('brainstorm') || !directions.trim() || unsafe;
  const generate = (scope: typeof proposal.kind | 'both') => {
    close();
    void session.suggestProject(scope, origin, directions, keepWords);
  };
  return <Dialog title={`Directions for a new ${proposal.kind}`} close={close}>
    <p>These directions and any exact words below will guide a fresh version. The earlier proposal stays available for comparison.</p>
    <label>Directions<textarea data-dialog-focus autoFocus value={directions} maxLength={2000} readOnly={session.readOnly}
      onChange={event => session.editRewriteDirections(origin, event.target.value, keepWords)} /></label>
    <label>Keep these exact words<input value={keepWords} maxLength={240} readOnly={session.readOnly}
      onChange={event => session.editRewriteDirections(origin, directions, event.target.value)} /></label>
    {unsafe && <p role="alert">Describe the creative change in new words. Put any phrase you deliberately want repeated in the exact words field.</p>}
    <div className="actions">
      <button type="button" className="primary" disabled={disabled} onClick={() => generate(proposal.kind)}>Regenerate {proposal.kind}</button>
      <button type="button" className="outline" disabled={disabled} onClick={() => generate('both')}>Regenerate both</button>
    </div>
  </Dialog>;
}

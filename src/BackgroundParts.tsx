import { estimatedTokens, type BackgroundPart } from './background';
import { isDistilledBackground } from './sourceAdaptation';

export function PartList({ parts, open, move, remove }: {
  parts: BackgroundPart[]; open: (part: BackgroundPart) => void; move?: (index: number, offset: number) => void; remove?: (part: BackgroundPart) => void;
}) {
  return <ol className="background-parts">{parts.map((part, index) => <li key={part.id} className="card">
    <span className="part-order" aria-hidden="true">{index + 1}.</span>
    <button className="part-title" type="button" onClick={() => open(part)}>
      <strong>{part.path ?? part.title}</strong>
      {part.path && part.title !== part.path.split('/').at(-1) && <small>{part.title}</small>}
      <small>{isDistilledBackground(part) ? 'Prepared background' : part.origin === 'file' ? 'Imported text' : part.origin === 'supplement' ? 'Author supplement' : 'Pasted text'} · ~{estimatedTokens(part.text).toLocaleString()} tokens</small>
    </button>
    {move && <div className="background-order">
      <button className="outline" type="button" disabled={!index} aria-label={`Move ${part.path ?? part.title} up`} onClick={() => move(index, -1)}>↑</button>
      <button className="outline" type="button" disabled={index === parts.length - 1} aria-label={`Move ${part.path ?? part.title} down`} onClick={() => move(index, 1)}>↓</button>
      {remove && <button type="button" aria-label={`Remove ${part.path ?? part.title} from preview`} onClick={() => remove(part)}>×</button>}
    </div>}
  </li>)}</ol>;
}
export function movePart(parts: BackgroundPart[], index: number, offset: number) {
  const next = parts.slice();
  [next[index], next[index + offset]] = [next[index + offset], next[index]];
  return next;
}

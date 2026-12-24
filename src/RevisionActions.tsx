export function RevisionActions({ label = 'Revision actions', description, busy, disabled, canGenerate, removeDisabled, directEdit, remove, retry, cancel }: {
  label?: string; description?: string; busy: boolean; disabled: boolean; canGenerate: boolean; removeDisabled?: boolean;
  directEdit: () => void; remove: () => void; retry: () => void; cancel: () => void;
}) {
  return <div className="composer-actions revision-actions" role="group" aria-label={label} aria-description={description}>
    <button type="button" className="direct-edit" disabled={disabled} onClick={directEdit}>direct edit</button>
    {busy ? <button type="button" className="remove-turn" onClick={cancel}>Cancel</button>
      : <button type="button" className="remove-turn warning" disabled={removeDisabled ?? disabled} onClick={remove}>Remove</button>}
    <button type="button" className="outline" disabled={disabled || !canGenerate} onClick={retry}>Retry</button>
    <button type="submit" className="primary submit" disabled={disabled || !canGenerate}>Edit</button>
  </div>;
}

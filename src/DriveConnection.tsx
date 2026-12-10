import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { driveConfigured, driveOAuthReady, loadDriveOAuth } from './driveOAuth';
import type { Session } from './session';

function subscribeNetwork(update: () => void) {
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  return () => {
    window.removeEventListener('online', update);
    window.removeEventListener('offline', update);
  };
}

export function DriveConnection({ session, guide = false }: { session: Session; guide?: boolean }) {
  const [oauthLoading, setOAuthLoading] = useState(!guide && driveConfigured && !driveOAuthReady());
  const online = useSyncExternalStore(subscribeNetwork, () => navigator.onLine);
  const { driveStatus, driveError } = session.snapshot;
  const configured = session.driveConnected;
  const reconnect = driveStatus === 'Drive connection needs attention';
  const showConnect = !guide || !configured || reconnect;
  const statusId = useId();
  useEffect(() => {
    if (guide || !driveConfigured || session.readOnly) return;
    let active = true;
    const loaded = () => { if (active) setOAuthLoading(false); };
    void loadDriveOAuth().then(loaded, loaded);
    return () => { active = false; };
  }, [guide, session]);

  const status = !driveConfigured ? guide ? 'Google Drive sync is unavailable here.' : 'A Google OAuth client ID is required to enable Drive sync.' :
    guide && !online && !session.driveConnecting ? 'You’re offline. You can continue writing locally.' :
      guide && configured && driveStatus === 'Syncing…' ? 'Connected · Syncing…' : driveStatus ?? 'Saved on this device';

  return <>
    <p className="muted" id={statusId} role="status" aria-label="Drive status">{status}</p>
    {driveError && <p className="muted">{driveError}</p>}
    <div className="actions">
      {showConnect && <button type="button" className="outline"
        disabled={!driveConfigured || oauthLoading || session.driveConnecting || driveStatus === 'Syncing…' || session.readOnly || (guide && !online)}
        aria-describedby={!driveConfigured || (guide && !online) ? statusId : undefined}
        onClick={() => void session.connectDrive()}>{configured ? 'Reconnect Google Drive' : 'Connect Google Drive'}</button>}
      {!guide && configured && <>
        <button type="button" className="outline" disabled={session.driveConnecting || driveStatus === 'Syncing…'} onClick={() => void session.syncNow()}>Sync now</button>
        <button type="button" disabled={session.driveConnecting} onClick={() => void session.disconnectDrive()}>Disconnect this device</button>
      </>}
    </div>
  </>;
}

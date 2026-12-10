import { driveScope } from './driveFiles';
import { driveTokenUsable, type DriveAuthorization } from './repository';

export const driveClientId = import.meta.env.VITE_GOOGLE_DRIVE_CLIENT_ID as string | undefined;
export const driveConfigured = Boolean(driveClientId);
export type DrivePrompt = 'none' | 'select_account';
export const driveAccessToken = (authorization: DriveAuthorization) => () => driveTokenUsable(authorization) ? authorization.accessToken : '';

export class DrivePopupError extends Error {
  constructor(readonly reason: 'google-popup-closed' | 'google-popup-blocked') {
    super(reason === 'google-popup-closed' ? 'Google sign-in closed before granting access.' : 'Google sign-in could not open.');
  }
}

type TokenResponse = { access_token?: string; expires_in?: number; scope?: string; error?: string };
type GIS = {
  initTokenClient(options: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    prompt: DrivePrompt;
    callback: (response: TokenResponse) => void;
    error_callback: (error: { type: string }) => void;
  }): { requestAccessToken(options: { prompt: DrivePrompt }): void };
};
const oauth = () => (window as Window & { google?: { accounts?: { oauth2?: GIS } } }).google?.accounts?.oauth2;
export const driveOAuthReady = () => Boolean(oauth());
let loading: Promise<void> | undefined;

export function loadDriveOAuth() {
  if (!driveClientId || oauth()) return Promise.resolve();
  return loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    const timeout = setTimeout(() => fail('Google sign-in could not load'), 15_000);
    function fail(message: string) {
      clearTimeout(timeout);
      script.remove();
      reject(new Error(message));
    }
    script.onload = () => {
      clearTimeout(timeout);
      if (oauth()) resolve();
      else fail('Google sign-in is unavailable');
    };
    script.onerror = () => fail('Google sign-in could not load');
    document.head.append(script);
  }).catch(error => {
    loading = undefined;
    throw error;
  });
}

export function authorizeDrive(prompt: DrivePrompt = 'select_account', signal?: AbortSignal) {
  const requestSignal = prompt === 'none'
    ? AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]) : signal;
  let abort: (() => void) | undefined;
  return new Promise<DriveAuthorization>((resolve, reject) => {
    requestSignal?.throwIfAborted();
    const gis = oauth();
    if (!driveClientId || !gis) {
      reject(new Error('Google sign-in is still unavailable. Check your connection and try again.'));
      return;
    }
    abort = () => reject(requestSignal?.reason);
    requestSignal?.addEventListener('abort', abort, { once: true });
    const client = gis.initTokenClient({
      client_id: driveClientId,
      scope: driveScope,
      include_granted_scopes: false,
      prompt,
      callback: response => {
        if (requestSignal?.aborted) return;
        const token = response.access_token;
        const expiresAt = Date.now() + Number(response.expires_in) * 1000;
        if (response.error || !token || !Number.isSafeInteger(expiresAt) || !driveTokenUsable({ accessToken: token, expiresAt }) ||
            !response.scope?.split(/\s+/).includes(driveScope)) {
          reject(new Error('Google Drive access was not granted'));
        } else {
          resolve({ accessToken: token, expiresAt });
        }
      },
      error_callback: error => reject(error.type === 'popup_closed' ? new DrivePopupError('google-popup-closed') :
        error.type === 'popup_failed_to_open' ? new DrivePopupError('google-popup-blocked') : new Error('Google sign-in did not complete.')),
    });
    client.requestAccessToken({ prompt });
  }).finally(() => {
    if (abort) requestSignal?.removeEventListener('abort', abort);
  });
}

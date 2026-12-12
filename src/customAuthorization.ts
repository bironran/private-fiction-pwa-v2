import { customAddress, validApiKey, validBinding, type CustomConnection } from './providerConfig';

function approval(connection: CustomConnection | undefined, endpoint: string) {
  if (customAddress(connection)?.endpoint === endpoint && validBinding(connection?.binding) && validApiKey(connection?.key)) {
    return JSON.stringify([connection.binding, endpoint]);
  }
}

export class CustomAuthorization {
  private denied = false;
  error = '';
  constructor(private readonly storageKey: string) {}

  has(connection: CustomConnection | undefined, endpoint: string) {
    const grant = approval(connection, endpoint);
    if (!grant || this.denied) return false;
    try { return localStorage.getItem(this.storageKey) === grant; } catch { return false; }
  }

  authorize(connection: CustomConnection | undefined, endpoint: string) {
    const grant = approval(connection, endpoint);
    if (!grant) return false;
    try {
      localStorage.setItem(this.storageKey, grant);
      if (localStorage.getItem(this.storageKey) !== grant) throw new Error('Approval was not stored.');
      this.denied = false;
      this.error = '';
      return true;
    } catch {
      this.denied = true;
      this.error = 'This browser could not save endpoint authorization. Enable local site storage and try again.';
      return false;
    }
  }

  revoke() {
    this.denied = true;
    try {
      localStorage.removeItem(this.storageKey);
      if (localStorage.getItem(this.storageKey) !== null) throw new Error('Approval was not removed.');
      this.error = '';
    } catch {
      this.error = 'Authorization is blocked in this session. The browser could not remove the saved grant. Restore site storage access and revoke again, or clear this site’s data.';
    }
  }
}

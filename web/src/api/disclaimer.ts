/**
 * Client-side notice copy and the one-time acknowledgement gate.
 *
 * ADR-002 amendment 5 requires every chat response to carry a server-supplied
 * disclaimer and the app to show a persistent notice plus a one-time
 * acknowledgement before the first question. The copy lives here so the
 * banner, mock fixtures, and tests all source it from one constant.
 */

export const DISCLAIMER_NOTICE =
  'Michigan Legal Chat provides general information about Michigan statutes and court rules, not legal advice. It is not a substitute for advice from a licensed attorney.';

/** Versioned so a future wording change can require a fresh acknowledgement. */
export const DISCLAIMER_ACK_KEY = 'mi-legal.chat.disclaimer-ack.v1';

function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Access can throw when storage is disabled by policy or in private modes.
    return null;
  }
}

/** True when this browser has already acknowledged the notice. */
export function readDisclaimerAcknowledgement(): boolean {
  try {
    return safeStorage()?.getItem(DISCLAIMER_ACK_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Persist acknowledgement; a no-op when storage is unavailable. */
export function storeDisclaimerAcknowledgement(): void {
  try {
    safeStorage()?.setItem(DISCLAIMER_ACK_KEY, 'true');
  } catch {
    // The in-memory gate still unblocks this session; persistence is best effort.
  }
}

/**
 * Client-side notice copy.
 *
 * The server is the source of truth for acknowledgement (GET/PUT /acknowledgement)
 * and for the disclaimer version. This constant is only the persistent banner copy
 * so the banner and tests share one string; the gate shows the server's disclaimer.
 */
export const DISCLAIMER_NOTICE =
  'Michigan Legal Chat provides general information about Michigan statutes and court rules, not legal advice. It is not a substitute for advice from a licensed attorney.';

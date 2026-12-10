import { DISCLAIMER_NOTICE } from '../disclaimer';
import type { components } from '../generated/openapi';
import type { Problem } from '../errors';
import { pathForNode } from './data';
import { spec, specOperations } from './spec';

type AnsweredResponse = components['schemas']['AnsweredResponse'];
type RefusedResponse = components['schemas']['RefusedResponse'];
type Acknowledgement = components['schemas']['Acknowledgement'];

const conversationId = '11111111-1111-4111-8111-111111111111';
const messageId = '22222222-2222-4222-8222-222222222222';

/**
 * Stand-in for the server's disclaimer constant. Production text is supplied
 * by the chat API; fixtures reuse the client notice so rendered output matches
 * the contract.
 */
export const CHAT_DISCLAIMER = DISCLAIMER_NOTICE;
export const CHAT_DISCLAIMER_VERSION = '2026-12-09.1';

export type ProblemStatus = 400 | 404 | 409 | 428 | 429 | 500 | 503 | 504;

const problemCodes: Record<ProblemStatus, Problem['code']> = {
  400: 'validation_error',
  404: 'not_found',
  409: 'disclaimer_version_stale',
  428: 'acknowledgement_required',
  429: 'rate_limited',
  500: 'internal_error',
  503: 'store_unavailable',
  504: 'answer_timeout',
};

const problemTitles: Record<ProblemStatus, string> = {
  400: 'Invalid request',
  404: 'Node not found',
  409: 'Disclaimer version stale',
  428: 'Acknowledgement required',
  429: 'Rate limited',
  500: 'Internal server error',
  503: 'Store unavailable',
  504: 'Answer timed out',
};

const problemDetails: Record<ProblemStatus, string> = {
  400: 'Question must be between 1 and 2000 characters.',
  404: 'No node exists with that identifier.',
  409: 'The disclaimer version is not current. Re-read the acknowledgement and try again.',
  428: 'The current disclaimer version must be acknowledged before asking a question.',
  429: 'Internal rate-limit detail that must not leak into the UI.',
  500: 'The chat service failed unexpectedly.',
  503: 'The legal graph store is not available.',
  504: 'The answer generation exceeded the 25 second deadline.',
};

/** Build a problem from a response status the operation actually declares. */
export function problemForOperation(operationId: string, status: ProblemStatus): Problem {
  const operation = specOperations.find((candidate) => candidate.operationId === operationId);
  if (!operation || !operation.responseStatuses.includes(String(status))) {
    throw new Error(`${operationId} does not declare a ${status} response`);
  }
  const code = problemCodes[status];
  const allowedCodes = spec.components.schemas.Problem?.properties?.code?.enum ?? [];
  if (!allowedCodes.includes(code)) {
    throw new Error(`${code} is not declared in the spec's Problem.code enum`);
  }
  return {
    type: 'about:blank',
    title: problemTitles[status],
    status,
    detail: problemDetails[status],
    code,
  };
}

export function problem(status: ProblemStatus): Problem {
  return problemForOperation('postChat', status);
}

export const groundedAnswer: AnsweredResponse = {
  status: 'answered',
  conversation_id: conversationId,
  message_id: messageId,
  answer_text:
    'First-degree murder is defined in MCL 750.316 [1]. A related civil disposition rule is MCR 2.116 [2].',
  citations: [
    {
      marker: 1,
      node_id: 'mcl-750-316',
      cite_key: 'MCL 750.316',
      path: pathForNode('mcl-750-316'),
    },
    {
      marker: 2,
      node_id: 'mcr-2-116',
      cite_key: 'MCR 2.116',
      path: pathForNode('mcr-2-116'),
    },
  ],
  disclaimer: CHAT_DISCLAIMER,
  disclaimer_version: CHAT_DISCLAIMER_VERSION,
};

export const noCitedPathRefusal: RefusedResponse = {
  status: 'refused',
  conversation_id: conversationId,
  message_id: messageId,
  reason: 'no_cited_path',
  message: 'I could not find a cited path for that question in the ingested laws.',
  citations: [],
  disclaimer: CHAT_DISCLAIMER,
  disclaimer_version: CHAT_DISCLAIMER_VERSION,
};

export const outOfScopeRefusal: RefusedResponse = {
  status: 'refused',
  conversation_id: conversationId,
  message_id: messageId,
  reason: 'out_of_scope',
  message: 'That question is outside the Michigan statutes and court rules in this corpus.',
  citations: [],
  disclaimer: CHAT_DISCLAIMER,
  disclaimer_version: CHAT_DISCLAIMER_VERSION,
};

export const emptyCitationsResponse = { ...groundedAnswer, citations: [] };

export const missingMarkerResponse: AnsweredResponse = {
  ...groundedAnswer,
  answer_text: 'First-degree murder is defined in MCL 750.316 [7].',
};

/** Citation exists but its marker never appears in answer_text. */
export const missingMarkerInTextResponse: AnsweredResponse = {
  ...groundedAnswer,
  answer_text: 'First-degree murder is defined in MCL 750.316.',
};

/**
 * Deliberately omits the required disclaimer to exercise the contract
 * violation error state. The cast is required because the schema marks the
 * field as required.
 */
export const missingDisclaimerResponse = {
  status: 'answered',
  conversation_id: groundedAnswer.conversation_id,
  message_id: groundedAnswer.message_id,
  answer_text: groundedAnswer.answer_text,
  citations: groundedAnswer.citations,
  disclaimer_version: CHAT_DISCLAIMER_VERSION,
} as unknown as AnsweredResponse;

/** Deliberately omits disclaimer_version to exercise the contract error state. */
export const missingDisclaimerVersionResponse = {
  status: 'answered',
  conversation_id: groundedAnswer.conversation_id,
  message_id: groundedAnswer.message_id,
  answer_text: groundedAnswer.answer_text,
  citations: groundedAnswer.citations,
  disclaimer: CHAT_DISCLAIMER,
} as unknown as AnsweredResponse;

export function acknowledgementState(
  acknowledged: boolean,
  version = CHAT_DISCLAIMER_VERSION,
  disclaimer = CHAT_DISCLAIMER,
): Acknowledgement {
  return {
    disclaimer,
    disclaimer_version: version,
    acknowledged,
    acknowledged_at: acknowledged ? '2026-12-09T12:00:00Z' : null,
  };
}

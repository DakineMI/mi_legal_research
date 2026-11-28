import type { components } from '../generated/openapi';
import type { Problem } from '../errors';
import { pathForNode } from './data';

type AnsweredResponse = components['schemas']['AnsweredResponse'];
type RefusedResponse = components['schemas']['RefusedResponse'];

const conversationId = '11111111-1111-4111-8111-111111111111';
const messageId = '22222222-2222-4222-8222-222222222222';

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
};

export const noCitedPathRefusal: RefusedResponse = {
  status: 'refused',
  conversation_id: conversationId,
  message_id: messageId,
  reason: 'no_cited_path',
  message: 'I could not find a cited path for that question in the ingested laws.',
  citations: [],
};

export const outOfScopeRefusal: RefusedResponse = {
  status: 'refused',
  conversation_id: conversationId,
  message_id: messageId,
  reason: 'out_of_scope',
  message: 'That question is outside the Michigan statutes and court rules in this corpus.',
  citations: [],
};

export const emptyCitationsResponse = { ...groundedAnswer, citations: [] };

export const missingMarkerResponse: AnsweredResponse = {
  ...groundedAnswer,
  answer_text: 'First-degree murder is defined in MCL 750.316 [7].',
};

export function problem(status: 400 | 404 | 429 | 500 | 503): Problem {
  switch (status) {
    case 400:
      return {
        type: 'about:blank',
        title: 'Invalid request',
        status,
        detail: 'Question must be between 1 and 2000 characters.',
        code: 'validation_error',
      };
    case 404:
      return {
        type: 'about:blank',
        title: 'Node not found',
        status,
        detail: 'No node exists with that identifier.',
        code: 'not_found',
      };
    case 429:
      return {
        type: 'about:blank',
        title: 'Rate limited',
        status,
        detail: 'Internal rate-limit detail that must not leak into the UI.',
        code: 'rate_limited',
      };
    case 500:
      return {
        type: 'about:blank',
        title: 'Internal server error',
        status,
        detail: 'The chat service failed unexpectedly.',
        code: 'internal_error',
      };
    case 503:
      return {
        type: 'about:blank',
        title: 'Store unavailable',
        status,
        detail: 'The legal graph store is not available.',
        code: 'store_unavailable',
      };
  }
}

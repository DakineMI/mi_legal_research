import { delay, http, HttpResponse, type HttpHandler } from 'msw';
import type { components } from '../generated/openapi';
import type { ChatRequest } from '../client';
import { findNode, pathForNode } from './data';
import { fixtureKeywords } from './keywords';
import {
  CHAT_DISCLAIMER,
  CHAT_DISCLAIMER_VERSION,
  acknowledgementState,
  emptyCitationsResponse,
  groundedAnswer,
  missingDisclaimerResponse,
  missingDisclaimerVersionResponse,
  missingMarkerInTextResponse,
  missingMarkerResponse,
  noCitedPathRefusal,
  outOfScopeRefusal,
  problem,
  problemForOperation,
} from './responses';
import {
  specOperations,
  type FixtureParams,
  type FixtureResolver,
  type SpecOperation,
} from './spec';

type NodePath = components['schemas']['NodePath'];
type AcknowledgementRequest = components['schemas']['AcknowledgementRequest'];

export { fixtureKeywords };

interface AckState {
  disclaimer: string;
  version: string;
  acknowledged: boolean;
  acknowledgedAt: string | null;
}

function initialAckState(): AckState {
  return {
    disclaimer: CHAT_DISCLAIMER,
    version: CHAT_DISCLAIMER_VERSION,
    acknowledged: false,
    acknowledgedAt: null,
  };
}

let ackState: AckState = initialAckState();

export function resetAcknowledgementState(): void {
  ackState = initialAckState();
}

export function setAcknowledgementState(next: Partial<AckState>): void {
  ackState = { ...ackState, ...next };
}

export function getAcknowledgementState(): AckState {
  return { ...ackState };
}

/** Simulate a server-side wording/version bump that invalidates old acks. */
export function bumpDisclaimerVersion(version: string, disclaimer = CHAT_DISCLAIMER): void {
  ackState = {
    disclaimer,
    version,
    acknowledged: false,
    acknowledgedAt: null,
  };
}

const getAcknowledgement: FixtureResolver = () =>
  HttpResponse.json(
    acknowledgementState(ackState.acknowledged, ackState.version, ackState.disclaimer),
  );

const putAcknowledgement: FixtureResolver = async ({ request }) => {
  const body = (await request.json()) as AcknowledgementRequest;
  if (body.disclaimer_version !== ackState.version) {
    return HttpResponse.json(problemForOperation('putAcknowledgement', 409), { status: 409 });
  }
  if (!ackState.acknowledged) {
    ackState.acknowledged = true;
    ackState.acknowledgedAt = '2026-12-09T12:00:00Z';
  }
  return HttpResponse.json(
    acknowledgementState(true, ackState.version, ackState.disclaimer),
  );
};

const postChat: FixtureResolver = async ({ request }) => {
  const body = (await request.json()) as ChatRequest;
  const question = body.question.toLowerCase();

  if (question.includes(fixtureKeywords.slowAnswer)) {
    await delay(300);
  }
  if (question.includes(fixtureKeywords.networkFailure)) {
    return HttpResponse.error();
  }
  if (question.includes(fixtureKeywords.answerTimeout)) {
    return HttpResponse.json(problem(504), { status: 504 });
  }
  if (question.includes(fixtureKeywords.ackRequired) || !ackState.acknowledged) {
    return HttpResponse.json(problemForOperation('postChat', 428), { status: 428 });
  }
  if (question.includes(fixtureKeywords.emptyCitations)) {
    return HttpResponse.json(emptyCitationsResponse);
  }
  if (question.includes(fixtureKeywords.missingMarker)) {
    return HttpResponse.json(missingMarkerResponse);
  }
  if (question.includes(fixtureKeywords.missingDisclaimerVersion)) {
    return HttpResponse.json(missingDisclaimerVersionResponse);
  }
  if (question.includes(fixtureKeywords.missingDisclaimer)) {
    return HttpResponse.json(missingDisclaimerResponse);
  }
  if (question.includes(fixtureKeywords.validation)) {
    return HttpResponse.json(problem(400), { status: 400 });
  }
  if (question.includes(fixtureKeywords.notFound)) {
    return HttpResponse.json(problem(404), { status: 404 });
  }
  if (question.includes(fixtureKeywords.rateLimited)) {
    return HttpResponse.json(problem(429), { status: 429 });
  }
  if (question.includes(fixtureKeywords.internal)) {
    return HttpResponse.json(problem(500), { status: 500 });
  }
  if (question.includes(fixtureKeywords.unavailable)) {
    return HttpResponse.json(problem(503), { status: 503 });
  }
  if (question.includes(fixtureKeywords.noCitedPath)) {
    return HttpResponse.json(noCitedPathRefusal);
  }
  if (question.includes(fixtureKeywords.outOfScope)) {
    return HttpResponse.json(outOfScopeRefusal);
  }
  if (question.includes(fixtureKeywords.unusualRefusal)) {
    return HttpResponse.json({
      ...outOfScopeRefusal,
      message: '⟦ Verbatim: 117% ✳ — no rewrite! ⟧',
    });
  }
  if (question.includes(fixtureKeywords.ackStale)) {
    // Used by e2e/unit scenarios: server bumped version mid-session.
    bumpDisclaimerVersion('2026-12-10.1', 'Updated notice: consult a licensed Michigan attorney.');
    return HttpResponse.json(problemForOperation('postChat', 428), { status: 428 });
  }
  return HttpResponse.json(groundedAnswer);
};

const getNode: FixtureResolver = ({ params }) => {
  const node = findNode(String(params.id));
  if (!node) {
    return HttpResponse.json(problemForOperation('getNode', 404), { status: 404 });
  }
  return HttpResponse.json(node);
};

const getNodePath: FixtureResolver = ({ params }) => {
  const id = String(params.id);
  if (!findNode(id)) {
    return HttpResponse.json(problemForOperation('getNodePath', 404), { status: 404 });
  }
  const body: NodePath = { node_id: id, path: pathForNode(id) };
  return HttpResponse.json(body);
};

const operationResolvers: Record<string, FixtureResolver> = {
  postChat,
  getAcknowledgement,
  putAcknowledgement,
  getNode,
  getNodePath,
};

/** One handler per spec operation; fixtures are layered by operationId. */
export function createSpecHandlers(
  overrides: Record<string, FixtureResolver> = {},
): HttpHandler[] {
  return specOperations.map((operation: SpecOperation) => {
    const resolver = overrides[operation.operationId] ?? operationResolvers[operation.operationId];
    if (!resolver) {
      throw new Error(`No fixture resolver for ${operation.operationId}`);
    }
    const wrapped = ({ request, params }: { request: Request; params: FixtureParams }) =>
      resolver({ request, params, operation });
    if (operation.method === 'get') {
      return http.get(operation.handlerPath, wrapped);
    }
    if (operation.method === 'post') {
      return http.post(operation.handlerPath, wrapped);
    }
    if (operation.method === 'put') {
      return http.put(operation.handlerPath, wrapped);
    }
    throw new Error(`Unsupported spec method: ${operation.method}`);
  });
}

export const handlers = createSpecHandlers();

export const specHandlers = specOperations.map((operation, index) => ({
  operationId: operation.operationId,
  path: operation.path,
  method: operation.method,
  handler: handlers[index],
}));

export { missingMarkerInTextResponse };

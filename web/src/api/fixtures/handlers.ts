import { delay, http, HttpResponse } from 'msw';
import type { components } from '../generated/openapi';
import type { ChatRequest } from '../client';
import { findNode, pathForNode } from './data';
import {
  emptyCitationsResponse,
  groundedAnswer,
  missingMarkerResponse,
  noCitedPathRefusal,
  outOfScopeRefusal,
  problem,
} from './responses';

type NodePath = components['schemas']['NodePath'];

export const fixtureKeywords = {
  answered: 'first-degree murder',
  noCitedPath: 'uncited question',
  outOfScope: 'weather question',
  validation: 'validation error',
  notFound: 'unknown id',
  rateLimited: 'rate limited',
  internal: 'server error',
  unavailable: 'store unavailable',
  emptyCitations: 'empty citations',
  missingMarker: 'missing marker',
  timeout: 'timeout question',
} as const;

export const handlers = [
  http.post('*/api/v1/chat', async ({ request }) => {
    const body = (await request.json()) as ChatRequest;
    const question = body.question.toLowerCase();

    if (question.includes(fixtureKeywords.timeout)) {
      await delay(31_000);
    }

    if (question.includes(fixtureKeywords.emptyCitations)) {
      return HttpResponse.json(emptyCitationsResponse);
    }
    if (question.includes(fixtureKeywords.missingMarker)) {
      return HttpResponse.json(missingMarkerResponse);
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

    return HttpResponse.json(groundedAnswer);
  }),

  http.get('*/api/v1/nodes/:id/path', ({ params }) => {
    const id = String(params.id);
    if (!findNode(id)) {
      return HttpResponse.json(problem(404), { status: 404 });
    }
    const body: NodePath = { node_id: id, path: pathForNode(id) };
    return HttpResponse.json(body);
  }),

  http.get('*/api/v1/nodes/:id', ({ params }) => {
    const node = findNode(String(params.id));
    if (!node) {
      return HttpResponse.json(problem(404), { status: 404 });
    }
    return HttpResponse.json(node);
  }),
];

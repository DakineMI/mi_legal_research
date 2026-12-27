import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { CHAT_TIMEOUT_MS, type ApiClient } from '../api/client';
import { ChatTimeoutError } from '../api/errors';
import { createSpecHandlers, specHandlers } from '../api/fixtures/handlers';
import { fixtureKeywords } from '../api/fixtures/keywords';
import { fixtureNodes, pathForNode } from '../api/fixtures/data';
import {
  groundedAnswer,
  missingMarkerResponse,
  noCitedPathRefusal,
  emptyCitationsResponse,
  outOfScopeRefusal,
  problem,
  problemForOperation,
} from '../api/fixtures/responses';
import { server } from '../api/fixtures/server';
import { responseSchema, specOperations } from '../api/fixtures/spec';
import { ask, renderApp } from './fixtures';

describe('spec-derived mocks', () => {
  it('registers one handler for every operation in the OpenAPI spec', () => {
    expect(specHandlers).toHaveLength(specOperations.length);
    for (const { operationId, method, path, handler } of specHandlers) {
      expect(operationId).toBeTruthy();
      expect(handler.info.method).toBe(method.toUpperCase());
      expect(handler.info.path).toContain(path.replace(/\{id\}/g, ':id'));
    }
    expect(() => createSpecHandlers()).not.toThrow();
  });

  it('validates every fixture response against its declared response schema', () => {
    const ajv = new Ajv2020({ strict: false });
    addFormats(ajv);

    const ack = { disclaimer: groundedAnswer.disclaimer, disclaimer_version: groundedAnswer.disclaimer_version, acknowledged: true, acknowledged_at: '2026-12-09T12:00:00Z' };
    const cases = [
      { operationId: 'postChat', status: 200, body: groundedAnswer },
      { operationId: 'postChat', status: 200, body: noCitedPathRefusal },
      { operationId: 'postChat', status: 200, body: outOfScopeRefusal },
      { operationId: 'postChat', status: 200, body: missingMarkerResponse },
      { operationId: 'postChat', status: 400, body: problem(400) },
      { operationId: 'postChat', status: 404, body: problem(404) },
      { operationId: 'postChat', status: 428, body: problemForOperation('postChat', 428) },
      { operationId: 'postChat', status: 429, body: problem(429) },
      { operationId: 'postChat', status: 500, body: problem(500) },
      { operationId: 'postChat', status: 503, body: problem(503) },
      { operationId: 'postChat', status: 504, body: problem(504) },
      { operationId: 'getAcknowledgement', status: 200, body: ack },
      { operationId: 'getAcknowledgement', status: 503, body: problemForOperation('getAcknowledgement', 503) },
      { operationId: 'putAcknowledgement', status: 200, body: ack },
      { operationId: 'putAcknowledgement', status: 400, body: problemForOperation('putAcknowledgement', 400) },
      { operationId: 'putAcknowledgement', status: 409, body: problemForOperation('putAcknowledgement', 409) },
      { operationId: 'putAcknowledgement', status: 503, body: problemForOperation('putAcknowledgement', 503) },
      { operationId: 'getNode', status: 200, body: fixtureNodes[2] },
      { operationId: 'getNode', status: 404, body: problemForOperation('getNode', 404) },
      { operationId: 'getNode', status: 503, body: problemForOperation('getNode', 503) },
      {
        operationId: 'getNodePath',
        status: 200,
        body: { node_id: 'mcl-750-316', path: pathForNode('mcl-750-316') },
      },
      { operationId: 'getNodePath', status: 404, body: problemForOperation('getNodePath', 404) },
      { operationId: 'getNodePath', status: 503, body: problemForOperation('getNodePath', 503) },
    ];

    for (const { operationId, status, body } of cases) {
      const validate = ajv.compile(responseSchema(operationId, status));
      expect(validate(body), `${operationId} ${status}: ${ajv.errorsText(validate.errors)}`).toBe(true);
    }

    // This fixture deliberately violates the spec's minItems: 1 to exercise
    // the contract-violation error state; it must not validate.
    const invalid = ajv.compile(responseSchema('postChat', 200));
    expect(invalid(emptyCitationsResponse)).toBe(false);
  });
});

describe('retryable failures', () => {
  it('shows the 504 answer_timeout message and retries the same question', async () => {
    const bodies: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST' && request.url.endsWith('/api/v1/chat')) {
        void request.clone().json().then((body: unknown) => bodies.push(body));
      }
    });

    try {
      const user = await ask(fixtureKeywords.answerTimeout);
      const error = await screen.findByTestId('error');
      expect(error).toHaveTextContent('The answer took too long. Please try again.');
      await user.click(within(error).getByRole('button', { name: 'Retry' }));

      await waitFor(() => expect(bodies).toHaveLength(2));
      expect(bodies).toEqual([
        { question: fixtureKeywords.answerTimeout },
        { question: fixtureKeywords.answerTimeout },
      ]);
      expect(await screen.findByTestId('error')).toHaveTextContent(
        'The answer took too long. Please try again.',
      );
    } finally {
      server.events.removeAllListeners('request:start');
    }
  });

  it('offers Retry for 503 and for the 30 second client timeout', async () => {
    await ask(fixtureKeywords.unavailable);
    const problemError = await screen.findByTestId('error');
    expect(problemError).toHaveTextContent('The legal graph store is not available.');
    expect(within(problemError).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    cleanup();

    const client: ApiClient = {
      postChat: async () => {
        throw new ChatTimeoutError(CHAT_TIMEOUT_MS);
      },
      getAcknowledgement: async () => {
        throw new Error('unused');
      },
      putAcknowledgement: async () => {
        throw new Error('unused');
      },
      getNode: async () => {
        throw new Error('unused');
      },
      getNodePath: async () => {
        throw new Error('unused');
      },
    };
    const user = userEvent.setup();
    renderApp(client);
    await user.type(screen.getByLabelText('Question'), 'timeout question');
    await user.click(screen.getByRole('button', { name: /^ask$/i }));

    const timeout = await screen.findByTestId('error');
    expect(timeout).toHaveTextContent('The chat service did not respond within 30 seconds. Please try again.');
    expect(within(timeout).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('shows the network failure state for HttpResponse.error()', async () => {
    const user = await ask(fixtureKeywords.networkFailure);
    const error = await screen.findByTestId('error');
    expect(error).toHaveTextContent(
      "Can't reach the chat service. Check your connection and try again.",
    );
    expect(error).toHaveAttribute('role', 'alert');
    expect(within(error).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    await user.click(within(error).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getAllByTestId('error')).toHaveLength(1));
  });
});

describe('release-ready states', () => {
  it('shows an explained empty state with three example buttons that fill the input', async () => {
    const user = userEvent.setup();
    renderApp();

    const empty = screen.getByTestId('empty-state');
    expect(within(empty).getByRole('heading')).toHaveTextContent('Start with a cited question');
    expect(empty).toHaveTextContent('answers only with citations');
    expect(empty).toHaveTextContent('refuses questions it cannot support');
    const examples = within(empty).getAllByRole('button');
    expect(examples).toHaveLength(3);

    await user.click(examples[0]);
    expect(screen.getByLabelText('Question')).toHaveValue(
      'What is first-degree murder in Michigan?',
    );
    expect(screen.getByLabelText('Question')).toHaveFocus();

    await user.click(screen.getByRole('button', { name: /^ask$/i }));
    await screen.findByTestId('answer');
    expect(screen.queryByTestId('empty-state')).not.toBeInTheDocument();
  });

  it('shows the fetched source section text and the null-text message', async () => {
    const user = await ask(fixtureKeywords.answered);
    await screen.findByTestId('version-tag-1');

    const citation = document.getElementById('citation-1');
    expect(citation).not.toBeNull();
    await user.click(within(citation!).getByRole('button', { name: 'First-degree murder' }));

    const panel = screen.getByRole('region', { name: 'Source section' });
    expect(within(panel).getByTestId('section-cite-key')).toHaveTextContent('MCL 750.316');
    expect(within(panel).getByTestId('section-title')).toHaveTextContent('First-degree murder');
    expect(within(panel).getByTestId('section-kind')).toHaveTextContent('Section');
    expect(within(panel).getByTestId('section-version')).toHaveTextContent('2024-1');
    expect(within(panel).getByTestId('section-text')).toHaveTextContent(
      'A person who commits first-degree murder is guilty of a felony.',
    );

    await user.click(within(citation!).getByRole('button', { name: 'Michigan Compiled Laws' }));
    expect(within(panel).getByTestId('section-text')).toHaveTextContent(
      'No text available for this node.',
    );
  });

  it('renders an unusual refusal message exactly as sent', async () => {
    const message = '⟦ Odd — 117% ✳ / message ⟧';
    server.use(
      ...createSpecHandlers({
        postChat: () => HttpResponse.json({ ...outOfScopeRefusal, message }),
      }),
    );

    await ask(fixtureKeywords.unusualRefusal);
    const refusal = await screen.findByTestId('refusal');
    expect(refusal.querySelector('p')?.textContent).toBe(message);
    expect(screen.queryByTestId('error')).not.toBeInTheDocument();
  });
});

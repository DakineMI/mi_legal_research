import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { CHAT_TIMEOUT_MS, createApiClient } from '../api/client';
import { fixtureNodes } from '../api/fixtures/data';
import { createSpecHandlers, fixtureKeywords } from '../api/fixtures/handlers';
import {
  groundedAnswer,
  noCitedPathRefusal,
  outOfScopeRefusal,
  problemForOperation,
} from '../api/fixtures/responses';
import { server } from '../api/fixtures/server';
import { ChatTimeoutError } from '../api/errors';
import { ask } from './fixtures';

async function tabTo(testId: string, user: UserEvent): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await user.tab();
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.dataset.testid === testId) {
      return true;
    }
  }
  return false;
}

describe('answered replies', () => {
  it('links each [n] marker one-to-one with its citation', async () => {
    await ask(fixtureKeywords.answered);

    const answerText = await screen.findByTestId('answer-text');
    const links = within(answerText).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['[1]', '[2]']);
    expect(links[0]).toHaveAttribute('href', '#citation-1');
    expect(links[1]).toHaveAttribute('href', '#citation-2');
    expect(document.getElementById('citation-1')).toBeInTheDocument();
    expect(document.getElementById('citation-2')).toBeInTheDocument();
  });

  it('renders root-to-leaf breadcrumbs with one node GET per crumb and leaf version tags', async () => {
    const requested: string[] = [];
    server.use(
      ...createSpecHandlers({
        getNode: ({ params, request }) => {
          requested.push(request.url);
          const node = fixtureNodes.find((candidate) => candidate.id === String(params.id));
          return node
            ? HttpResponse.json(node)
            : HttpResponse.json(problemForOperation('getNode', 404), { status: 404 });
        },
      }),
    );

    await ask(fixtureKeywords.answered);

    await screen.findByTestId('version-tag-1');
    await screen.findByTestId('version-tag-2');
    await waitFor(() => expect(requested).toHaveLength(6));

    const requestedIds = requested.map((url) => new URL(url).pathname.split('/').pop());
    expect(new Set(requestedIds)).toEqual(
      new Set(['mcl-corpus', 'mcl-ch-750', 'mcl-750-316', 'mcr-corpus', 'mcr-2', 'mcr-2-116']),
    );

    const firstCitation = document.getElementById('citation-1');
    expect(firstCitation).toHaveTextContent('Michigan Compiled Laws');
    expect(firstCitation).toHaveTextContent('Crimes');
    expect(firstCitation).toHaveTextContent('First-degree murder');
    expect(screen.getByTestId('version-tag-1')).toHaveTextContent('Version 2024-1');
    expect(screen.getByTestId('version-tag-2')).toHaveTextContent('Version 2023-2');
  });

  it('makes each crumb clickable and opens its source section', async () => {
    const user = await ask(fixtureKeywords.answered);
    const crumb = await within(document.getElementById('citation-1')!).findByRole('button', {
      name: 'First-degree murder',
    });
    await user.click(crumb);
    const panel = screen.getByRole('region', { name: 'Source section' });
    expect(within(panel).getByTestId('section-cite-key')).toHaveTextContent('MCL 750.316');
  });

  it('shows source panel error with retry when GET /nodes/{id} fails', async () => {
    let attempts = 0;
    server.use(
      ...createSpecHandlers({
        getNode: ({ params }) => {
          if (String(params.id) === 'mcl-750-316') {
            attempts += 1;
            if (attempts === 1) {
              return HttpResponse.json(problemForOperation('getNode', 503), { status: 503 });
            }
          }
          const node = fixtureNodes.find((candidate) => candidate.id === String(params.id));
          return node
            ? HttpResponse.json(node)
            : HttpResponse.json(problemForOperation('getNode', 404), { status: 404 });
        },
      }),
    );

    const user = await ask(fixtureKeywords.answered);
    const crumb = await within(document.getElementById('citation-1')!).findByRole('button', {
      name: 'First-degree murder',
    });
    await user.click(crumb);

    const panel = screen.getByRole('region', { name: 'Source section' });
    const alert = await within(panel).findByTestId('source-error');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent('Could not load this source section.');
    const retry = within(alert).getByRole('button', { name: 'Retry' });
    expect(retry).toBeEnabled();
    await user.click(retry);
    await waitFor(() =>
      expect(within(panel).getByTestId('section-cite-key')).toHaveTextContent('MCL 750.316'),
    );
    expect(attempts).toBe(2);
  });
});

describe('contract violations', () => {
  it.each([
    [fixtureKeywords.emptyCitations, 'Answered response has no citations'],
    [fixtureKeywords.missingMarker, 'Answer marker [7] has no citation'],
    [fixtureKeywords.missingDisclaimer, 'Chat response is missing its disclaimer'],
  ])('treats %s as an error, never an answer', async (question, expectedMessage) => {
    await ask(question);

    const error = await screen.findByTestId('error');
    expect(error).toHaveTextContent(expectedMessage);
    expect(screen.queryByTestId('answer')).not.toBeInTheDocument();
    expect(screen.queryByTestId('answer-text')).not.toBeInTheDocument();
    expect(document.getElementById('citation-1')).not.toBeInTheDocument();
  });

  it('rejects a citation whose marker is missing from answer_text', async () => {
    server.use(
      ...createSpecHandlers({
        postChat: () => HttpResponse.json({
          ...groundedAnswer,
          answer_text: 'First-degree murder is defined in MCL 750.316.',
        }),
      }),
    );
    await ask('citation missing marker');
    const error = await screen.findByTestId('error');
    expect(error).toHaveTextContent('Citation [1] has no marker in answer text');
    expect(screen.queryByTestId('answer')).not.toBeInTheDocument();
  });
});

describe('refusals', () => {
  it.each([
    {
      question: fixtureKeywords.noCitedPath,
      reason: 'no_cited_path',
      label: 'No cited path',
      message: noCitedPathRefusal.message,
    },
    {
      question: fixtureKeywords.outOfScope,
      reason: 'out_of_scope',
      label: 'Out of scope',
      message: outOfScopeRefusal.message,
    },
  ])('shows the $reason refusal as a normal outcome', async ({ question, label, message }) => {
    await ask(question);

    const refusal = await screen.findByTestId('refusal');
    expect(refusal).toHaveTextContent(label);
    expect(refusal).toHaveTextContent(message);
    expect(screen.queryByTestId('error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('answer')).not.toBeInTheDocument();
  });
});

describe('problem+json errors', () => {
  it.each([
    [fixtureKeywords.validation, 'Invalid request'],
    [fixtureKeywords.notFound, 'Node not found'],
    [fixtureKeywords.internal, 'Internal server error'],
    [fixtureKeywords.unavailable, 'Store unavailable'],
  ])('shows the error state for %s', async (question, title) => {
    await ask(question);
    const error = await screen.findByTestId('error');
    expect(error).toHaveTextContent(title);
    expect(error).toHaveAttribute('role', 'alert');
  });

  it('uses a generic retry message for 429 and hides the problem detail', async () => {
    await ask(fixtureKeywords.rateLimited);
    const error = await screen.findByTestId('error');
    expect(error).toHaveTextContent('Too many requests. Please wait a moment and try again.');
    expect(error).not.toHaveTextContent('must not leak');
    expect(error).not.toHaveTextContent('Rate limited');
  });
});

describe('timeout', () => {
  it('aborts the chat request after 30 seconds', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fetchStub = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });

    try {
      const client = createApiClient({ fetch: fetchStub as unknown as typeof fetch });
      const pending = client.postChat('anything');
      const rejection = expect(pending).rejects.toBeInstanceOf(ChatTimeoutError);

      await vi.advanceTimersByTimeAsync(CHAT_TIMEOUT_MS - 1);
      expect(signal?.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await rejection;
      expect(signal?.aborted).toBe(true);

      const sentBody = JSON.parse(String(fetchStub.mock.calls[0][1]?.body)) as Record<string, unknown>;
      expect(sentBody).toEqual({ question: 'anything' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('accessibility', () => {
  it('exposes aria-live on the answer region and keeps the refusal keyboard reachable', async () => {
    const user = await ask(fixtureKeywords.noCitedPath);
    await screen.findByTestId('refusal');
    expect(screen.getByTestId('answer-region')).toHaveAttribute('aria-live', 'polite');
    expect(await tabTo('refusal', user)).toBe(true);
    expect(document.activeElement).toHaveAttribute('role', 'status');
  });

  it('keeps the error state keyboard reachable', async () => {
    const user = await ask(fixtureKeywords.internal);
    await screen.findByTestId('error');
    expect(screen.getByTestId('answer-region')).toHaveAttribute('aria-live', 'polite');
    expect(await tabTo('error', user)).toBe(true);
    expect(document.activeElement).toHaveAttribute('role', 'alert');
  });
});

it('uses the grounded fixture answer text', () => {
  expect(groundedAnswer.answer_text).toContain('[1]');
  expect(groundedAnswer.citations.map((citation) => citation.marker)).toEqual([1, 2]);
  expect(groundedAnswer.disclaimer.length).toBeGreaterThan(0);
});

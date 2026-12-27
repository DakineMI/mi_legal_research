import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import App from '../App';
import type { ChatResponse } from '../api/client';
import { validateChatResponse } from '../api/contract';
import { DISCLAIMER_NOTICE } from '../api/disclaimer';
import { createSpecHandlers, setAcknowledgementState } from '../api/fixtures/handlers';
import { fixtureKeywords } from '../api/fixtures/keywords';
import {
  CHAT_DISCLAIMER,
  CHAT_DISCLAIMER_VERSION,
  acknowledgementState,
  groundedAnswer,
  noCitedPathRefusal,
  problemForOperation,
} from '../api/fixtures/responses';
import { server } from '../api/fixtures/server';
import { ask } from './fixtures';

describe('persistent notice', () => {
  it('renders the notice once as a labelled region', async () => {
    setAcknowledgementState({ acknowledged: true, version: CHAT_DISCLAIMER_VERSION, disclaimer: CHAT_DISCLAIMER });
    render(<App />);

    const banner = screen.getByRole('region', { name: 'Legal information notice' });
    expect(banner).toHaveTextContent(DISCLAIMER_NOTICE);
    expect(screen.getAllByText(DISCLAIMER_NOTICE)).toHaveLength(1);
    await screen.findByLabelText('Question');
  });
});

describe('disclaimer on responses', () => {
  it('renders the server disclaimer beneath an answer, not inside the answer text', async () => {
    await ask(fixtureKeywords.answered);

    const answer = await screen.findByTestId('answer');
    const disclaimer = within(answer).getByTestId('disclaimer');
    expect(disclaimer).toHaveTextContent(CHAT_DISCLAIMER);
    expect(disclaimer).toHaveAttribute('role', 'note');
    expect(screen.getByTestId('answer-text')).not.toHaveTextContent(CHAT_DISCLAIMER);
  });

  it('renders the server disclaimer beneath a refusal', async () => {
    await ask(fixtureKeywords.noCitedPath);

    const refusal = await screen.findByTestId('refusal');
    expect(refusal).toHaveTextContent('No cited path');
    const disclaimer = screen.getByTestId('disclaimer');
    expect(disclaimer).toHaveTextContent(CHAT_DISCLAIMER);
    expect(disclaimer.closest('article')).toContainElement(refusal);
  });
});

describe('acknowledgement gate (server-side)', () => {
  it('blocks until server acknowledgement, then focuses the input', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByTestId('ack-gate')).toBeInTheDocument();
    expect(screen.getByTestId('ack-disclaimer')).toHaveTextContent(CHAT_DISCLAIMER);
    const input = screen.getByLabelText('Question');
    const askButton = screen.getByRole('button', { name: /^ask$/i });
    const examples = within(screen.getByTestId('empty-state')).getAllByRole('button');

    expect(input).toBeDisabled();
    expect(askButton).toBeDisabled();
    for (const example of examples) expect(example).toBeDisabled();

    await user.tab();
    expect(screen.getByRole('button', { name: /^i understand$/i })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: /^i understand$/i }));
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveFocus();
    expect(askButton).toBeEnabled();
    expect(screen.queryByTestId('ack-gate')).not.toBeInTheDocument();
  });

  it('does not use localStorage for the gate', async () => {
    const getItem = vi.spyOn(window.localStorage, 'getItem');
    const setItem = vi.spyOn(window.localStorage, 'setItem');
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('ack-gate');
    await user.click(screen.getByRole('button', { name: /^i understand$/i }));
    await waitFor(() => expect(screen.getByLabelText('Question')).toBeEnabled());
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('returning user (GET says acknowledged) is not gated', async () => {
    setAcknowledgementState({ acknowledged: true, version: CHAT_DISCLAIMER_VERSION, disclaimer: CHAT_DISCLAIMER });
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText('Question')).toBeEnabled());
    expect(screen.queryByTestId('ack-gate')).not.toBeInTheDocument();
  });

  it('version bump gates again', async () => {
    server.use(
      ...createSpecHandlers({
        getAcknowledgement: () =>
          HttpResponse.json(acknowledgementState(false, '2026-12-10.1', 'Updated notice text')),
      }),
    );
    render(<App />);
    const gate = await screen.findByTestId('ack-gate');
    expect(gate).toHaveTextContent('Updated notice text');
    expect(screen.getByLabelText('Question')).toBeDisabled();
  });

  it('409 stale re-reads and shows new text', async () => {
    let puts = 0;
    server.use(
      ...createSpecHandlers({
        getAcknowledgement: () =>
          HttpResponse.json(
            puts === 0
              ? acknowledgementState(false, CHAT_DISCLAIMER_VERSION, CHAT_DISCLAIMER)
              : acknowledgementState(false, '2026-12-10.1', 'Updated notice text'),
          ),
        putAcknowledgement: () => {
          puts += 1;
          return HttpResponse.json(problemForOperation('putAcknowledgement', 409), { status: 409 });
        },
      }),
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTestId('ack-gate');
    await user.click(screen.getByRole('button', { name: /^i understand$/i }));
    const gate = await screen.findByTestId('ack-gate');
    expect(gate).toHaveTextContent('Updated notice text');
    expect(screen.getByTestId('ack-message')).toHaveTextContent('The notice changed');
    expect(screen.getByLabelText('Question')).toBeDisabled();
  });

  it('428 on chat re-gates and keeps the question', async () => {
    let chatCalls = 0;
    server.use(
      ...createSpecHandlers({
        getAcknowledgement: () =>
          HttpResponse.json(acknowledgementState(chatCalls === 0, CHAT_DISCLAIMER_VERSION, CHAT_DISCLAIMER)),
        postChat: () => {
          chatCalls += 1;
          return HttpResponse.json(problemForOperation('postChat', 428), { status: 428 });
        },
      }),
    );
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => expect(screen.getByLabelText('Question')).toBeEnabled());
    await user.type(screen.getByLabelText('Question'), 'What is first-degree murder in Michigan?');
    await user.click(screen.getByRole('button', { name: /^ask$/i }));

    await screen.findByTestId('ack-gate');
    expect(screen.getByLabelText('Question')).toHaveValue('What is first-degree murder in Michigan?');
    expect(screen.queryByTestId('error')).not.toBeInTheDocument();
    expect(screen.getByTestId('ack-message')).toHaveTextContent('Please acknowledge the notice');
  });

  it('GET /acknowledgement failure shows error with retry', async () => {
    let calls = 0;
    server.use(
      ...createSpecHandlers({
        getAcknowledgement: () => {
          calls += 1;
          return calls === 1
            ? HttpResponse.json(problemForOperation('getAcknowledgement', 503), { status: 503 })
            : HttpResponse.json(acknowledgementState(false, CHAT_DISCLAIMER_VERSION, CHAT_DISCLAIMER));
        },
      }),
    );
    const user = userEvent.setup();
    render(<App />);
    const error = await screen.findByTestId('ack-error');
    expect(within(error).getByRole('button', { name: 'Retry' })).toBeEnabled();
    await user.click(within(error).getByRole('button', { name: 'Retry' }));
    await screen.findByTestId('ack-gate');
  });
});

describe('disclaimer contract validation', () => {
  it.each([
    { label: 'missing', disclaimer: undefined },
    { label: 'empty', disclaimer: '' },
    { label: 'non-string', disclaimer: 42 },
  ])('rejects an answered response with a $label disclaimer', ({ disclaimer }) => {
    const response = { ...groundedAnswer, disclaimer } as unknown as ChatResponse;
    expect(() => validateChatResponse(response)).toThrow('Chat response is missing its disclaimer');
  });

  it('rejects an answered response missing disclaimer_version', () => {
    const response = { ...groundedAnswer, disclaimer_version: undefined } as unknown as ChatResponse;
    expect(() => validateChatResponse(response)).toThrow('Chat response is missing its disclaimer_version');
  });

  it('rejects a refusal without a disclaimer', () => {
    const response = { ...noCitedPathRefusal, disclaimer: undefined } as unknown as ChatResponse;
    expect(() => validateChatResponse(response)).toThrow('Chat response is missing its disclaimer');
  });

  it('shows the error state when a refusal omits its disclaimer', async () => {
    server.use(
      ...createSpecHandlers({
        postChat: () => HttpResponse.json({ ...noCitedPathRefusal, disclaimer: undefined }),
      }),
    );

    await ask('refusal without a disclaimer');
    const error = await screen.findByTestId('error');
    expect(error).toHaveTextContent('Chat response is missing its disclaimer');
    expect(screen.queryByTestId('refusal')).not.toBeInTheDocument();
  });
});

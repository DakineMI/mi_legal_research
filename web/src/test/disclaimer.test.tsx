import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import App from '../App';
import type { ChatResponse } from '../api/client';
import { validateChatResponse } from '../api/contract';
import { DISCLAIMER_ACK_KEY, DISCLAIMER_NOTICE } from '../api/disclaimer';
import { createSpecHandlers } from '../api/fixtures/handlers';
import { fixtureKeywords } from '../api/fixtures/keywords';
import { CHAT_DISCLAIMER, groundedAnswer, noCitedPathRefusal } from '../api/fixtures/responses';
import { server } from '../api/fixtures/server';
import { ask } from './fixtures';

describe('persistent notice', () => {
  it('renders the notice once as a labelled region', () => {
    render(<App />);

    const banner = screen.getByRole('region', { name: 'Legal information notice' });
    expect(banner).toHaveTextContent(DISCLAIMER_NOTICE);
    expect(screen.getAllByText(DISCLAIMER_NOTICE)).toHaveLength(1);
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

describe('acknowledgement gate', () => {
  it('blocks the ask controls until acknowledged, then focuses the input', async () => {
    const user = userEvent.setup();
    render(<App />);

    const input = screen.getByLabelText('Question');
    const askButton = screen.getByRole('button', { name: /^ask$/i });
    const examples = within(screen.getByTestId('empty-state')).getAllByRole('button');
    const ackButton = screen.getByRole('button', { name: /^i understand$/i });

    expect(input).toBeDisabled();
    expect(askButton).toBeDisabled();
    expect(examples).toHaveLength(3);
    for (const example of examples) {
      expect(example).toBeDisabled();
    }

    // The gate is not modal and does not trap focus; the ack button is the
    // first focusable control.
    await user.tab();
    expect(ackButton).toHaveFocus();

    await user.click(ackButton);
    expect(input).toBeEnabled();
    expect(input).toHaveFocus();
    expect(askButton).toBeEnabled();
    expect(screen.queryByTestId('ack-gate')).not.toBeInTheDocument();
    expect(window.localStorage.getItem(DISCLAIMER_ACK_KEY)).toBe('true');
  });

  it('persists acknowledgement across reloads', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /^i understand$/i }));
    cleanup();

    render(<App />);
    expect(screen.getByLabelText('Question')).toBeEnabled();
    expect(screen.queryByTestId('ack-gate')).not.toBeInTheDocument();
  });

  it('still unblocks the session when localStorage is unavailable', async () => {
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /^i understand$/i }));
    expect(screen.getByLabelText('Question')).toBeEnabled();
  });
});

describe('disclaimer contract validation', () => {
  it.each([
    { label: 'missing', disclaimer: undefined },
    { label: 'empty', disclaimer: '' },
    { label: 'non-string', disclaimer: 42 },
  ])('rejects an answered response with a $label disclaimer', ({ disclaimer }) => {
    const response = { ...groundedAnswer, disclaimer } as unknown as ChatResponse;
    expect(() => validateChatResponse(response)).toThrow(
      'Chat response is missing its disclaimer',
    );
  });

  it('rejects a refusal without a disclaimer', () => {
    const response = { ...noCitedPathRefusal, disclaimer: undefined } as unknown as ChatResponse;
    expect(() => validateChatResponse(response)).toThrow(
      'Chat response is missing its disclaimer',
    );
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

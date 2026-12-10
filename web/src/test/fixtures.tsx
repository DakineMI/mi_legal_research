import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import type { ApiClient } from '../api/client';
import { setAcknowledgementState } from '../api/fixtures/handlers';
import { CHAT_DISCLAIMER, CHAT_DISCLAIMER_VERSION } from '../api/fixtures/responses';

/**
 * Render the app with the server acknowledgement already accepted, which is the
 * state most tests need. Gate-specific tests render `<App />` directly.
 */
export function renderApp(client?: ApiClient) {
  setAcknowledgementState({
    disclaimer: CHAT_DISCLAIMER,
    version: CHAT_DISCLAIMER_VERSION,
    acknowledged: true,
    acknowledgedAt: '2026-12-09T12:00:00Z',
  });
  return render(<App client={client} />);
}

/** Render, ask a question from an acknowledged state, and return the user. */
export async function ask(question: string) {
  const user = userEvent.setup();
  renderApp();
  await screen.findByLabelText('Question');
  await user.type(screen.getByLabelText('Question'), question);
  await user.click(screen.getByRole('button', { name: /^ask$/i }));
  return user;
}

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import type { ApiClient } from '../api/client';
import { storeDisclaimerAcknowledgement } from '../api/disclaimer';

/**
 * Render the app with the one-time notice already acknowledged, which is the
 * state most tests need. Gate-specific tests render `<App />` directly.
 */
export function renderApp(client?: ApiClient) {
  storeDisclaimerAcknowledgement();
  return render(<App client={client} />);
}

/** Render, acknowledge the notice, ask a question, and return the user. */
export async function ask(question: string) {
  const user = userEvent.setup();
  renderApp();
  await user.type(screen.getByLabelText('Question'), question);
  await user.click(screen.getByRole('button', { name: /^ask$/i }));
  return user;
}

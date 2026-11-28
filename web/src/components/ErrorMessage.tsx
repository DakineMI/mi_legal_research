import {
  ApiProblemError,
  ChatTimeoutError,
  ContractViolationError,
  type ChatFailure,
} from '../api/errors';

export function ErrorMessage({ failure }: { failure: ChatFailure }) {
  let title = 'Conversation error';
  let message = 'The request could not be completed.';

  if (failure instanceof ApiProblemError) {
    const { status } = failure.problem;
    if (status === 429 || failure.problem.code === 'rate_limited') {
      title = 'Please try again';
      message = 'Too many requests. Please wait a moment and try again.';
    } else {
      title = failure.problem.title || 'Conversation error';
      message = failure.problem.detail ?? 'The request could not be completed.';
    }
  } else if (failure instanceof ChatTimeoutError) {
    title = 'Request timed out';
    message = 'The chat service did not respond within 30 seconds. Please try again.';
  } else if (failure instanceof ContractViolationError) {
    title = 'Invalid response';
    message = failure.message;
  } else {
    title = 'Unexpected response';
    message = 'The chat response did not match the API contract. Please try again.';
  }

  return (
    <div className="error" role="alert" tabIndex={0} data-testid="error">
      <h3>{title}</h3>
      <p>{message}</p>
    </div>
  );
}

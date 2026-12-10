import {
  ApiProblemError,
  ChatTimeoutError,
  ContractViolationError,
  isRetryableFailure,
  NetworkError,
  type ChatFailure,
} from '../api/errors';

export function ErrorMessage({
  failure,
  onRetry,
  retryDisabled = false,
}: {
  failure: ChatFailure;
  onRetry?: () => void;
  retryDisabled?: boolean;
}) {
  let title = 'Conversation error';
  let message = 'The request could not be completed.';

  if (failure instanceof NetworkError) {
    title = 'Connection problem';
    message = failure.message;
  } else if (failure instanceof ApiProblemError) {
    const { status, code } = failure.problem;
    if (status === 429 || code === 'rate_limited') {
      title = 'Please try again';
      message = 'Too many requests. Please wait a moment and try again.';
    } else if (status === 504 || code === 'answer_timeout') {
      title = 'Answer timed out';
      message = 'The answer took too long. Please try again.';
    } else if (status === 503 || code === 'store_unavailable') {
      title = 'Store unavailable';
      message = failure.problem.detail ?? 'The legal graph store is not available. Please try again.';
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
      <p data-testid="error-message">{message}</p>
      {isRetryableFailure(failure) && onRetry ? (
        <button type="button" className="retry" onClick={onRetry} disabled={retryDisabled}>
          {retryDisabled ? 'Retrying…' : 'Retry'}
        </button>
      ) : null}
    </div>
  );
}

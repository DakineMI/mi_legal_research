import type { components } from './generated/openapi';

export type Problem = components['schemas']['Problem'];

function codeForStatus(status: number): Problem['code'] {
  switch (status) {
    case 400:
      return 'validation_error';
    case 404:
      return 'not_found';
    case 409:
      return 'disclaimer_version_stale';
    case 428:
      return 'acknowledgement_required';
    case 429:
      return 'rate_limited';
    case 503:
      return 'store_unavailable';
    case 504:
      return 'answer_timeout';
    default:
      return 'internal_error';
  }
}

export function problemForStatus(status: number, statusText = ''): Problem {
  return {
    type: 'about:blank',
    title: statusText || 'Request failed',
    status,
    code: codeForStatus(status),
  };
}

export class ApiProblemError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiProblemError';
    this.problem = problem;
  }
}

export class ChatTimeoutError extends Error {
  readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`Chat request timed out after ${timeoutMs} ms`);
    this.name = 'ChatTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export class NetworkError extends Error {
  constructor() {
    super("Can't reach the chat service. Check your connection and try again.");
    this.name = 'NetworkError';
  }
}

export function isAcknowledgementRequired(failure: unknown): failure is ApiProblemError {
  return (
    failure instanceof ApiProblemError &&
    (failure.problem.status === 428 || failure.problem.code === 'acknowledgement_required')
  );
}

export function isDisclaimerVersionStale(failure: unknown): failure is ApiProblemError {
  return (
    failure instanceof ApiProblemError &&
    (failure.problem.status === 409 || failure.problem.code === 'disclaimer_version_stale')
  );
}

export function isRetryableFailure(failure: ChatFailure): boolean {
  if (failure instanceof ApiProblemError) {
    const { status, code } = failure.problem;
    return (
      status === 429 ||
      status === 503 ||
      status === 504 ||
      code === 'rate_limited' ||
      code === 'store_unavailable' ||
      code === 'answer_timeout'
    );
  }
  return failure instanceof ChatTimeoutError || failure instanceof NetworkError;
}

export class ContractViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContractViolationError';
  }
}

export class UnexpectedChatError extends Error {
  constructor() {
    super('An unexpected chat failure occurred');
    this.name = 'UnexpectedChatError';
  }
}

export type ChatFailure =
  | ApiProblemError
  | ChatTimeoutError
  | NetworkError
  | ContractViolationError
  | UnexpectedChatError;

export function isChatFailure(value: unknown): value is ChatFailure {
  return (
    value instanceof ApiProblemError ||
    value instanceof ChatTimeoutError ||
    value instanceof NetworkError ||
    value instanceof ContractViolationError ||
    value instanceof UnexpectedChatError
  );
}

import type { components } from './generated/openapi';

export type Problem = components['schemas']['Problem'];

function codeForStatus(status: number): Problem['code'] {
  switch (status) {
    case 400:
      return 'validation_error';
    case 404:
      return 'not_found';
    case 429:
      return 'rate_limited';
    case 503:
      return 'store_unavailable';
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
  | ContractViolationError
  | UnexpectedChatError;

export function isChatFailure(value: unknown): value is ChatFailure {
  return (
    value instanceof ApiProblemError ||
    value instanceof ChatTimeoutError ||
    value instanceof ContractViolationError ||
    value instanceof UnexpectedChatError
  );
}

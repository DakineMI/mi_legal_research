import type { components } from './generated/openapi';
import { validateChatResponse } from './contract';
import {
  ApiProblemError,
  ChatTimeoutError,
  NetworkError,
  problemForStatus,
  type Problem,
} from './errors';

type Schemas = components['schemas'];

export type ChatRequest = Schemas['ChatRequest'];
export type ChatResponse = Schemas['ChatResponse'];
export type Node = Schemas['Node'];
export type NodePath = Schemas['NodePath'];
export type Acknowledgement = Schemas['Acknowledgement'];
export type AcknowledgementRequest = Schemas['AcknowledgementRequest'];

export const CHAT_TIMEOUT_MS = 30_000;
const DEFAULT_BASE_URL = '/api/v1';
const configuredBaseUrl = import.meta.env.VITE_API_BASE?.replace(/\/+$/, '') || DEFAULT_BASE_URL;
// jsdom's AbortSignal is rejected by MSW's patched Request in Vitest; injected
// fetch implementations still receive the signal so the timeout remains testable.
const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

export interface ApiClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export interface ApiClient {
  postChat(question: string, conversationId?: string): Promise<ChatResponse>;
  getAcknowledgement(): Promise<Acknowledgement>;
  putAcknowledgement(disclaimerVersion: string): Promise<Acknowledgement>;
  getNode(id: string): Promise<Node>;
  getNodePath(id: string): Promise<NodePath>;
}

async function readProblem(response: Response): Promise<Problem> {
  try {
    const body = (await response.json()) as Problem;
    if (body && typeof body.type === 'string' && typeof body.title === 'string' && typeof body.status === 'number') {
      return body;
    }
  } catch {
    // Fall through to a contract-shaped problem for non-JSON error bodies.
  }
  return problemForStatus(response.status, response.statusText);
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const baseUrl = (options.baseUrl ?? configuredBaseUrl).replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? CHAT_TIMEOUT_MS;
  // Resolve fetch at call time so MSW's patched global is used in tests.
  const fetchImpl: typeof fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const origin = typeof location === 'undefined' ? 'http://localhost' : location.origin;
  const isAbsolute = /^https?:\/\//i.test(baseUrl);

  function url(path: string): string {
    return isAbsolute ? `${baseUrl}${path}` : `${origin}${baseUrl}${path}`;
  }

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetchImpl(url(path), init);
    if (!response.ok) {
      throw new ApiProblemError(await readProblem(response));
    }
    return (await response.json()) as T;
  }

  return {
    async postChat(question, conversationId) {
      const body: ChatRequest = { question };
      if (conversationId !== undefined) {
        body.conversation_id = conversationId;
      }

      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      try {
        const response = await request<ChatResponse>('/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: options.fetch || !isJsdom ? controller.signal : undefined,
        });
        return validateChatResponse(response);
      } catch (error) {
        if (timedOut) {
          throw new ChatTimeoutError(timeoutMs);
        }
        if (error instanceof TypeError) {
          throw new NetworkError();
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },

    getAcknowledgement() {
      return request<Acknowledgement>('/acknowledgement');
    },

    putAcknowledgement(disclaimerVersion) {
      const body: AcknowledgementRequest = { disclaimer_version: disclaimerVersion };
      return request<Acknowledgement>('/acknowledgement', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    },

    getNode(id) {
      return request<Node>(`/nodes/${encodeURIComponent(id)}`);
    },

    getNodePath(id) {
      return request<NodePath>(`/nodes/${encodeURIComponent(id)}/path`);
    },
  };
}

export const api = createApiClient();

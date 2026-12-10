import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { resetAcknowledgementState } from '../api/fixtures/handlers';
import { server } from '../api/fixtures/server';

/**
 * Node 22 defines a `localStorage` getter that returns undefined without the
 * experimental webstorage flag. Vitest's jsdom global cannot replace it, so
 * install a small in-memory Storage to keep the environment stable.
 */
function createMemoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key: string) => items.get(key) ?? null,
    key: (index: number) => [...items.keys()][index] ?? null,
    removeItem: (key: string) => {
      items.delete(key);
    },
    setItem: (key: string, value: string) => {
      items.set(key, String(value));
    },
  };
}

if (!window.localStorage) {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: createMemoryStorage(),
  });
}

const originalConsoleError = console.error;
let consoleErrors: string[] = [];

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));

beforeEach(() => {
  if (window.localStorage) {
    window.localStorage.clear();
  }
  resetAcknowledgementState();
  consoleErrors = [];
  console.error = (...args: unknown[]) => {
    consoleErrors.push(args.map((value) => String(value)).join(' '));
  };
});

afterEach(() => {
  console.error = originalConsoleError;
  cleanup();
  server.resetHandlers();
  resetAcknowledgementState();
  expect(consoleErrors).toEqual([]);
});

afterAll(() => server.close());

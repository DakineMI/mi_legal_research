import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest';
import { server } from '../api/fixtures/server';

const originalConsoleError = console.error;
let consoleErrors: string[] = [];

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));

beforeEach(() => {
  consoleErrors = [];
  console.error = (...args: unknown[]) => {
    consoleErrors.push(args.map((value) => String(value)).join(' '));
  };
});

afterEach(() => {
  console.error = originalConsoleError;
  cleanup();
  server.resetHandlers();
  expect(consoleErrors).toEqual([]);
});

afterAll(() => server.close());

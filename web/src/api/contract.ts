import type { components } from './generated/openapi';
import { ContractViolationError } from './errors';

type ChatResponse = components['schemas']['ChatResponse'];

export const MARKER_PATTERN = /\[(\d+)\]/g;

export function extractMarkers(answerText: string): number[] {
  return Array.from(answerText.matchAll(MARKER_PATTERN), (match) => Number(match[1]));
}

/**
 * A 200 response is still an error state when it breaks the published contract.
 * Refusals are normal outcomes and are returned unchanged.
 *
 * @throws {ContractViolationError} When the response omits the required
 *   disclaimer or disclaimer_version, has an unknown status, has no citations,
 *   or when citation markers and answer_text disagree in either direction.
 */
export function validateChatResponse(response: ChatResponse): ChatResponse {
  if (typeof response.disclaimer !== 'string' || response.disclaimer.trim() === '') {
    throw new ContractViolationError('Chat response is missing its disclaimer');
  }
  if (
    typeof (response as { disclaimer_version?: unknown }).disclaimer_version !== 'string' ||
    (response as { disclaimer_version: string }).disclaimer_version.trim() === ''
  ) {
    throw new ContractViolationError('Chat response is missing its disclaimer_version');
  }

  if (response.status === 'refused') {
    return response;
  }

  if (response.status !== 'answered') {
    throw new ContractViolationError('Chat response has an unknown status');
  }

  if (response.citations.length === 0) {
    throw new ContractViolationError('Answered response has no citations');
  }

  const citedMarkers = new Set(response.citations.map((citation) => citation.marker));
  const markers = extractMarkers(response.answer_text);
  const unmatched = markers.filter((marker) => !citedMarkers.has(marker));
  if (unmatched.length > 0) {
    throw new ContractViolationError(`Answer marker [${unmatched[0]}] has no citation`);
  }

  const markerSet = new Set(markers);
  const missingMarker = response.citations.find((citation) => !markerSet.has(citation.marker));
  if (missingMarker) {
    throw new ContractViolationError(`Citation [${missingMarker.marker}] has no marker in answer text`);
  }

  return response;
}

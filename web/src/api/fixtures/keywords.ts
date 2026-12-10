/** Keyword scenarios layered onto the spec-derived MSW handlers. */
export const fixtureKeywords = {
  answered: 'first-degree murder',
  noCitedPath: 'uncited question',
  outOfScope: 'weather question',
  unusualRefusal: 'unusual refusal',
  validation: 'validation error',
  notFound: 'unknown id',
  rateLimited: 'rate limited',
  internal: 'server error',
  unavailable: 'store unavailable',
  answerTimeout: 'answer timeout',
  networkFailure: 'network failure',
  slowAnswer: 'slow answer',
  emptyCitations: 'empty citations',
  missingMarker: 'missing marker',
  missingDisclaimer: 'missing disclaimer',
} as const;

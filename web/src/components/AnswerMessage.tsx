import type { ReactNode } from 'react';
import type { components } from '../api/generated/openapi';
import { CitationBreadcrumb } from './CitationBreadcrumb';

type AnsweredResponse = components['schemas']['AnsweredResponse'];

export function AnswerMessage({ answer }: { answer: AnsweredResponse }) {
  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const match of answer.answer_text.matchAll(/\[(\d+)\]/g)) {
    const start = match.index ?? 0;
    parts.push(answer.answer_text.slice(cursor, start));
    const marker = Number(match[1]);
    const hasCitation = answer.citations.some((citation) => citation.marker === marker);
    parts.push(
      hasCitation ? (
        <a key={`marker-${start}`} href={`#citation-${marker}`} aria-label={`Citation ${marker}`}>
          [{marker}]
        </a>
      ) : (
        <span key={`marker-${start}`}>[{marker}]</span>
      ),
    );
    cursor = start + match[0].length;
  }

  parts.push(answer.answer_text.slice(cursor));

  return (
    <div className="answer" data-testid="answer">
      <p data-testid="answer-text">{parts}</p>
      <ol className="citations" aria-label="Citations">
        {answer.citations.map((citation) => (
          <CitationBreadcrumb key={citation.marker} citation={citation} />
        ))}
      </ol>
    </div>
  );
}

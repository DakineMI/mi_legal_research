import { useEffect, useState, type ReactNode } from 'react';
import type { components } from '../api/generated/openapi';
import { useApi } from '../api/context';
import { CitationBreadcrumb } from './CitationBreadcrumb';
import { SourceSection } from './SourceSection';

type AnsweredResponse = components['schemas']['AnsweredResponse'];
type Node = components['schemas']['Node'];

export function AnswerMessage({ answer }: { answer: AnsweredResponse }) {
  const api = useApi();
  const [nodes, setNodes] = useState<Record<string, Node>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    // One GET /nodes/{id} per crumb, including repeated crumbs across citations.
    for (const citation of answer.citations) {
      for (const crumb of citation.path) {
        api
          .getNode(crumb.id)
          .then((node) => {
            if (active) {
              setNodes((previous) => ({ ...previous, [node.id]: node }));
            }
          })
          .catch(() => {
            // Breadcrumbs keep the path data even if node details are unavailable.
          });
      }
    }

    return () => {
      active = false;
    };
  }, [api, answer.citations]);

  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const match of answer.answer_text.matchAll(/\[(\d+)\]/g)) {
    const start = match.index ?? 0;
    parts.push(answer.answer_text.slice(cursor, start));
    const marker = Number(match[1]);
    const citation = answer.citations.find((candidate) => candidate.marker === marker);
    parts.push(
      citation ? (
        <a
          key={`marker-${start}`}
          href={`#citation-${marker}`}
          aria-label={`Citation ${marker}`}
          onClick={() => setSelectedId(citation.node_id)}
        >
          [{marker}]
        </a>
      ) : (
        <span key={`marker-${start}`}>[{marker}]</span>
      ),
    );
    cursor = start + match[0].length;
  }

  parts.push(answer.answer_text.slice(cursor));

  const selectedNode = selectedId === null ? undefined : nodes[selectedId];

  return (
    <div className="answer" data-testid="answer">
      <p data-testid="answer-text">{parts}</p>
      <ol className="citations" aria-label="Citations">
        {answer.citations.map((citation) => (
          <CitationBreadcrumb
            key={citation.marker}
            citation={citation}
            nodes={nodes}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
        ))}
      </ol>
      <SourceSection node={selectedNode} loading={selectedId !== null && !selectedNode} />
      <p className="disclaimer" role="note" data-testid="disclaimer">
        {answer.disclaimer}
      </p>
    </div>
  );
}

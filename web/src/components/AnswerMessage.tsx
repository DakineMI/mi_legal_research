import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { components } from '../api/generated/openapi';
import { useApi } from '../api/context';
import { CitationBreadcrumb } from './CitationBreadcrumb';
import { SourceSection } from './SourceSection';

type AnsweredResponse = components['schemas']['AnsweredResponse'];
type Node = components['schemas']['Node'];

export function AnswerMessage({ answer }: { answer: AnsweredResponse }) {
  const api = useApi();
  const [nodes, setNodes] = useState<Record<string, Node>>({});
  const [loadErrors, setLoadErrors] = useState<Record<string, true>>({});
  const [loadingIds, setLoadingIds] = useState<Record<string, true>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const loadNode = useCallback(
    (id: string) => {
      setLoadingIds((previous) => ({ ...previous, [id]: true }));
      setLoadErrors((previous) => {
        if (!previous[id]) return previous;
        const next = { ...previous };
        delete next[id];
        return next;
      });
      return api
        .getNode(id)
        .then((node) => {
          setNodes((previous) => ({ ...previous, [node.id]: node }));
        })
        .catch(() => {
          setLoadErrors((previous) => ({ ...previous, [id]: true }));
        })
        .finally(() => {
          setLoadingIds((previous) => {
            if (!previous[id]) return previous;
            const next = { ...previous };
            delete next[id];
            return next;
          });
        });
    },
    [api],
  );

  useEffect(() => {
    let active = true;
    const seen = new Set<string>();
    for (const citation of answer.citations) {
      for (const crumb of citation.path) {
        if (seen.has(crumb.id)) continue;
        seen.add(crumb.id);
        setLoadingIds((previous) => (previous[crumb.id] ? previous : { ...previous, [crumb.id]: true }));
        void api
          .getNode(crumb.id)
          .then((node) => {
            if (!active) return;
            setNodes((previous) => ({ ...previous, [node.id]: node }));
          })
          .catch(() => {
            if (!active) return;
            setLoadErrors((previous) => ({ ...previous, [crumb.id]: true }));
          })
          .finally(() => {
            if (!active) return;
            setLoadingIds((previous) => {
              if (!previous[crumb.id]) return previous;
              const next = { ...previous };
              delete next[crumb.id];
              return next;
            });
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
  const selectedError = selectedId !== null && loadErrors[selectedId] === true && !selectedNode;
  const selectedLoading = selectedId !== null && loadingIds[selectedId] === true && !selectedNode;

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
      <SourceSection
        node={selectedNode}
        loading={selectedLoading}
        error={selectedError}
        onRetry={selectedId && selectedError ? () => void loadNode(selectedId) : undefined}
        retryDisabled={selectedLoading}
      />
      <p className="disclaimer" role="note" data-testid="disclaimer">
        {answer.disclaimer}
      </p>
    </div>
  );
}

import { useEffect, useState } from 'react';
import type { components } from '../api/generated/openapi';
import { useApi } from '../api/context';

type Citation = components['schemas']['Citation'];
type Node = components['schemas']['Node'];

/**
 * The citation path from /chat is root-to-leaf. Each crumb is resolved through
 * GET /nodes/{id}; the leaf's version_tag comes from that node response.
 */
export function CitationBreadcrumb({ citation }: { citation: Citation }) {
  const api = useApi();
  const [nodes, setNodes] = useState<Record<string, Node>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    for (const crumb of citation.path) {
      api
        .getNode(crumb.id)
        .then((node) => {
          if (active) {
            setNodes((previous) => ({ ...previous, [node.id]: node }));
          }
        })
        .catch(() => {
          // The path data is still usable if node details are unavailable.
        });
    }

    return () => {
      active = false;
    };
  }, [api, citation.path]);

  const selected = selectedId === null ? undefined : nodes[selectedId];

  return (
    <li id={`citation-${citation.marker}`} className="citation" tabIndex={-1}>
      <p className="citation-heading">
        <strong>Citation {citation.marker}</strong> · {citation.cite_key}
      </p>
      <nav aria-label={`Citation ${citation.marker} root-to-leaf path`}>
        <ol className="breadcrumbs">
          {citation.path.map((crumb, index) => {
            const leaf = index === citation.path.length - 1;
            const node = nodes[crumb.id];
            const label = node?.title || crumb.title || crumb.cite_key;
            return (
              <li key={`${crumb.id}-${index}`}>
                <button
                  type="button"
                  className="crumb"
                  aria-pressed={selectedId === crumb.id}
                  onClick={() => setSelectedId(crumb.id)}
                >
                  {label}
                </button>
                {leaf && node?.version_tag ? (
                  <span className="version" data-testid={`version-tag-${citation.marker}`}>
                    Version {node.version_tag}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </nav>
      {selected ? (
        <p className="node-detail" data-testid={`node-detail-${citation.marker}`}>
          {selected.cite_key} · {selected.kind} · {selected.corpus_id}
        </p>
      ) : null}
    </li>
  );
}

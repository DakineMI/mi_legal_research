import type { components } from '../api/generated/openapi';

type Citation = components['schemas']['Citation'];
type PathNode = components['schemas']['PathNode'];

/**
 * The citation path from /chat is root-to-leaf. AnswerMessage fetches each
 * crumb through GET /nodes/{id}; this component renders the crumbs and lets
 * any of them select the shared source-section panel.
 */
export function CitationBreadcrumb({
  citation,
  selectedId,
  onSelect,
  nodes,
}: {
  citation: Citation;
  selectedId: string | null;
  onSelect: (id: string) => void;
  nodes: Record<string, components['schemas']['Node']>;
}) {
  return (
    <li id={`citation-${citation.marker}`} className="citation" tabIndex={-1}>
      <button
        type="button"
        className="citation-heading"
        aria-pressed={selectedId === citation.node_id}
        onClick={() => onSelect(citation.node_id)}
      >
        <strong>Citation {citation.marker}</strong> · {citation.cite_key}
      </button>
      <nav aria-label={`Citation ${citation.marker} root-to-leaf path`}>
        <ol className="breadcrumbs">
          {citation.path.map((crumb: PathNode, index) => {
            const leaf = index === citation.path.length - 1;
            const node = nodes[crumb.id];
            const label = node?.title || crumb.title || crumb.cite_key;
            return (
              <li key={`${crumb.id}-${index}`}>
                <button
                  type="button"
                  className="crumb"
                  aria-pressed={selectedId === crumb.id}
                  onClick={() => onSelect(crumb.id)}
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
    </li>
  );
}

import type { components } from '../api/generated/openapi';

type Node = components['schemas']['Node'];

export function SourceSection({
  node,
  loading = false,
  error = false,
  onRetry,
  retryDisabled = false,
}: {
  node?: Node;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  retryDisabled?: boolean;
}) {
  return (
    <section
      className="source-section"
      role="region"
      aria-label="Source section"
      tabIndex={0}
      data-testid="source-section"
    >
      <h3>Source section</h3>
      {node ? (
        <>
          <dl className="source-fields">
            <dt>Cite key</dt>
            <dd data-testid="section-cite-key">{node.cite_key}</dd>
            <dt>Title</dt>
            <dd data-testid="section-title">{node.title}</dd>
            <dt>Kind</dt>
            <dd data-testid="section-kind">{node.kind}</dd>
            <dt>Version tag</dt>
            <dd data-testid="section-version">{node.version_tag ?? 'None'}</dd>
          </dl>
          <p className="section-text" data-testid="section-text">
            {node.text ?? 'No text available for this node.'}
          </p>
        </>
      ) : error ? (
        <div role="alert" data-testid="source-error">
          <p>Could not load this source section.</p>
          {onRetry ? (
            <button type="button" className="retry" onClick={onRetry} disabled={retryDisabled}>
              {retryDisabled ? 'Retrying…' : 'Retry'}
            </button>
          ) : null}
        </div>
      ) : (
        <p>{loading ? 'Loading source section…' : 'Select a citation or crumb to see its source section.'}</p>
      )}
    </section>
  );
}

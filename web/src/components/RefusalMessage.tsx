import type { components } from '../api/generated/openapi';

type RefusedResponse = components['schemas']['RefusedResponse'];

const reasonLabels: Record<RefusedResponse['reason'], string> = {
  no_cited_path: 'No cited path',
  out_of_scope: 'Out of scope',
};

export function RefusalMessage({ refusal }: { refusal: RefusedResponse }) {
  return (
    <div className="refusal" role="status" tabIndex={0} data-testid="refusal">
      <h3>Not answered — {reasonLabels[refusal.reason]}</h3>
      <p>{refusal.message}</p>
      <p className="reason">
        Reason: <code>{refusal.reason}</code>
      </p>
    </div>
  );
}

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Acknowledgement, ApiClient, ChatResponse } from './api/client';
import { ApiProvider, useApi } from './api/context';
import { DISCLAIMER_NOTICE } from './api/disclaimer';
import {
  isAcknowledgementRequired,
  isChatFailure,
  isDisclaimerVersionStale,
  NetworkError,
  UnexpectedChatError,
  type ChatFailure,
} from './api/errors';
import { AnswerMessage } from './components/AnswerMessage';
import { ErrorMessage } from './components/ErrorMessage';
import { RefusalMessage } from './components/RefusalMessage';

interface Turn {
  id: number;
  question: string;
  outcome?: ChatResponse | ChatFailure;
}

const examples = [
  'What is first-degree murder in Michigan?',
  'What does Michigan law say about summary disposition in a civil case?',
  'Is a landlord required to return a security deposit in Michigan?',
];

function Outcome({
  turn,
  onRetry,
  retryDisabled,
}: {
  turn: Turn;
  onRetry: (turn: Turn) => void;
  retryDisabled: boolean;
}) {
  if (!turn.outcome) {
    return (
      <p className="pending" role="status">
        Asking…
      </p>
    );
  }
  if (isChatFailure(turn.outcome)) {
    return <ErrorMessage failure={turn.outcome} onRetry={() => onRetry(turn)} retryDisabled={retryDisabled} />;
  }
  if (turn.outcome.status === 'answered') {
    return <AnswerMessage answer={turn.outcome} />;
  }
  return <RefusalMessage refusal={turn.outcome} />;
}

function ChatScreen() {
  const api = useApi();
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState(false);
  const [ack, setAck] = useState<Acknowledgement | null>(null);
  const [ackLoading, setAckLoading] = useState(true);
  const [ackError, setAckError] = useState<ChatFailure | null>(null);
  const [ackSubmitting, setAckSubmitting] = useState(false);
  const [ackMessage, setAckMessage] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const nextId = useRef(1);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusInputAfterAck = useRef(false);

  const acknowledged = ack?.acknowledged === true;
  const inputDisabled = !acknowledged || ackLoading || ackError !== null;

  useEffect(() => {
    void loadAcknowledgement();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  useEffect(() => {
    if (acknowledged && focusInputAfterAck.current) {
      focusInputAfterAck.current = false;
      inputRef.current?.focus();
    }
  }, [acknowledged]);

  async function loadAcknowledgement() {
    setAckLoading(true);
    setAckError(null);
    try {
      const next = await api.getAcknowledgement();
      setAck(next);
    } catch (error) {
      setAckError(normalizeFailure(error));
    } finally {
      setAckLoading(false);
    }
  }

  function normalizeFailure(error: unknown): ChatFailure {
    if (isChatFailure(error)) return error;
    if (error instanceof TypeError) return new NetworkError();
    return new UnexpectedChatError();
  }

  async function acknowledgeNotice() {
    if (!ack || ackSubmitting) return;
    setAckSubmitting(true);
    setAckMessage(null);
    try {
      const next = await api.putAcknowledgement(ack.disclaimer_version);
      setAck(next);
      setAckError(null);
      focusInputAfterAck.current = true;
    } catch (error) {
      if (isDisclaimerVersionStale(error)) {
        try {
          const fresh = await api.getAcknowledgement();
          setAck(fresh);
          setAckMessage('The notice changed. Please review the updated notice and try again.');
          setAckError(null);
        } catch (readError) {
          setAckError(normalizeFailure(readError));
        }
      } else {
        setAckError(normalizeFailure(error));
      }
    } finally {
      setAckSubmitting(false);
    }
  }

  async function refreshGateForAckRequired() {
    try {
      const fresh = await api.getAcknowledgement();
      setAck(fresh);
      setAckError(null);
      setAckMessage('Please acknowledge the notice before asking a question.');
    } catch (error) {
      setAckError(normalizeFailure(error));
    }
  }

  async function send(asked: string, id: number) {
    setPending(true);
    try {
      const outcome = await api.postChat(asked);
      setTurns((previous) => previous.map((turn) => (turn.id === id ? { ...turn, outcome } : turn)));
    } catch (error) {
      if (isAcknowledgementRequired(error)) {
        // Keep the user's question so they can resubmit after accepting.
        setQuestion((current) => (current.trim() === '' ? asked : current));
        setTurns((previous) => previous.filter((turn) => turn.id !== id));
        await refreshGateForAckRequired();
      } else {
        const outcome = normalizeFailure(error);
        setTurns((previous) => previous.map((turn) => (turn.id === id ? { ...turn, outcome } : turn)));
      }
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const asked = question.trim();
    if (!asked || pending || inputDisabled) {
      return;
    }

    setQuestion('');
    const id = nextId.current++;
    setTurns((previous) => [...previous, { id, question: asked }]);
    void send(asked, id);
  }

  function fillExample(example: string) {
    setQuestion(example);
    inputRef.current?.focus();
  }

  return (
    <main className="app">
      <h1>Michigan Legal Chat</h1>
      <p className="intro">Ask a question about the ingested Michigan statutes and court rules.</p>

      <section
        className="notice-banner"
        role="region"
        aria-label="Legal information notice"
        data-testid="disclaimer-banner"
      >
        <p>{DISCLAIMER_NOTICE}</p>
      </section>

      {ackLoading ? (
        <p role="status" data-testid="ack-loading">
          Checking notice acknowledgement…
        </p>
      ) : null}

      {ackError ? (
        <section className="ack-error" aria-label="Acknowledgement error" data-testid="ack-error">
          <ErrorMessage
            failure={ackError}
            onRetry={() => void loadAcknowledgement()}
            retryDisabled={ackLoading}
          />
        </section>
      ) : null}

      {!ackLoading && !ackError && ack && !ack.acknowledged ? (
        <section className="ack-gate" aria-labelledby="ack-heading" data-testid="ack-gate">
          <h2 id="ack-heading">Before you ask</h2>
          <p data-testid="ack-disclaimer">{ack.disclaimer}</p>
          <p>Please read and acknowledge the notice above before asking a question.</p>
          {ackMessage ? (
            <p role="status" data-testid="ack-message">
              {ackMessage}
            </p>
          ) : null}
          <button type="button" onClick={() => void acknowledgeNotice()} disabled={ackSubmitting}>
            {ackSubmitting ? 'Saving…' : 'I understand'}
          </button>
        </section>
      ) : null}

      <form className="composer" onSubmit={handleSubmit}>
        <label htmlFor="question">Question</label>
        <input
          id="question"
          ref={inputRef}
          name="question"
          type="text"
          required
          maxLength={2000}
          value={question}
          disabled={inputDisabled}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="e.g. What is first-degree murder in Michigan?"
        />
        <button type="submit" disabled={inputDisabled || pending}>
          {pending ? 'Asking…' : 'Ask'}
        </button>
      </form>

      <section
        className="conversation"
        aria-label="Conversation"
        aria-live="polite"
        aria-busy={pending}
        tabIndex={0}
        data-testid="answer-region"
      >
        {turns.length === 0 ? (
          <div className="empty" data-testid="empty-state">
            <h2>Start with a cited question</h2>
            <p>
              Ask about Michigan statutes and court rules. This chat answers only with citations
              and refuses questions it cannot support.
            </p>
            <div className="examples" aria-label="Example questions">
              {examples.map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={inputDisabled}
                  onClick={() => fillExample(example)}
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn) => (
            <article key={turn.id} className="turn">
              <h2>Question</h2>
              <p className="asked">{turn.question}</p>
              <Outcome
                turn={turn}
                onRetry={(failed) => void send(failed.question, failed.id)}
                retryDisabled={pending}
              />
            </article>
          ))
        )}
      </section>
    </main>
  );
}

export function App({ client }: { client?: ApiClient }) {
  return (
    <ApiProvider client={client}>
      <ChatScreen />
    </ApiProvider>
  );
}

export default App;

import { useRef, useState, type FormEvent } from 'react';
import type { ApiClient, ChatResponse } from './api/client';
import { ApiProvider, useApi } from './api/context';
import { isChatFailure, NetworkError, UnexpectedChatError, type ChatFailure } from './api/errors';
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
  'uncited question',
  'weather question',
];

function Outcome({ turn, onRetry }: { turn: Turn; onRetry: (turn: Turn) => void }) {
  if (!turn.outcome) {
    return (
      <p className="pending" role="status">
        Asking…
      </p>
    );
  }
  if (isChatFailure(turn.outcome)) {
    return <ErrorMessage failure={turn.outcome} onRetry={() => onRetry(turn)} />;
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
  const [turns, setTurns] = useState<Turn[]>([]);
  const nextId = useRef(1);
  const inputRef = useRef<HTMLInputElement>(null);

  async function send(asked: string, id: number) {
    setPending(true);
    try {
      const outcome = await api.postChat(asked);
      setTurns((previous) => previous.map((turn) => (turn.id === id ? { ...turn, outcome } : turn)));
    } catch (error) {
      const outcome: ChatFailure = isChatFailure(error)
        ? error
        : error instanceof TypeError
          ? new NetworkError()
          : new UnexpectedChatError();
      setTurns((previous) => previous.map((turn) => (turn.id === id ? { ...turn, outcome } : turn)));
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const asked = question.trim();
    if (!asked || pending) {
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
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="e.g. What is first-degree murder in Michigan?"
        />
        <button type="submit" disabled={pending}>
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
                <button key={example} type="button" onClick={() => fillExample(example)}>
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
              <Outcome turn={turn} onRetry={(failed) => void send(failed.question, failed.id)} />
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

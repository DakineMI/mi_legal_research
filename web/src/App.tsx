import { useRef, useState, type FormEvent } from 'react';
import type { ApiClient, ChatResponse } from './api/client';
import { ApiProvider, useApi } from './api/context';
import { isChatFailure, UnexpectedChatError, type ChatFailure } from './api/errors';
import { AnswerMessage } from './components/AnswerMessage';
import { ErrorMessage } from './components/ErrorMessage';
import { RefusalMessage } from './components/RefusalMessage';

interface Turn {
  id: number;
  question: string;
  outcome: ChatResponse | ChatFailure;
}

function Outcome({ outcome }: { outcome: ChatResponse | ChatFailure }) {
  if (isChatFailure(outcome)) {
    return <ErrorMessage failure={outcome} />;
  }
  if (outcome.status === 'answered') {
    return <AnswerMessage answer={outcome} />;
  }
  return <RefusalMessage refusal={outcome} />;
}

function ChatScreen() {
  const api = useApi();
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const nextId = useRef(1);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const asked = question.trim();
    if (!asked || pending) {
      return;
    }

    setQuestion('');
    setPending(true);
    const id = nextId.current++;

    try {
      const outcome = await api.postChat(asked);
      setTurns((previous) => [...previous, { id, question: asked, outcome }]);
    } catch (error) {
      const outcome: ChatFailure = isChatFailure(error) ? error : new UnexpectedChatError();
      setTurns((previous) => [...previous, { id, question: asked, outcome }]);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="app">
      <h1>Michigan Legal Chat</h1>
      <p className="intro">Ask a question about the ingested Michigan statutes and court rules.</p>

      <form className="composer" onSubmit={handleSubmit}>
        <label htmlFor="question">Question</label>
        <input
          id="question"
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
          <p className="empty">No questions yet.</p>
        ) : (
          turns.map((turn) => (
            <article key={turn.id} className="turn">
              <h2>Question</h2>
              <p className="asked">{turn.question}</p>
              <Outcome outcome={turn.outcome} />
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

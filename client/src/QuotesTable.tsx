import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { API_BASE_URL } from './utils/api';
import { readJson } from './utils/push';

export interface Quote {
  _id: string;
  text: string;
  author?: string;
  category?: string;
  createdAt?: string;
}

interface QuoteDraft {
  text: string;
  author: string;
  category: string;
}

interface QuotesTableProps {
  /** Change this to reload the list, e.g. after a quote is added. */
  refreshKey: number;
  onSignedOut: () => void;
  onDeleted: (quoteId: string) => void;
}

class SignedOutError extends Error {}

async function requestJson<T extends object>(
  path: string,
  init: RequestInit,
  fallback: string
): Promise<Partial<T> & { message?: string }> {
  const response = await fetch(`${API_BASE_URL}${path}`, { credentials: 'include', ...init });
  const payload = await readJson<T & { message?: string }>(response);

  if (response.status === 401) {
    throw new SignedOutError(payload.message || 'Admin sign-in is required.');
  }

  if (!response.ok) {
    throw new Error(payload.message || `${fallback} (HTTP ${response.status})`);
  }

  return payload;
}

function PenIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        d="M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16v4Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="m13.5 6.5 4 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function BinIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function shorten(text: string, length = 60): string {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

function QuotesTable({ refreshKey, onSignedOut, onDeleted }: QuotesTableProps) {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<QuoteDraft>({ text: '', author: '', category: '' });
  const [status, setStatus] = useState('');

  const handleError = useCallback(
    (error: unknown, fallback: string) => {
      if (error instanceof SignedOutError) {
        onSignedOut();
      }
      setStatus(error instanceof Error ? error.message : fallback);
    },
    [onSignedOut]
  );

  useEffect(() => {
    let isMounted = true;

    async function loadQuotes() {
      setIsLoading(true);
      try {
        const response = await fetch(`${API_BASE_URL}/api/quotes`, { credentials: 'include' });
        if (response.status === 401) {
          throw new SignedOutError('Admin sign-in is required.');
        }
        if (!response.ok) {
          const payload = await readJson<{ message?: string }>(response);
          throw new Error(payload.message || `Unable to load quotes (HTTP ${response.status}).`);
        }

        const list = (await response.json()) as Quote[];
        if (isMounted) {
          setQuotes(list);
        }
      } catch (error) {
        if (isMounted) {
          handleError(error, 'Unable to load quotes.');
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    void loadQuotes();

    return () => {
      isMounted = false;
    };
  }, [refreshKey, handleError]);

  function startEditing(quote: Quote) {
    setEditingId(quote._id);
    setDraft({ text: quote.text, author: quote.author ?? '', category: quote.category ?? '' });
    setStatus('');
  }

  function cancelEditing() {
    setEditingId(null);
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingId) {
      return;
    }

    setBusyId(editingId);
    setStatus('');

    try {
      const updated = await requestJson<Quote>(
        `/api/quote/${editingId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(draft)
        },
        'Unable to update quote.'
      );

      setQuotes((current) =>
        current.map((quote) => (quote._id === editingId ? { ...quote, ...updated } : quote))
      );
      setEditingId(null);
      setStatus('Quote updated.');
    } catch (error) {
      handleError(error, 'Unable to update quote.');
    } finally {
      setBusyId(null);
    }
  }

  async function deleteQuote(quote: Quote) {
    if (!window.confirm(`Delete "${shorten(quote.text)}"? This cannot be undone.`)) {
      return;
    }

    setBusyId(quote._id);
    setStatus('');

    try {
      await requestJson(`/api/quote/${quote._id}`, { method: 'DELETE' }, 'Unable to delete quote.');
      setQuotes((current) => current.filter((item) => item._id !== quote._id));
      if (editingId === quote._id) {
        setEditingId(null);
      }
      onDeleted(quote._id);
      setStatus('Quote deleted.');
    } catch (error) {
      handleError(error, 'Unable to delete quote.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="card quotes-card" aria-labelledby="quotes-heading">
      <div className="quotes-header">
        <h2 id="quotes-heading">All quotes</h2>
        {!isLoading && <span className="quotes-count">{quotes.length}</span>}
      </div>

      {isLoading ? (
        <p className="status" role="status">
          Loading quotes...
        </p>
      ) : quotes.length === 0 ? (
        <p className="quotes-empty">No quotes yet. Add one above.</p>
      ) : (
        <div className="quotes-table-wrap">
          <table className="quotes-table">
            <thead>
              <tr>
                <th scope="col">Quote</th>
                <th scope="col">Author</th>
                <th scope="col">Category</th>
                <th scope="col" className="quotes-actions-heading">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {quotes.map((quote) =>
                editingId === quote._id ? (
                  <tr key={quote._id} className="quotes-row-editing">
                    <td colSpan={4}>
                      <form className="quote-edit-form" onSubmit={saveEdit}>
                        <label>
                          <span>Quote text</span>
                          <textarea
                            value={draft.text}
                            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
                            rows={3}
                            required
                            autoFocus
                          />
                        </label>
                        <label>
                          <span>Author</span>
                          <input
                            value={draft.author}
                            onChange={(event) => setDraft({ ...draft, author: event.target.value })}
                          />
                        </label>
                        <label>
                          <span>Category</span>
                          <input
                            value={draft.category}
                            onChange={(event) => setDraft({ ...draft, category: event.target.value })}
                          />
                        </label>
                        <div className="quote-edit-actions">
                          <button type="button" className="text-button" onClick={cancelEditing}>
                            Cancel
                          </button>
                          <button
                            type="submit"
                            className="save-button"
                            disabled={busyId === quote._id}
                          >
                            {busyId === quote._id ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      </form>
                    </td>
                  </tr>
                ) : (
                  <tr key={quote._id}>
                    <td className="quotes-text">{quote.text}</td>
                    <td>{quote.author || <span className="quotes-muted">—</span>}</td>
                    <td>{quote.category || <span className="quotes-muted">—</span>}</td>
                    <td className="quotes-actions">
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => startEditing(quote)}
                        disabled={busyId !== null}
                        aria-label={`Edit "${shorten(quote.text, 40)}"`}
                        title="Edit"
                      >
                        <PenIcon />
                      </button>
                      <button
                        type="button"
                        className="icon-button icon-button-danger"
                        onClick={() => void deleteQuote(quote)}
                        disabled={busyId !== null}
                        aria-label={`Delete "${shorten(quote.text, 40)}"`}
                        title="Delete"
                      >
                        <BinIcon />
                      </button>
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      )}

      {status && (
        <p className="status quotes-status" role="status">
          {status}
        </p>
      )}
    </section>
  );
}

export default QuotesTable;

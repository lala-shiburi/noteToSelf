import { useCallback, useEffect, useState, type FormEvent } from 'react';
import QuotesTable from './QuotesTable';
import { API_BASE_URL } from './utils/api';
import {
  readJson,
  requestPermission,
  resetSubscription,
  sendSubscriptionToServer,
  subscribeUser,
  waitForPushDelivery,
  type PushDeliveryReport
} from './utils/push';

const DELIVERY_TIMEOUT_MS = 15_000;

interface ApiResponse {
  message?: string;
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

async function getResponseMessage(response: Response, fallback: string): Promise<string> {
  const payload = await readJson<ApiResponse>(response);

  if (!response.ok) {
    throw new Error(payload.message || `${fallback} (HTTP ${response.status})`);
  }

  return payload.message || fallback;
}

function describeDelivery(report: PushDeliveryReport | null): string {
  if (!report) {
    return 'The server sent the preview, but this browser has not received it after 15 seconds. The push service may be delayed, or this tab is not the browser that subscribed. Reload the page and try again.';
  }

  if (!report.shown) {
    return `This browser received the preview but could not display it${report.error ? `: ${report.error}` : '.'}`;
  }

  return 'This browser received and displayed the preview. If you did not see it, your operating system is hiding this browser\'s notifications: on macOS, allow them in System Settings › Notifications for this browser, and check that Focus or Do Not Disturb is off.';
}

async function sendPreview(quoteId: string, previewId: string): Promise<Response> {
  const subscription = await subscribeUser();
  await sendSubscriptionToServer(subscription, API_BASE_URL);

  return fetch(`${API_BASE_URL}/api/admin/preview`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quoteId, endpoint: subscription.endpoint, previewId })
  });
}

function AdminPage() {
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [recentQuoteId, setRecentQuoteId] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [text, setText] = useState('');
  const [author, setAuthor] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [quotesRefreshKey, setQuotesRefreshKey] = useState(0);

  const handleSignedOut = useCallback(() => setIsAuthenticated(false), []);
  const handleQuoteDeleted = useCallback((quoteId: string) => {
    setRecentQuoteId((current) => (current === quoteId ? null : current));
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function checkSession() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/admin/session`, {
          credentials: 'include'
        });

        if (response.status === 401) {
          return;
        }

        if (!response.ok) {
          await getResponseMessage(response, 'Unable to check admin sign-in.');
        } else if (isMounted) {
          setIsAuthenticated(true);
        }
      } catch (error) {
        if (isMounted) {
          setStatus(getErrorMessage(error, 'Unable to check admin sign-in.'));
        }
      } finally {
        if (isMounted) {
          setIsCheckingSession(false);
        }
      }
    }

    void checkSession();

    return () => {
      isMounted = false;
    };
  }, []);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setStatus('');

    try {
      const response = await fetch(`${API_BASE_URL}/api/admin/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });

      await getResponseMessage(response, 'Signed in.');
      setIsAuthenticated(true);
      setPassword('');
    } catch (error) {
      setStatus(getErrorMessage(error, 'Unable to sign in.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleAddQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setStatus('');

    try {
      const response = await fetch(`${API_BASE_URL}/api/quote`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, author, category })
      });

      const payload = await readJson<ApiResponse & { _id?: string }>(response);
      if (!response.ok) {
        throw new Error(payload.message || `Unable to add quote (HTTP ${response.status}).`);
      }
      if (!payload._id) {
        throw new Error('Quote was added, but its preview is unavailable.');
      }

      const message = payload.message || 'Quote added.';
      setRecentQuoteId(payload._id);
      setQuotesRefreshKey((key) => key + 1);
      setText('');
      setAuthor('');
      setCategory('');
      setStatus(message);
    } catch (error) {
      if (error instanceof Error && error.message === 'Admin sign-in is required.') {
        setIsAuthenticated(false);
      }
      setStatus(getErrorMessage(error, 'Unable to add quote.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handlePreview() {
    if (!recentQuoteId) {
      return;
    }

    setIsSubmitting(true);
    setStatus('');

    try {
      const permission = await requestPermission();
      if (permission !== 'granted') {
        if (permission === 'denied') {
          throw new Error(
            'Notifications are blocked for this site. Allow them in your browser settings, then try again.'
          );
        }

        throw new Error('Allow notifications to preview a quote.');
      }

      const previewId = crypto.randomUUID();
      const delivery = waitForPushDelivery(previewId, DELIVERY_TIMEOUT_MS);

      try {
        let response = await sendPreview(recentQuoteId, previewId);

        // The push service reported the subscription as gone: replace it once and retry.
        if (response.status === 410) {
          await resetSubscription();
          response = await sendPreview(recentQuoteId, previewId);
        }

        await getResponseMessage(response, 'Preview notification sent.');
      } catch (error) {
        delivery.cancel();
        throw error;
      }

      setStatus('Preview sent. Waiting for this browser to receive it...');
      setStatus(describeDelivery(await delivery.result));
    } catch (error) {
      if (error instanceof Error && error.message === 'Admin sign-in is required.') {
        setIsAuthenticated(false);
      }
      setStatus(getErrorMessage(error, 'Unable to send preview notification.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleLogout() {
    setIsSubmitting(true);
    setStatus('');

    try {
      const response = await fetch(`${API_BASE_URL}/api/admin/logout`, {
        method: 'POST',
        credentials: 'include'
      });

      const message = await getResponseMessage(response, 'Signed out.');
      setIsAuthenticated(false);
      setStatus(message);
    } catch (error) {
      setStatus(getErrorMessage(error, 'Unable to sign out.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="app-shell">
      <section className="card admin-card">
        <a className="back-link" href="/">
          Back to Daily Cheer
        </a>
        <p className="eyebrow">Admin</p>
        <h1>Add a quote</h1>

        {isCheckingSession ? (
          <p className="status" role="status">
            Checking sign-in...
          </p>
        ) : isAuthenticated ? (
          <>
            <p className="description admin-description">
              Add a quote to the collection for future daily notifications.
            </p>
            <form className="admin-form" onSubmit={handleAddQuote}>
              <label htmlFor="quote-text">Quote text</label>
              <textarea
                id="quote-text"
                name="text"
                value={text}
                onChange={(event) => setText(event.target.value)}
                required
                rows={5}
              />
              <label htmlFor="quote-author">Author</label>
              <input
                id="quote-author"
                name="author"
                value={author}
                onChange={(event) => setAuthor(event.target.value)}
              />
              <label htmlFor="quote-category">Category</label>
              <input
                id="quote-category"
                name="category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              />
              <button className="primary-button" type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Saving...' : 'Add Quote'}
              </button>
            </form>
            {recentQuoteId && (
              <button
                className="secondary-button"
                type="button"
                onClick={handlePreview}
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Please wait...' : 'Preview Notification'}
              </button>
            )}
            <button
              className="secondary-button"
              type="button"
              onClick={handleLogout}
              disabled={isSubmitting}
            >
              Sign out
            </button>
          </>
        ) : (
          <form className="admin-form" onSubmit={handleLogin}>
            <p className="description admin-description">Sign in to manage daily quotes.</p>
            <label htmlFor="admin-password">Admin password</label>
            <input
              id="admin-password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <button className="primary-button" type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
        )}

        {status && (
          <p className="status" role="status">
            {status}
          </p>
        )}
      </section>

      {isAuthenticated && (
        <QuotesTable
          refreshKey={quotesRefreshKey}
          onSignedOut={handleSignedOut}
          onDeleted={handleQuoteDeleted}
        />
      )}
    </main>
  );
}

export default AdminPage;

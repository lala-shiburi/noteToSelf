import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer, type Server } from 'node:http';
import express from 'express';
import adminRoutes from './adminRoutes.js';
import quoteRoutes from './quoteRoutes.js';

function listen(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

test('admin session protects quote creation and logout ends the session', async () => {
  const previousPassword = process.env.ADMIN_PASSWORD;
  const previousSecret = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_PASSWORD = 'a-strong-admin-password';
  process.env.ADMIN_SESSION_SECRET = 'test-secret-with-at-least-32-characters';

  const app = express();
  app.use(express.json());
  app.use('/api', adminRoutes);
  app.use('/api', quoteRoutes);
  const server = createServer(app);

  try {
    await listen(server);
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const baseUrl = `http://127.0.0.1:${address.port}/api`;

    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_SESSION_SECRET;
    const unconfiguredQuote = await fetch(`${baseUrl}/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Not authorized' })
    });
    assert.equal(unconfiguredQuote.status, 503);

    process.env.ADMIN_PASSWORD = 'a-strong-admin-password';
    process.env.ADMIN_SESSION_SECRET = 'test-secret-with-at-least-32-characters';
    const unauthorizedQuote = await fetch(`${baseUrl}/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Not authorized' })
    });
    assert.equal(unauthorizedQuote.status, 401);

    const unauthorizedPreview = await fetch(`${baseUrl}/admin/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.equal(unauthorizedPreview.status, 401);

    const badLogin = await fetch(`${baseUrl}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong-password' })
    });
    assert.equal(badLogin.status, 401);

    const login = await fetch(`${baseUrl}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: process.env.ADMIN_PASSWORD })
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie')?.split(';', 1)[0];
    assert.ok(cookie);

    const invalidPreview = await fetch(`${baseUrl}/admin/preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie
      },
      body: JSON.stringify({})
    });
    assert.equal(invalidPreview.status, 400);

    const invalidPreviewId = await fetch(`${baseUrl}/admin/preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie
      },
      body: JSON.stringify({
        quoteId: '6b101f8da55b657716fe866d',
        endpoint: 'https://push.example/endpoint',
        previewId: '<script>'
      })
    });
    assert.equal(invalidPreviewId.status, 400);

    const authorizedButInvalidQuote = await fetch(`${baseUrl}/quote`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie
      },
      body: JSON.stringify({ text: '   ' })
    });
    assert.equal(authorizedButInvalidQuote.status, 400);

    const logout = await fetch(`${baseUrl}/admin/logout`, {
      method: 'POST',
      headers: { Cookie: cookie }
    });
    assert.equal(logout.status, 200);

    const sessionAfterLogout = await fetch(`${baseUrl}/admin/session`, {
      headers: { Cookie: logout.headers.get('set-cookie') ?? '' }
    });
    assert.equal(sessionAfterLogout.status, 401);
  } finally {
    await close(server);

    if (previousPassword === undefined) {
      delete process.env.ADMIN_PASSWORD;
    } else {
      process.env.ADMIN_PASSWORD = previousPassword;
    }

    if (previousSecret === undefined) {
      delete process.env.ADMIN_SESSION_SECRET;
    } else {
      process.env.ADMIN_SESSION_SECRET = previousSecret;
    }
  }
});

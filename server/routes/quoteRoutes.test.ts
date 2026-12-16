import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer, type Server } from 'node:http';
import express from 'express';
import { createAdminSessionToken } from '../utils/adminAuth.js';
import quoteRoutes from './quoteRoutes.js';

const VALID_ID = '6b101f8da55b657716fe866d';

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

test('quote list, update and delete require admin and validate input', async () => {
  const previousPassword = process.env.ADMIN_PASSWORD;
  const previousSecret = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_PASSWORD = 'a-strong-admin-password';
  process.env.ADMIN_SESSION_SECRET = 'test-secret-with-at-least-32-characters';

  const app = express();
  app.use(express.json());
  app.use('/api', quoteRoutes);
  const server = createServer(app);

  try {
    await listen(server);
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const baseUrl = `http://127.0.0.1:${address.port}/api`;
    const json = { 'Content-Type': 'application/json' };

    // Without a session every admin route is refused before touching the database.
    assert.equal((await fetch(`${baseUrl}/quotes`)).status, 401);
    assert.equal(
      (
        await fetch(`${baseUrl}/quote/${VALID_ID}`, {
          method: 'PATCH',
          headers: json,
          body: JSON.stringify({ text: 'Edited' })
        })
      ).status,
      401
    );
    assert.equal((await fetch(`${baseUrl}/quote/${VALID_ID}`, { method: 'DELETE' })).status, 401);

    const cookie = `admin_session=${createAdminSessionToken(process.env.ADMIN_SESSION_SECRET)}`;
    const authed = { ...json, Cookie: cookie };

    const badIdUpdate = await fetch(`${baseUrl}/quote/not-an-id`, {
      method: 'PATCH',
      headers: authed,
      body: JSON.stringify({ text: 'Edited' })
    });
    assert.equal(badIdUpdate.status, 400);

    const blankTextUpdate = await fetch(`${baseUrl}/quote/${VALID_ID}`, {
      method: 'PATCH',
      headers: authed,
      body: JSON.stringify({ text: '   ' })
    });
    assert.equal(blankTextUpdate.status, 400);

    const badIdDelete = await fetch(`${baseUrl}/quote/not-an-id`, {
      method: 'DELETE',
      headers: { Cookie: cookie }
    });
    assert.equal(badIdDelete.status, 400);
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

import { isValidObjectId } from 'mongoose';
import { Router, type Request, type Response } from 'express';
import Quote from '../models/Quote.js';
import Subscription from '../models/Subscription.js';
import type { NotificationPayload, SubscriptionDocumentShape } from '../types/models.js';
import {
  createAdminSessionToken,
  getAdminSessionCookie,
  getClearedAdminSessionCookie,
  isAdminConfigurationValid,
  isAdminPasswordValid,
  requireAdmin
} from '../utils/adminAuth.js';
import { getPushErrorDetails, getPushErrorStatus, sendNotification } from '../utils/webPush.js';

interface AdminLoginBody {
  password?: string;
}

interface AdminPreviewBody {
  quoteId?: string;
  endpoint?: string;
  previewId?: string;
}

const PREVIEW_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

const router = Router();

router.post(
  '/admin/login',
  (req: Request<Record<string, never>, unknown, AdminLoginBody>, res: Response) => {
    const expectedPassword = process.env.ADMIN_PASSWORD;
    const secret = process.env.ADMIN_SESSION_SECRET;

    if (!expectedPassword || !secret || !isAdminConfigurationValid(expectedPassword, secret)) {
      return res.status(503).json({ message: 'Admin access is not configured.' });
    }

    const password = req.body?.password;
    if (typeof password !== 'string' || !isAdminPasswordValid(password, expectedPassword)) {
      return res.status(401).json({ message: 'Incorrect password.' });
    }

    res.setHeader('Set-Cookie', getAdminSessionCookie(createAdminSessionToken(secret)));
    return res.json({ message: 'Signed in.' });
  }
);

router.get('/admin/session', requireAdmin, (_req: Request, res: Response) => {
  return res.json({ authenticated: true });
});

router.post(
  '/admin/preview',
  requireAdmin,
  async (req: Request<Record<string, never>, unknown, AdminPreviewBody>, res: Response) => {
    const { quoteId, endpoint, previewId } = req.body ?? {};

    if (
      !quoteId ||
      !isValidObjectId(quoteId) ||
      !endpoint?.trim() ||
      (previewId !== undefined && !PREVIEW_ID_PATTERN.test(previewId))
    ) {
      return res
        .status(400)
        .json({ message: 'A saved quote and browser subscription are required.' });
    }

    const normalizedEndpoint = endpoint.trim();

    try {
      const quote = await Quote.findById(quoteId).lean<{ text: string; author?: string }>();
      if (!quote) {
        return res.status(404).json({ message: 'Quote not found.' });
      }

      const subscription = await Subscription.findOne({
        endpoint: normalizedEndpoint
      }).lean<SubscriptionDocumentShape>();
      if (!subscription) {
        return res.status(404).json({
          message:
            'This browser has no saved notification subscription. Enable notifications on the home page first.'
        });
      }

      const payload: NotificationPayload = {
        title: 'Good morning ☀️',
        body: quote.author ? `"${quote.text}" — ${quote.author}` : quote.text,
        ...(previewId ? { previewId } : {})
      };

      await sendNotification(subscription, payload);
      return res.json({ message: 'Preview notification sent to this browser.' });
    } catch (error) {
      const statusCode = getPushErrorStatus(error);
      console.error(
        `Admin preview push failed (status ${statusCode ?? 'unknown'}): ${getPushErrorDetails(error)}`
      );

      if (statusCode === 401 || statusCode === 403) {
        return res.status(502).json({
          message:
            'The push service rejected the server\'s VAPID credentials. Check that VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY on the server are a matching pair and that VITE_VAPID_PUBLIC_KEY in the client is the same public key.'
        });
      }

      if ((statusCode === 404 || statusCode === 410) && normalizedEndpoint) {
        try {
          await Subscription.deleteOne({ endpoint: normalizedEndpoint });
        } catch {
          return res.status(500).json({
            message: 'The preview failed and the expired subscription could not be removed.'
          });
        }

        return res.status(410).json({
          message:
            'This browser notification subscription expired. Enable notifications again on the home page.'
        });
      }

      return res.status(500).json({ message: 'Unable to send preview notification.' });
    }
  }
);

router.post('/admin/logout', (_req: Request, res: Response) => {
  res.setHeader('Set-Cookie', getClearedAdminSessionCookie());
  return res.json({ message: 'Signed out.' });
});

export default router;

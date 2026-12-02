import dotenv from 'dotenv';
import webpush from 'web-push';
import type { NotificationPayload, SubscriptionDocumentShape } from '../types/models.js';

dotenv.config();

const vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;

if (vapidPublicKey && vapidPrivateKey) {
  webpush.setVapidDetails('mailto:support@dailycheer.app', vapidPublicKey, vapidPrivateKey);
}

export async function sendNotification(
  subscription: SubscriptionDocumentShape,
  payload: NotificationPayload
): Promise<webpush.SendResult> {
  return webpush.sendNotification(subscription, JSON.stringify(payload));
}

export function getPushErrorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  if ('statusCode' in error) {
    return Number(error.statusCode);
  }

  if ('status' in error) {
    return Number(error.status);
  }

  return undefined;
}

export function getPushErrorDetails(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'body' in error && error.body) {
    return String(error.body).trim();
  }

  return error instanceof Error ? error.message : String(error);
}

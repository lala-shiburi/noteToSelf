const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || '';
const SERVICE_WORKER_TIMEOUT_MS = 10_000;

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = `${base64String}${padding}`.replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));

  for (let index = 0; index < rawData.length; index += 1) {
    outputArray[index] = rawData.charCodeAt(index);
  }

  return outputArray;
}

export async function requestPermission(): Promise<NotificationPermission> {
  if (!('Notification' in window)) {
    throw new Error('This browser does not support notifications.');
  }

  return Notification.requestPermission();
}

export async function subscribeUser(): Promise<PushSubscription> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Service workers are not supported in this browser.');
  }

  if (!('PushManager' in window)) {
    throw new Error('Push notifications are not supported in this browser.');
  }

  if (!VAPID_PUBLIC_KEY) {
    throw new Error('Missing VAPID public key in the client environment.');
  }

  const registration = await getServiceWorkerRegistration();
  const applicationServerKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  const existingSubscription = await registration.pushManager.getSubscription();

  if (existingSubscription) {
    if (hasMatchingServerKey(existingSubscription, applicationServerKey)) {
      return existingSubscription;
    }

    // Created with an older VAPID key: the push service would reject every send.
    await existingSubscription.unsubscribe();
  }

  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey
  });
}

export async function resetSubscription(): Promise<void> {
  const registration = await getServiceWorkerRegistration();
  const existingSubscription = await registration.pushManager.getSubscription();

  if (existingSubscription) {
    await existingSubscription.unsubscribe();
  }
}

function hasMatchingServerKey(subscription: PushSubscription, expectedKey: Uint8Array): boolean {
  const currentKey = subscription.options.applicationServerKey;
  if (!currentKey) {
    return false;
  }

  const currentBytes = new Uint8Array(currentKey);
  return (
    currentBytes.length === expectedKey.length &&
    currentBytes.every((byte, index) => byte === expectedKey[index])
  );
}

async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  let timeoutId: number | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = window.setTimeout(() => {
      reject(
        new Error(
          'The service worker is not ready. Reload the page and try again; if it keeps failing, check that /sw.js loads.'
        )
      );
    }, SERVICE_WORKER_TIMEOUT_MS);
  });

  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function sendSubscriptionToServer(
  subscription: PushSubscription,
  apiBaseUrl: string
): Promise<{ message: string }> {
  const response = await fetch(`${apiBaseUrl}/api/subscribe`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(subscription)
  });

  const payload = await readJson<{ message?: string }>(response);

  if (!response.ok) {
    throw new Error(payload.message || `Unable to save subscription (HTTP ${response.status}).`);
  }

  return {
    message: payload.message || 'Subscription saved successfully.'
  };
}

export async function readJson<T extends object>(response: Response): Promise<Partial<T>> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return {};
  }

  try {
    return (await response.json()) as Partial<T>;
  } catch {
    return {};
  }
}

export interface PushDeliveryReport {
  shown: boolean;
  permission: NotificationPermission | 'unknown';
  error?: string;
}

interface PushReceivedMessage extends PushDeliveryReport {
  type: 'push-received';
  previewId: string;
}

function isPushReceivedMessage(data: unknown, previewId: string): data is PushReceivedMessage {
  return (
    typeof data === 'object' &&
    data !== null &&
    'type' in data &&
    data.type === 'push-received' &&
    'previewId' in data &&
    data.previewId === previewId
  );
}

/**
 * Listens for the service worker's report that a push with this id arrived.
 * Start it before sending the push; it resolves null if nothing arrives in time.
 */
export function waitForPushDelivery(
  previewId: string,
  timeoutMs: number
): { result: Promise<PushDeliveryReport | null>; cancel: () => void } {
  let cancel = () => {};

  const result = new Promise<PushDeliveryReport | null>((resolve) => {
    if (!('serviceWorker' in navigator)) {
      resolve(null);
      return;
    }

    const finish = (report: PushDeliveryReport | null) => {
      window.clearTimeout(timeoutId);
      navigator.serviceWorker.removeEventListener('message', onMessage);
      resolve(report);
    };

    const onMessage = (event: MessageEvent) => {
      if (isPushReceivedMessage(event.data, previewId)) {
        const { shown, permission, error } = event.data;
        finish({ shown, permission, error });
      }
    };

    const timeoutId = window.setTimeout(() => finish(null), timeoutMs);
    navigator.serviceWorker.addEventListener('message', onMessage);
    cancel = () => finish(null);
  });

  return { result, cancel };
}

import { describe, it, expect, vi } from 'vitest';

// #593: the sender goes through the installed web-push, whose module has named exports only.
// Only the network call is replaced; everything up to it is the real package.
vi.mock('web-push', async (importOriginal) => ({ ...await importOriginal(), sendNotification: vi.fn(async () => ({ statusCode: 201 })) }));

describe('webPushSender', () => {
  it('sends through web-push with the deployment\'s VAPID keys', async () => {
    const webpush = await import('web-push');
    const { webPushSender } = await import('../lib/core/review-reminders.js');
    const keys = webpush.generateVAPIDKeys();
    const send = await webPushSender({ VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: 'mailto:ops@example.com' });
    const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p', auth: 'a' } };
    await expect(send(subscription, '{"title":"t"}')).resolves.toEqual({ statusCode: 201 });
    expect(webpush.sendNotification).toHaveBeenCalledWith(subscription, '{"title":"t"}', {
      vapidDetails: { subject: 'mailto:ops@example.com', publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 43200, timeout: 10_000,
    });
  });
});

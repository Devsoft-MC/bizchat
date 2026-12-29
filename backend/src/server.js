import { startAdDelivery } from './lib/studio-ad-delivery.js';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { closeDatabase, pool } from './config/database.js';
import { env } from './config/env.js';
import { firebasePushConfigured, webPushConfigured } from './lib/push-notifications.js';
import { liveKitConfigured } from './lib/livekit.js';
import { instagramConfigured } from './lib/instagram.js';
import { facebookConfigured } from './lib/facebook.js';
import { startStudioPublisher } from './lib/studio-publisher.js';
import { startStudioReelPreparer } from './lib/studio-reel-preparer.js';
import { createRealtimeServer } from './lib/realtime.js';

const app = createApp();
const server = createServer(app);
const io = createRealtimeServer(server, pool);
app.set('io', io);
const stopPublisher = instagramConfigured() || facebookConfigured() ? startStudioPublisher(pool) : () => {};
const stopAdDelivery = env.STUDIO_META_ADS_TEST_ACCOUNT_ID ? startAdDelivery(pool) : () => {};
const stopReelPreparer = instagramConfigured() ? startStudioReelPreparer(pool) : () => {};

server.listen(env.PORT, env.HOST, () => {
  console.log(`Nexochat API listening on http://${env.HOST}:${env.PORT}`);
  console.log(`FCM push notifications: ${firebasePushConfigured() ? 'configured' : 'disabled (service account missing)'}`);
  console.log(`Web push notifications: ${webPushConfigured() ? 'configured' : 'disabled (VAPID keys missing)'}`);
  console.log(`LiveKit calling: ${liveKitConfigured() ? 'configured' : 'disabled (credentials missing)'}`);
  console.log(`Automatic Instagram posting: ${instagramConfigured() ? 'configured' : 'disabled (credentials missing)'}`);
  console.log(`Automatic Facebook posting: ${facebookConfigured() ? 'configured' : 'disabled (credentials missing)'}`);
});

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  stopPublisher();
  stopReelPreparer();
  stopAdDelivery();
  io.close();
  server.close(async () => {
    await closeDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

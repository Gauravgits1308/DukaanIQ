import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './infrastructure/database/mongoose.js';

async function bootstrap(): Promise<void> {
  try {
    await connectDatabase();
  } catch (error) {
    console.error('[db] Initial MongoDB connection failed:', error);
    if (env.NODE_ENV === 'production') {
      process.exit(1);
    }
    console.warn('[db] Continuing in non-production mode; /api/v1/health will report DB status.');
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.info(
      `[server] DukaanIQ API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`,
    );
  });

  const shutdown = (signal: NodeJS.Signals): void => {
    console.info(`[server] Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      try {
        await disconnectDatabase();
        process.exit(0);
      } catch (error) {
        console.error('[server] Error during shutdown:', error);
        process.exit(1);
      }
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void bootstrap();

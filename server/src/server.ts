import { createApp } from './app.js';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './infrastructure/database/mongoose.js';

async function bootstrap(): Promise<void> {
  try {
    await connectDatabase();
  } catch (error) {
    console.error(
      '[db] Initial MongoDB connection failed:',
      error instanceof Error ? error.message : 'Unknown connection error',
    );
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

  let isShuttingDown = false;

  const shutdown = (signal: NodeJS.Signals): void => {
    if (isShuttingDown) {
      console.warn(`[server] Shutdown already in progress; ignoring duplicate ${signal}.`);
      return;
    }

    isShuttingDown = true;
    console.info(
      `[server] Received ${signal}. Stopping new connections (timeout: ${env.SHUTDOWN_TIMEOUT_MS}ms)...`,
    );

    const forceShutdownTimer = setTimeout(() => {
      console.error(
        `[server] Graceful shutdown timed out after ${env.SHUTDOWN_TIMEOUT_MS}ms. Forcing exit.`,
      );
      server.closeAllConnections();
      process.exit(1);
    }, env.SHUTDOWN_TIMEOUT_MS);
    forceShutdownTimer.unref();

    server.close(async (closeError) => {
      let exitCode = 0;

      if (closeError) {
        console.error('[server] Error while closing HTTP server:', closeError.message);
        exitCode = 1;
      } else {
        console.info('[server] HTTP server closed; all in-flight requests finished.');
      }

      try {
        await disconnectDatabase();
      } catch (dbError) {
        console.error(
          '[server] Error while disconnecting from MongoDB:',
          dbError instanceof Error ? dbError.message : 'Unknown database error',
        );
        exitCode = 1;
      } finally {
        clearTimeout(forceShutdownTimer);
        console.info(`[server] Shutdown complete (exit code ${exitCode}).`);
        process.exit(exitCode);
      }
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void bootstrap();

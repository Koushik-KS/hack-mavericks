import { getEnv, validateEnv } from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { ensureStorageDirectories } from './services/storageService.js';
import { recoverInterruptedDocuments } from './services/documentService.js';
import { recoverInterruptedAnswerPapers } from './services/answerPaperService.js';
import { createApp } from './app.js';

async function startServer() {
  try {
    validateEnv();
    const { port, mongodbUri, nodeEnv } = getEnv();

    await ensureStorageDirectories();
    await connectDatabase(mongodbUri);
    console.log('[Database] Connected to MongoDB.');

    await Promise.all([recoverInterruptedDocuments(), recoverInterruptedAnswerPapers()]);

    const app = createApp();
    const server = app.listen(port, () => {
      console.log(`[Server] KNOWORA API running on http://localhost:${port} (${nodeEnv})`);
    });

    const shutdown = async (signal) => {
      console.log(`[Server] ${signal} received. Shutting down gracefully...`);
      server.close(async () => {
        await disconnectDatabase();
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error('[Startup Error]', error.message);
    process.exit(1);
  }
}

startServer();

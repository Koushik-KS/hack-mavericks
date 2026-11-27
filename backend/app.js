import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { getEnv } from './config/env.js';
import { getDatabaseStatus } from './config/database.js';
import authRoutes from './routes/authRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import documentRoutes from './routes/documentRoutes.js';
import knowledgeMapRoutes from './routes/knowledgeMapRoutes.js';
import learningPathRoutes from './routes/learningPathRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import quizRoutes from './routes/quizRoutes.js';
import answerPaperRoutes from './routes/answerPaperRoutes.js';
import insightRoutes from './routes/insightRoutes.js';
import evaluationRoutes from './routes/evaluationRoutes.js';
import libraryRoutes from './routes/libraryRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import studioRoutes from './routes/studioRoutes.js';
import { errorHandler, notFoundHandler } from './middleware/errorMiddleware.js';

export function createApp() {
  const app = express();
  const { frontendOrigin } = getEnv();

  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: frontendOrigin.split(',').map((origin) => origin.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    const dbStatus = getDatabaseStatus();
    const isHealthy = dbStatus === 'connected';
    res.status(isHealthy ? 200 : 503).json({
      success: isHealthy,
      data: {
        service: 'knowora-backend',
        status: isHealthy ? 'ok' : 'degraded',
        database: dbStatus,
      },
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/knowledge-map', knowledgeMapRoutes);
  app.use('/api/learning-path', learningPathRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/quizzes', quizRoutes);
  app.use('/api/answer-papers', answerPaperRoutes);
  app.use('/api/insights', insightRoutes);
  app.use('/api/evaluation', evaluationRoutes);
  app.use('/api/library', libraryRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/studio', studioRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

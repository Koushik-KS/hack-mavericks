import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { getEnv } from './config/env.js';
import { getDatabaseStatus } from './config/database.js';
import authRoutes from './routes/authRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import documentRoutes from './routes/documentRoutes.js';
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

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

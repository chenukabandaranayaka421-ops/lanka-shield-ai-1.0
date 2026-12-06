import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GEMINI_MODEL,
  runAssistantQuery,
  runClassifyReport,
  runExplainWarning,
  runScenarioBrief,
  ValidationError,
} from './server/geminiEngine';
import { getSriLankaRealtimeTelemetry } from './server/realtimeEngine';
import { getSriLankaOfficialWarnings } from './server/officialWarningsEngine';
import { getSriLankaWeeklyForecast } from './server/weeklyForecastEngine';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

function handleApiError(res: Response, err: unknown) {
  if (err instanceof ValidationError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }

  const message = err instanceof Error ? err.message : 'Unexpected Gemini API error.';
  if (message.includes('GEMINI_API_KEY is not configured')) {
    return res.status(503).json({ error: message, code: 'KEY_MISSING' });
  }
  if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
    return res.status(429).json({
      error:
        'Gemini API rate limit or quota reached. Please wait briefly or verify quota in Settings > Secrets.',
      code: 'RESOURCE_EXHAUSTED',
    });
  }
  if (
    message.includes('403') ||
    message.includes('PERMISSION_DENIED') ||
    message.includes('API_KEY_INVALID')
  ) {
    return res.status(403).json({
      error:
        'Gemini API authentication failed. Please check your GEMINI_API_KEY in Settings > Secrets.',
      code: 'AUTH_ERROR',
    });
  }
  if (message.includes('404') || message.includes('NOT_FOUND')) {
    return res.status(404).json({
      error: `Requested Gemini model (${GEMINI_MODEL}) was not found.`,
      code: 'MODEL_NOT_FOUND',
    });
  }
  if (err instanceof SyntaxError) {
    return res.status(502).json({
      error: 'Gemini returned malformed structured output. Please retry your request.',
      code: 'INVALID_MODEL_JSON',
    });
  }
  return res.status(502).json({
    error: `AI engine error: ${message}`,
    code: 'UPSTREAM_ERROR',
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  // Clean JSON syntax / payload size error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({
        error: 'Invalid JSON request body.',
        code: 'INVALID_JSON',
      });
    }
    if (
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.too.large'
    ) {
      return res.status(413).json({
        error: 'Request payload exceeds the 6 MB limit. Upload a smaller image.',
        code: 'PAYLOAD_TOO_LARGE',
      });
    }
    return next(err);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'lanka-shield-ai',
      geminiModel: GEMINI_MODEL,
      geminiConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/realtime/sri-lanka', async (req: Request, res: Response) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const payload = await getSriLankaRealtimeTelemetry(forceRefresh);
      return res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch live telemetry.';
      return res.status(502).json({
        error: `Real-time telemetry upstream error: ${message}`,
        code: 'REALTIME_UPSTREAM_ERROR',
      });
    }
  });

  app.get('/api/official-warnings', async (req: Request, res: Response) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const payload = await getSriLankaOfficialWarnings(forceRefresh);
      return res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch official warnings.';
      return res.status(502).json({
        error: `Official warnings upstream error: ${message}`,
        code: 'OFFICIAL_WARNINGS_UPSTREAM_ERROR',
      });
    }
  });

  app.get('/api/forecast/weekly', async (req: Request, res: Response) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const payload = await getSriLankaWeeklyForecast(forceRefresh);
      return res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch 7-day forecast.';
      return res.status(502).json({
        error: `Weekly forecast upstream error: ${message}`,
        code: 'WEEKLY_FORECAST_UPSTREAM_ERROR',
      });
    }
  });

  app.post('/api/ai/assistant', async (req: Request, res: Response) => {
    try {
      const result = await runAssistantQuery(req.body);
      return res.json(result);
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  app.post('/api/ai/explain-warning', async (req: Request, res: Response) => {
    try {
      const result = await runExplainWarning(req.body);
      return res.json(result);
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  app.post('/api/ai/classify-report', async (req: Request, res: Response) => {
    try {
      const result = await runClassifyReport(req.body);
      return res.json(result);
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  app.post('/api/ai/scenario-brief', async (req: Request, res: Response) => {
    try {
      const result = await runScenarioBrief(req.body);
      return res.json(result);
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  // Explicit 404 for unknown API paths so clients receive JSON instead of SPA HTML
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Unknown API endpoint.', code: 'ENDPOINT_NOT_FOUND' });
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Lanka Shield AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Lanka Shield AI server:', err);
  process.exit(1);
});

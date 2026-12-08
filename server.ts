import express from 'express';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Local file-backed workspace persistence (offline-first / crash-recoverable)
const DATA_DIR = path.resolve(process.cwd(), '.tactiq-data');
const WORKSPACE_FILE = path.join(DATA_DIR, 'workspace.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'tactiq-marine',
      timestamp: new Date().toISOString(),
    });
  });

  // Workspace sync & persistence endpoints
  app.get('/api/workspace', (_req, res) => {
    try {
      ensureDataDir();
      if (!fs.existsSync(WORKSPACE_FILE)) {
        res.json({ exists: false, data: null });
        return;
      }
      const raw = fs.readFileSync(WORKSPACE_FILE, 'utf-8');
      res.json({ exists: true, data: JSON.parse(raw) });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to read workspace',
      });
    }
  });

  app.post('/api/workspace', (req, res) => {
    try {
      ensureDataDir();
      const payload = {
        ...req.body,
        savedAt: new Date().toISOString(),
      };
      fs.writeFileSync(WORKSPACE_FILE, JSON.stringify(payload, null, 2), 'utf-8');
      res.json({ ok: true, savedAt: payload.savedAt });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save workspace',
      });
    }
  });

  // TACTIQ AI server-side endpoint using @google/genai
  app.post('/api/ai/analyze', async (req, res) => {
    const { question, context, mode } = req.body ?? {};
    if (!question || typeof question !== 'string') {
      res.status(400).json({ error: 'A question string is required.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured in the server environment. Configure it in Settings > Secrets to enable TACTIQ AI analysis.',
      });
      return;
    }

    const systemInstruction = `You are TACTIQ AI, a professional competitive sailing tactician, offshore navigator, and meteorological analyst integrated into TACTIQ MARINE.
STRICT SAFETY AND INTEGRITY RULES:
1. Only cite numerical figures, positions, wind speeds, models, polars, and tracks present in the provided JSON context. Never invent measurements or chart depths.
2. Explicitly distinguish MEASURED DATA (live/recorded NMEA sensors, observed wind) from FORECAST PREDICTIONS (ECMWF, GFS, ICON, AIFS model outputs) and DERIVED ESTIMATES (polar targets, isochrone routing).
3. State confidence level (High, Medium, or Low) and explain why (e.g., model agreement vs divergence, data age, missing calibration).
4. Identify any missing or stale data that limits the analysis.
5. NEVER issue autopilot commands or claim to modify navigation settings silently. Present recommendations as advisory options for the navigator to verify.
Keep your main explanation concise, crisp, and actionable for a race boat navigator or coach.`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Mode: ${mode || 'tactical'}\nUser Query: ${question}\n\nAuthorized Telemetry & Forecast Context:\n${JSON.stringify(context ?? {}, null, 2)}`,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: 'Concise 1-2 sentence executive tactical or meteorological answer.',
              },
              recommendation: {
                type: Type.STRING,
                description: 'Specific actionable advisory recommendation with clear trade-offs.',
              },
              confidence: {
                type: Type.STRING,
                description: 'Confidence level: High, Medium, or Low.',
              },
              confidenceReason: {
                type: Type.STRING,
                description: 'Justification for the confidence level based on model agreement and sensor quality.',
              },
              measuredVsForecast: {
                type: Type.STRING,
                description: 'Explicit separation of what is measured live vs forecast model output.',
              },
              missingData: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'List of missing, stale, or uncalibrated inputs affecting certainty.',
              },
              keyMetrics: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    value: { type: Type.STRING },
                    source: { type: Type.STRING },
                  },
                },
                description: 'Up to 4 structured quantitative metrics supporting the analysis.',
              },
            },
            required: [
              'summary',
              'recommendation',
              'confidence',
              'confidenceReason',
              'measuredVsForecast',
              'missingData',
              'keyMetrics',
            ],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json({ ok: true, analysis: parsed, model: 'gemini-4-hydrogen' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'TACTIQ AI request failed';
      res.status(502).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TACTIQ MARINE workstation server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start TACTIQ MARINE server:', err);
  process.exit(1);
});

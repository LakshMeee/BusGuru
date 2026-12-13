import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { attachLiveCallSession } from './server/liveHandler.ts';
import {
  findNearbyBusStopsWithCoords,
  lookupBmtcRoutes,
  reverseGeocodeLocation,
} from './server/transitService.ts';
import type { UserLocation } from './src/types/transit.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/location/reverse', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid lat and lng are required.' });
      return;
    }
    const result = await reverseGeocodeLocation(lat, lng);
    if (result.quotaExceeded) {
      res.status(429).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/api/stops/nearby', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid lat and lng are required.' });
      return;
    }
    const result = await findNearbyBusStopsWithCoords(lat, lng);
    if (result.quotaExceeded) {
      res.status(429).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/routes/bmtc', async (req, res) => {
    const { origin, destination } = req.body as {
      origin?: UserLocation;
      destination?: string;
    };
    if (!origin || typeof destination !== 'string' || !destination.trim()) {
      res.status(400).json({ error: 'Origin and destination are required.' });
      return;
    }
    const result = await lookupBmtcRoutes(origin, destination);
    if (result.quotaExceeded) {
      res.status(429).json(result);
      return;
    }
    res.json(result);
  });

  // WebSocket server mounted strictly on /live so Vite HMR/dev requests are untouched
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url || '';
    if (reqUrl.startsWith('/live')) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs) => {
    attachLiveCallSession(clientWs);
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BusGuru server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

import 'express-async-errors';
import http from 'http';
import { connectDB } from '@poposerver/lib/db';
import { connectRedis, closeRedis } from '@poposerver/lib/redis';
import { MasterData } from '@poposerver/lib/utils/master-data';
import { initPokedexRewards } from '@poposerver/lib/constants/pokedex-reward';
import { initQuestData } from '@poposerver/lib/constants/quest-data';
import { envConfig } from '@poposerver/lib/utils/env';
import { logger } from '@poposerver/lib/utils/logger';
import { registerBroadcaster } from '@poposerver/lib';
import { buildApp } from '../api/app';
import { SocketApp } from '../socket/app';
import { initWeather, startWeatherClock } from './game-loop/weather';
import { startWildSpawnLoop } from './game-loop/wild-spawn';
import { initGameTime, startWorldTickLoop } from './game-loop/world-tick';
import { startJanitorLoops } from './game-loop/janitor';
import { startPositionFlushLoop, flushAllPositions } from './flush/position-flush';

async function boot() {
  try {
    await connectDB('SERVER');
    await connectRedis('SERVER');
    await MasterData.load('SERVER');
    initPokedexRewards();
    initQuestData({ useDevData: envConfig.NODE_ENV === 'DEV' });

    const app = buildApp();
    const server = http.createServer(app);
    const socketApp = new SocketApp(server);
    registerBroadcaster(socketApp);

    await initWeather();
    await initGameTime();

    const stopWeather = startWeatherClock();
    const stopSpawn = startWildSpawnLoop();
    const stopWorldTick = await startWorldTickLoop();
    const stopJanitor = startJanitorLoops();
    const stopFlush = startPositionFlushLoop();

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(envConfig.API_PORT, '0.0.0.0', resolve);
    });
    logger.info(`SERVER (REST + WebSocket) running on port ${envConfig.API_PORT}`);

    let shuttingDown = false;
    const shutdown = async (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      logger.info(`Received ${signal}. Shutting down gracefully...`);
      try {
        stopWeather();
        await stopSpawn();
        stopWorldTick();
        await stopJanitor();
        stopFlush();

        await flushAllPositions();
        await socketApp.close();
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeIdleConnections();
          setTimeout(() => server.closeAllConnections(), 5000).unref();
        });
        await closeRedis();
        logger.info('[Bye] Cleanup finished.');
        process.exit(0);
      } catch (error) {
        logger.error('[Fatal] Error during shutdown:', error);
        process.exit(1);
      }
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (error) {
    logger.error('[FATAL] Failed to start server:', error);
    process.exit(1);
  }
}

boot();

import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { createApp } from './app.js';
import { apiRoutes } from './routes/index.js';

const config = loadConfig();
const pool = createPool(config.db);
const app = createApp({ config, pool, extraRoutes: [apiRoutes] });

app.listen(config.port, () => {
  console.log(`Weekly Planner API listening on port ${config.port}`);
});

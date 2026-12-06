import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db.js';
import { seedCatalog, seedDemo, DEMO_PASSWORD } from './seed.js';
import { createServices } from './services/index.js';

const config = loadConfig({ demoMode: process.argv.includes('--demo') ? true : undefined });
const db = openDatabase(config.dbFile);
const services = createServices({ db, config });

seedCatalog(db);

if (config.adminEmail && config.adminPassword && !db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
  await services.users.create({ email: config.adminEmail.toLowerCase(), displayName: 'Administrator', password: config.adminPassword }, { role: 'admin' });
  console.log(`Created admin account for ${config.adminEmail}`);
}

if (config.demoMode) {
  const seeded = await seedDemo(services);
  if (seeded) console.log(`Demo data created. Sign in as admin@counter.test, agent@counter.test or maya@counter.test with ${DEMO_PASSWORD}`);
}

const app = createApp(services);
app.listen(config.port, () => {
  console.log(`Counter is listening on http://localhost:${config.port}${config.demoMode ? ' (demo mode)' : ''}`);
});

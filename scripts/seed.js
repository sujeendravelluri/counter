// Seeds a local database with the catalog and demo data.
//   npm run seed             adds the catalog and demo data if the database is empty
//   npm run seed -- --reset  deletes data/counter.db first
import fs from 'node:fs';
import { loadConfig } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import { DEMO_PASSWORD, seedCatalog, seedDemo } from '../server/seed.js';
import { createServices } from '../server/services/index.js';

const config = loadConfig({ demoMode: true });

if (process.argv.includes('--reset')) {
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${config.dbFile}${suffix}`, { force: true });
  console.log('Removed the existing database.');
}

const db = openDatabase(config.dbFile);
const services = createServices({ db, config });
seedCatalog(db);
const created = await seedDemo(services);
console.log(created ? `Demo data created. Password for every demo account: ${DEMO_PASSWORD}` : 'Demo data already present, nothing to do.');
db.close();

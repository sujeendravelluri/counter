import { createAudit } from './audit.js';
import { createCart } from './cart.js';
import { createCatalog } from './catalog.js';
import { createCoupons } from './coupons.js';
import { createOrders } from './orders.js';
import { createPayments } from './payments.js';
import { createReports } from './reports.js';
import { createUploads } from './uploads.js';
import { createUsers } from './users.js';

export function createServices({ db, config }) {
  const audit = createAudit({ db });
  const users = createUsers({ db, config, audit });
  const catalog = createCatalog({ db, audit });
  const coupons = createCoupons({ db, audit });
  const cart = createCart({ db, coupons });
  const payments = createPayments({ db, config, audit });
  const orders = createOrders({ db, audit, coupons, payments });
  const reports = createReports({ db, config });
  const uploads = createUploads({ config, users });
  return { db, config, audit, users, catalog, coupons, cart, payments, orders, reports, uploads };
}

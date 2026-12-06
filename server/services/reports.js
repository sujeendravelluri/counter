import { localDateKey } from '../util.js';

const DAY = 86_400_000;

export function createReports({ db, config }) {
  const off = config.tzOffsetMinutes;

  return {
    revenue({ from, to }) {
      const grossRows = db.prepare('SELECT paid_at, total_paise, discount_paise FROM orders WHERE paid_at BETWEEN ? AND ?').all(from, to);
      const refundRows = db.prepare('SELECT refunded_at, total_paise FROM orders WHERE refunded_at BETWEEN ? AND ?').all(from, to);
      const categories = db
        .prepare(
          `SELECT p.category, SUM(oi.unit_price_paise * oi.qty) AS gross
           FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
           WHERE o.paid_at BETWEEN ? AND ? GROUP BY p.category ORDER BY gross DESC`,
        )
        .all(from, to);
      const attempts = db
        .prepare(
          `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'failed'), 0) AS failed
           FROM payment_attempts WHERE created_at BETWEEN ? AND ?`,
        )
        .get(from, to);

      const daily = new Map();
      for (let t = from; t <= to && daily.size < 400; t += DAY) daily.set(localDateKey(t, off), { date: localDateKey(t, off), grossPaise: 0, orders: 0 });
      for (const r of grossRows) {
        const day = daily.get(localDateKey(r.paid_at, off));
        if (day) {
          day.grossPaise += r.total_paise;
          day.orders += 1;
        }
      }

      const grossPaise = grossRows.reduce((s, r) => s + r.total_paise, 0);
      const discountsPaise = grossRows.reduce((s, r) => s + r.discount_paise, 0);
      const refundsPaise = refundRows.reduce((s, r) => s + r.total_paise, 0);
      return {
        range: { from, to },
        totals: {
          grossPaise,
          discountsPaise,
          refundsPaise,
          netPaise: grossPaise - refundsPaise,
          orders: grossRows.length,
          averageOrderPaise: grossRows.length ? Math.round(grossPaise / grossRows.length) : 0,
          paymentAttempts: attempts.total,
          failedAttempts: attempts.failed,
          failureRate: attempts.total ? attempts.failed / attempts.total : 0,
        },
        daily: [...daily.values()],
        categories: categories.map((c) => ({ category: c.category, grossPaise: c.gross })),
      };
    },
  };
}

export function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

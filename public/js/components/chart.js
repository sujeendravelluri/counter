import { h, inr, svg } from '../dom.js';

const W = 760;
const H = 240;
const PAD = { l: 56, r: 8, t: 12, b: 28 };

function niceMax(value) {
  if (value <= 0) return 1;
  const mag = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * mag >= value) return step * mag;
  return 10 * mag;
}

const shortDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const compactInr = (paise) => (paise === 0 ? '0' : inr(paise).replace(/,\d{2},\d{3}$/, '').replace(/(\d+),(\d{3})$/, '$1k').replace(/(\d+)k$/, (m, n) => `${n}k`));

/** Daily revenue as thin bars standing on the baseline, with a tooltip per day and a table alternative. */
export function revenueChart(days) {
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const top = niceMax(Math.max(...days.map((d) => d.grossPaise), 0));
  const slot = plotW / days.length;
  const barW = Math.max(2, Math.min(18, slot * 0.62));
  const y = (v) => PAD.t + plotH - (v / top) * plotH;

  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Daily gross revenue over ${days.length} days` });
  for (let i = 0; i <= 4; i += 1) {
    const v = (top / 4) * i;
    chart.append(
      svg('line', { x1: PAD.l, x2: W - PAD.r, y1: y(v), y2: y(v), stroke: i === 0 ? '#566079' : '#dbe2f1', 'stroke-width': 1 }),
      svg('text', { x: PAD.l - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#566079' }, compactInr(v)),
    );
  }
  const every = Math.max(1, Math.ceil(days.length / 6));
  const tip = h('div', { class: 'tip', hidden: true });
  const bars = [];

  days.forEach((d, i) => {
    const x = PAD.l + i * slot + (slot - barW) / 2;
    const r = Math.min(4, barW / 2);
    const bar = d.grossPaise
      ? svg('path', { d: `M${x} ${y(0)}V${y(d.grossPaise) + r}Q${x} ${y(d.grossPaise)} ${x + r} ${y(d.grossPaise)}H${x + barW - r}Q${x + barW} ${y(d.grossPaise)} ${x + barW} ${y(d.grossPaise) + r}V${y(0)}Z`, fill: '#2b44d6' })
      : null;
    if (bar) chart.append(bar);
    bars.push(bar);
    if (i % every === 0) chart.append(svg('text', { x: x + barW / 2, y: H - 8, 'text-anchor': 'middle', 'font-size': 11, fill: '#566079' }, shortDate(d.date)));
  });

  days.forEach((d, i) => {
    const hit = svg('rect', { x: PAD.l + i * slot, y: PAD.t, width: slot, height: plotH, fill: 'transparent' });
    const show = () => {
      bars.forEach((b, j) => b?.setAttribute('fill', j === i ? '#1f32a8' : '#2b44d6'));
      const box = chart.getBoundingClientRect();
      tip.hidden = false;
      tip.textContent = `${shortDate(d.date)}: ${inr(d.grossPaise)} from ${d.orders} order${d.orders === 1 ? '' : 's'}`;
      tip.style.left = `${((PAD.l + i * slot + slot / 2) / W) * box.width + 16}px`;
      tip.style.top = `${(Math.min(y(d.grossPaise), y(0) - 8) / H) * box.height + 16}px`;
    };
    hit.addEventListener('mouseenter', show);
    hit.addEventListener('mouseleave', () => {
      tip.hidden = true;
      bars.forEach((b) => b?.setAttribute('fill', '#2b44d6'));
    });
    chart.append(hit);
  });

  const table = h('div', { class: 'table-wrap', hidden: true },
    h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Day'), h('th', { class: 'r' }, 'Orders'), h('th', { class: 'r' }, 'Gross'))),
      h('tbody', {}, days.map((d) => h('tr', {}, h('td', {}, shortDate(d.date)), h('td', { class: 'r num' }, String(d.orders)), h('td', { class: 'r num' }, inr(d.grossPaise))))),
    ),
  );
  const plot = h('div', { class: 'chart' }, chart, tip);
  const toggle = h('button', { type: 'button', class: 'link-btn', 'aria-pressed': 'false', onClick: () => {
    const showTable = table.hidden;
    table.hidden = !showTable;
    plot.hidden = showTable;
    toggle.textContent = showTable ? 'View as chart' : 'View as table';
    toggle.setAttribute('aria-pressed', String(showTable));
  } }, 'View as table');
  return h('div', {}, h('div', { class: 'chart-tools' }, h('h3', {}, 'Gross revenue by day'), toggle), plot, table);
}

export function causeBars(byCode, label) {
  const max = Math.max(...byCode.map((c) => c.count), 1);
  return h('div', { class: 'causes' }, byCode.map((c) => {
    const bar = h('div', { class: 'bar', role: 'img', 'aria-label': `${label(c.code)}: ${c.count}` });
    bar.style.setProperty('--w', `${(c.count / max) * 100}%`);
    return h('div', { class: 'cause' }, h('span', {}, label(c.code)), bar, h('span', { class: 'num' }, String(c.count)));
  }));
}

import { mountChrome } from './components/header.js';
import { installAskShortcuts } from './components/intent.js';
import { boot } from './store.js';
import { route, start } from './router.js';
import { account } from './views/account.js';
import { admin } from './views/admin.js';
import { login, signup } from './views/auth.js';
import { cart } from './views/cart.js';
import { compare } from './views/compare.js';
import { home } from './views/home.js';
import { orderDetail, ordersList } from './views/orders.js';
import { shop } from './views/shop.js';
import { notFound } from './views/system.js';

try {
  await boot();
} catch {
  document.getElementById('main').replaceChildren(Object.assign(document.createElement('p'), { textContent: 'Counter could not reach its server. Reload to try again.' }));
  throw new Error('boot failed');
}

route('/', home);
route('/shop', shop);
route('/compare', compare);
route('/cart', cart);
route('/orders', ordersList);
route('/orders/:ref', orderDetail);
route('/account', account);
route('/login', login);
route('/signup', signup);
route('/admin', admin);

mountChrome();
installAskShortcuts();
await start(document.getElementById('main'), notFound);

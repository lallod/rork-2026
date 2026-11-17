import { Purchases } from './sdk.js';
import { MAX_ACTIONS, validateConfiguration, validateCatalog, summarizeCustomer, safeError } from './guards.mjs';

const byId = id => document.getElementById(id);
const identity = document.body.dataset.identity;
let purchases = null, packages = [], actions = 0, attempted = false, stopped = false;
const records = [];
Purchases.setLogHandler(() => {});

function record(action, result) {
  records.push({ at: new Date().toISOString(), action, result });
  byId('results').textContent = JSON.stringify({ identity, sdk: '1.71.0', records }, null, 2);
}

async function run(action, callback) {
  if (stopped) return;
  for (const button of document.querySelectorAll('button')) button.disabled = true;
  try {
    if (++actions > MAX_ACTIONS) throw new Error('ACTION_LIMIT');
    record(action, await callback());
  } catch (error) {
    const code = safeError(error);
    record(action, code);
    if (!['CANCELLED', 'SIMULATED_FAILURE', 'ALREADY_ACTIVE'].includes(code)) stopped = true;
  } finally {
    byId('connect').disabled = attempted || stopped;
    byId('refresh').disabled = !purchases || stopped;
    byId('purchase').disabled = !purchases || packages.length !== 2 || stopped;
    byId('close').disabled = !purchases;
  }
}

byId('connect').onclick = () => run('connect', async () => {
  if (attempted) throw new Error('RESTART_REQUIRED');
  attempted = true;
  const key = validateConfiguration(location.hostname, byId('key').value, identity);
  byId('key').value = '';
  purchases = Purchases.configure({ apiKey: key, appUserId: identity });
  if (!purchases.isSandbox()) throw new Error('SANDBOX_REQUIRED');
  packages = validateCatalog(await purchases.getOfferings());
  const customer = summarizeCustomer(await purchases.getCustomerInfo());
  return { customer, catalog: packages.map(p => ({ package: p.identifier, product: p.product.identifier,
    period: p.product.normalPeriodDuration, price: p.product.price.formattedPrice, currency: p.product.price.currency })) };
});

byId('refresh').onclick = () => run('customer-refresh', async () => summarizeCustomer(await purchases.getCustomerInfo()));
byId('purchase').onclick = () => run('monthly-test', async () => {
  if (!purchases.isSandbox()) throw new Error('SANDBOX_REQUIRED');
  const selected = validateCatalog(await purchases.getOfferings())[0];
  if (selected.product.identifier !== 'monthly') throw new Error('MONTHLY_ONLY');
  if (summarizeCustomer(await purchases.getCustomerInfo()).premium) throw new Error('ALREADY_ACTIVE');
  const result = await purchases.purchase({ rcPackage: selected, skipSuccessPage: true });
  return summarizeCustomer(result.customerInfo);
});
byId('close').onclick = () => {
  purchases?.close();
  purchases = null; packages = []; stopped = true; byId('key').value = '';
  for (const button of document.querySelectorAll('button')) button.disabled = true;
  record('closed', { localSessionClosed: true });
};
record('ready', { configured: false, memberApp: false, realStore: false });

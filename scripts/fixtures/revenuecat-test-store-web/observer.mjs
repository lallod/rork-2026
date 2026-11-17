import { Purchases } from './sdk.js';
import { MAX_ACTIONS, validateConfiguration, summarizeObservedCustomer, safeError } from './guards.mjs';

const byId = id => document.getElementById(id);
const original = document.body.dataset.identity;
const control = document.body.dataset.control;
let purchases = null, current = original, actions = 0, attempted = false, stopped = false;
const records = [];
Purchases.setLogHandler(() => {});

function record(action, result) {
  records.push({ at: new Date().toISOString(), action, result });
  byId('results').textContent = JSON.stringify({ original, control, sdk: '1.71.0', records }, null, 2);
}

function summarize(info, expected) {
  if (purchases.getAppUserId() !== expected) throw new Error('IDENTITY_MISMATCH');
  return summarizeObservedCustomer(info, expected);
}

async function run(action, callback) {
  if (stopped) return;
  for (const button of document.querySelectorAll('button')) button.disabled = true;
  try {
    if (++actions > MAX_ACTIONS) throw new Error('ACTION_LIMIT');
    record(action, await callback());
  } catch (error) {
    stopped = true;
    record(action, safeError(error));
  } finally {
    byId('connect').disabled = attempted || stopped;
    for (const id of ['refresh', 'original', 'control']) byId(id).disabled = !purchases || stopped;
    byId('close').disabled = !purchases;
  }
}

byId('connect').onclick = () => run('connect-existing', async () => {
  if (attempted) throw new Error('RESTART_REQUIRED');
  attempted = true;
  const key = validateConfiguration(location.hostname, byId('key').value, original);
  validateConfiguration(location.hostname, key, control);
  byId('key').value = '';
  if (original === control) throw new Error('IDENTITY_MISMATCH');
  purchases = Purchases.configure({ apiKey: key, appUserId: original });
  if (!purchases.isSandbox()) throw new Error('SANDBOX_REQUIRED');
  return summarize(await purchases.getCustomerInfo(), original);
});
byId('refresh').onclick = () => run('customer-refresh', async () => summarize(await purchases.getCustomerInfo(), current));
for (const [button, identity] of [['original', original], ['control', control]]) {
  byId(button).onclick = () => run('switch-' + button, async () => {
    const result = summarize(await purchases.changeUser(identity), identity);
    current = identity;
    return result;
  });
}
byId('close').onclick = () => {
  purchases?.close(); purchases = null; stopped = true; byId('key').value = '';
  for (const button of document.querySelectorAll('button')) button.disabled = true;
  record('closed', { localSessionClosed: true });
};
record('ready', { memberApp: false, realStore: false, purchaseControl: false });

const http = require('node:http'), net = require('node:net'), readline = require('node:readline');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { Transform } = require('node:stream');
const { device, save } = require('./b01-native-voice-ack-device-20261026.cjs');
const { database, STAGING_REF } = require('./b01-native-voice-ack-fixture-20261026.cjs');
const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, 'b01-native-voice-ack-journal-20261026.json'), 'utf8'));
const HOST = STAGING_REF + '.supabase.co', PORT = 18091;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const print = data => console.log(JSON.stringify(data));
const connections = [], sockets = new Set(), events = [];
let mode = 'pass', denied = 0, rejected = 0, changed = false, reversed = false, finishing = false, input, watchdog;
let releaseActiveGate = () => {}, activeGateJob;
const record = () => ({ at: new Date().toISOString(), mode, denied, rejected, connections });
const log = (event, data = {}) => { const item = { at: new Date().toISOString(), event, ...data }; events.push(item); print(item); };
const droppedBytes = () => connections.reduce((total, item) => total + item.droppedDown, 0);

// TLS remains end-to-end. Only byte counts and timing are retained, never payloads.
class Flow extends Transform {
  constructor(item, direction) { super(); this.item = item; this.direction = direction; }
  _transform(bytes, encoding, done) {
    if (mode === 'hold' || finishing) return done(new Error('Bounded acknowledgement loss'));
    if (this.direction === 'up') { this.item.up += bytes.length; this.push(bytes); }
    else if (mode === 'suppress') this.item.droppedDown += bytes.length;
    else { this.item.down += bytes.length; this.push(bytes); }
    done();
  }
}
const server = http.createServer((req, res) => { denied++; res.writeHead(403); res.end(); });
server.on('connect', (req, client, head) => {
  if (req.url !== HOST + ':443') { denied++; client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
  if (mode !== 'pass') { rejected++; client.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'); return; }
  const item = { id: connections.length + 1, openedAt: new Date().toISOString(), up: 0, down: 0, droppedDown: 0, closedAt: null };
  connections.push(item);
  const remote = net.connect({ host: HOST, port: 443 });
  const up = new Flow(item, 'up'), down = new Flow(item, 'down');
  sockets.add(client); sockets.add(remote);
  const close = () => {
    if (item.closedAt) return;
    item.closedAt = new Date().toISOString();
    client.destroy(); remote.destroy(); up.destroy(); down.destroy(); sockets.delete(client); sockets.delete(remote);
  };
  for (const stream of [client, remote, up, down]) stream.on('error', close);
  client.on('close', close); remote.on('close', close); remote.setTimeout(120000, close);
  remote.on('connect', () => {
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length) up.write(head);
    client.pipe(up).pipe(remote); remote.pipe(down).pipe(client);
  });
});

async function readback() {
  return database(async db => ({
    messages: (await db.query('select id,client_message_id,message_type,media_asset_id,created_at from public.messages where conversation_id=$1 and not(id=any($2::uuid[])) order by created_at', [baseline.conversation, baseline.messages.map(x => x.id)])).rows,
    assets: (await db.query("select id,storage_path,byte_size,created_at from public.media_assets where owner_id=$1 and bucket='message-media' and not(id=any($2::uuid[])) order by created_at", [baseline.state.ids[0], baseline.media.assets.map(x => x.id)])).rows,
    objects: (await db.query("select id,name,created_at from storage.objects where bucket_id='message-media' and name like $1 and not(id=any($2::uuid[])) order by created_at", [baseline.state.ids[0] + '/%', baseline.media.objects.map(x => x.id)])).rows,
  }));
}
async function gateTap(x, y, afterWaiter) {
  assert(Number.isInteger(x) && x > 0 && x < 1080 && Number.isInteger(y) && y > 0 && y < 2400);
  assert(/mCurrentFocus[^\r\n]*com\.kurdlove\.app\//.test(await device('shell', 'dumpsys', 'window')));
  let ready, failure, lockPid;
  const signal = new Promise(resolve => { ready = resolve; });
  const gate = new Promise(resolve => { releaseActiveGate = resolve; });
  activeGateJob = database(async db => {
    await db.query("set local idle_in_transaction_session_timeout='35s'");
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [[...baseline.state.ids].sort().join(':')]);
    lockPid = (await db.query('select pg_backend_pid() as pid')).rows[0].pid;
    log('oneExistingTestPairGateHeld', { lockPid }); ready();
    await Promise.race([gate, sleep(28000)]);
  }, false).catch(error => { failure = error; ready(); });
  try {
    await signal; if (failure) throw failure;
    await device('shell', 'input', 'tap', String(x), String(y));
    log('nativeControlTapped', { x, y });
    const waiter = await database(async db => {
      await db.query('set transaction isolation level read committed');
      const start = Date.now();
      while (Date.now() - start < 18000) {
        await db.query('select pg_stat_clear_snapshot()');
        const rows = (await db.query("select pid,wait_event_type,wait_event,query like '%send_message_idempotent%' as message_send from pg_stat_activity where $1=any(pg_blocking_pids(pid))", [lockPid])).rows.filter(row => row.message_send);
        if (rows.length) return rows;
        await sleep(100);
      }
      throw Error('Native send did not reach the existing pair gate');
    });
    log('nativeSendWaitingAtGate', { waiter });
    if (afterWaiter) await afterWaiter();
    releaseActiveGate(); await activeGateJob; if (failure) throw failure;
    log('pairGateReleased');
  } finally { releaseActiveGate(); if (activeGateJob) await activeGateJob; activeGateJob = null; }
}
async function loseAcknowledgement(x, y) {
  assert.equal(mode, 'pass'); assert(connections.some(c => c.up > 0 && c.down > 0 && !c.closedAt), 'Prove active native routing first');
  assert.equal((await readback()).messages.length, 0);
  const beforeDropped = droppedBytes();
  await gateTap(x, y, async () => {
    const state = await readback();
    assert.equal(state.messages.length, 0); assert.equal(state.assets.length, 1); assert.equal(state.objects.length, 1);
    mode = 'suppress';
    log('allNativeResponseBytesSuppressedBeforeCommit', { server: state, relay: structuredClone(record()) });
  });
  let state;
  const start = Date.now();
  do { state = await readback(); if (state.messages.length) break; await sleep(150); } while (Date.now() - start < 10000);
  assert.equal(state.messages.length, 1, 'Independent read must prove the send committed');
  assert.equal(state.messages[0].message_type, 'voice'); assert.equal(state.assets.length, 1); assert.equal(state.objects.length, 1);
  assert.equal(state.messages[0].media_asset_id, state.assets[0].id); assert(state.messages[0].client_message_id);
  log('committedVoiceObservedWhileResponsesSuppressed', { server: state, relay: structuredClone(record()) });
  for (let i = 0; i < 15 && droppedBytes() === beforeDropped; i++) await sleep(200);
  assert(droppedBytes() > beforeDropped, 'Must observe server bytes withheld from the device');
  mode = 'hold'; for (const socket of sockets) socket.destroy();
  log('nativeConnectionsClosedAfterCommit', { relay: structuredClone(record()) });
  save('ack-cut.json', { taskId: 'B01', project: STAGING_REF, events, serverAtCut: state, payloadsRecorded: false, tlsTerminated: false });
}
async function recover(x, y) {
  assert.equal(mode, 'pass');
  const before = await readback(); assert.equal(before.messages.length, 1);
  await gateTap(x, y);
  await sleep(4000);
  const after = await readback(); assert.deepEqual(after, before, 'Retry must preserve the same single message, asset and object');
  log('nativeRetryPreservedCommittedVoice', { server: after });
  save('ack-retry.json', { taskId: 'B01', project: STAGING_REF, before, after, events, identicalCommittedRecords: true });
}
async function finish(reason) {
  if (finishing) return;
  finishing = true; clearTimeout(watchdog); releaseActiveGate();
  try {
    if (activeGateJob) await activeGateJob;
    if (changed) {
      const host = await device('shell', 'settings', 'get', 'global', 'global_http_proxy_host');
      const port = await device('shell', 'settings', 'get', 'global', 'global_http_proxy_port');
      assert(['127.0.0.1', ''].includes(host) && [String(PORT), '0'].includes(port));
      await device('shell', 'settings', 'put', 'global', 'http_proxy', ':0'); await sleep(750);
      await device('shell', 'settings', 'delete', 'global', 'http_proxy');
    }
    assert.equal(await device('shell', 'settings', 'get', 'global', 'http_proxy'), 'null');
    assert.equal(await device('shell', 'settings', 'get', 'global', 'global_http_proxy_host'), '');
    assert.equal(await device('shell', 'settings', 'get', 'global', 'global_http_proxy_port'), '0');
    if (reversed) await device('reverse', '--remove', 'tcp:' + PORT);
    assert.equal(await device('reverse', '--list'), '');
    save('relay-final.json', { ...record(), reason, androidProxyRestored: true, temporaryReverseRemoved: true, payloadsLogged: false, tlsTerminated: false, bind: '127.0.0.1', allowedAuthority: HOST + ':443' });
    print({ stopped: true, androidProxyRestored: true, reverseRemoved: true });
  } finally { for (const socket of sockets) socket.destroy(); server.close(); input?.close(); }
}
async function main() {
  assert.equal(STAGING_REF, 'jajzwkfwuoxkvisvznet');
  assert.equal(await device('shell', 'settings', 'get', 'global', 'http_proxy'), 'null');
  assert.equal(await device('reverse', '--list'), '');
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(PORT, '127.0.0.1', resolve); });
  await device('reverse', 'tcp:' + PORT, 'tcp:' + PORT); reversed = true;
  changed = true; await device('shell', 'settings', 'put', 'global', 'http_proxy', '127.0.0.1:' + PORT);
  assert.equal(await device('shell', 'settings', 'get', 'global', 'http_proxy'), '127.0.0.1:' + PORT);
  save('relay-start.json', { at: new Date().toISOString(), testProxy: '127.0.0.1:' + PORT, adbReversePort: PORT, payloadsLogged: false, tlsTerminated: false, authority: HOST + ':443' });
  print({ ready: true, proxyConfigured: true });
  watchdog = setTimeout(() => finish('15-minute-bounded-timeout').catch(fail), 15 * 60 * 1000);
  input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  try {
    for await (const line of input) {
      const [command, a, b] = line.trim().split(/\s+/);
      if (command === 'snapshot') print(record());
      else if (command === 'cut') await loseAcknowledgement(Number(a), Number(b));
      else if (command === 'release') { assert.equal(mode, 'hold'); mode = 'pass'; log('nativeNetworkReleased'); }
      else if (command === 'recover') await recover(Number(a), Number(b));
      else if (command === 'finish') { await finish('explicit-closeout'); break; }
    }
  } finally { await finish('stdin-ended'); }
}
function fail(error) { print({ failed: true, type: error.name, detail: error.message.split('\n')[0] }); process.exitCode = 1; }
main().catch(async error => { fail(error); await finish('failed').catch(fail); });

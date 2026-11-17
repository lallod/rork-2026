import probe from '../tmp/c05-hosted-chain-local-20261020/probe.mjs';

const ensure = (ok, name) => { if (!ok) throw new Error(name); };
const origin = 'https://jajzwkfwuoxkvisvznet.supabase.co';
const now = new Date().toISOString();
const b64 = value => btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const key = `${b64({ alg: 'HS256' })}.${b64({ role: 'service_role',
  ref: 'jajzwkfwuoxkvisvznet', exp: 2100000000 })}.${'synthetic'.repeat(8)}`;
const verifier = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))))
  .map(value => value.toString(16).padStart(2, '0')).join('');
const eventId = 'c0500000000000000000000000000000';
let reservations = 0, providerCalls = 0, resolutions = 0;
const handler = probe.createProbeHost({
  env: name => name === 'SUPABASE_URL' ? origin : null,
  serviceKeySha256: verifier, clock: () => now,
  dsn: 'https://00000000000000000000000000000000@o4512229563105280.ingest.de.sentry.io/4512229587681360',
  notBefore: now, expiresAt: new Date(Date.parse(now) + 60000).toISOString(),
  send: async (url, options) => {
    if (url === `${origin}/rest/v1/rpc/service_observe_account_deletion`) {
      return Response.json({ operation: 'account_deletion_worker', observedAt: now,
        scheduleExpected: false, heartbeat: null, queue: { due: 0, failed: 0, staleProcessing: 0 } });
    }
    if (url === `${origin}/rest/v1/rpc/service_reserve_operation_alert`) {
      if (reservations++) return Response.json({ send: false, reason: 'delivery_unconfirmed' });
      return Response.json({ send: true, reason: 'reserved', eventId, environment: 'staging',
        operation: 'account_deletion_worker', code: 'heartbeat_missing', reservedAt: now,
        counts: { due: 0, failed: 0, staleProcessing: 0 } });
    }
    if (url === probe.INGEST) {
      ensure(reservations === 1, 'RESERVE_BEFORE_SEND');
      ensure(Object.keys(options.headers).join(',') === 'content-type', 'NO_CREDENTIAL_FORWARDING');
      const event = JSON.parse(options.body.split('\n')[2]);
      ensure(event.tags.synthetic === 'true' && event.message.startsWith(probe.MARKER), 'TEST_LABEL');
      ensure(event.event_id === eventId, 'EVENT_BINDING'); providerCalls++;
      return Response.json({ id: eventId });
    }
    if (url === `${origin}/rest/v1/rpc/service_resolve_operation_alert`) {
      const input = JSON.parse(options.body);
      ensure(input.target_event_id === eventId && input.outcome === 'accepted', 'RESOLUTION_BINDING');
      resolutions++; return Response.json({ recorded: true, reason: 'recorded' });
    }
    throw new Error('NO_OTHER_DESTINATION');
  },
});
const request = () => new Request(`${origin}/functions/v1/c05-operation-alert`, {
  method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json',
    'x-c05-probe': probe.MARKER }, body: '{"mode":"dispatch"}',
});
const first = await handler(request()), body = await first.json();
ensure(first.status === 200 && body.synthetic && body.delivery.status === 'accepted', 'FIRST_ACCEPTED');
const second = await handler(request()), again = await second.json();
ensure(second.status === 200 && again.delivery.status === 'held', 'DUPLICATE_HELD');
ensure(providerCalls === 1 && resolutions === 1, 'SINGLE_DELIVERY');
console.log(JSON.stringify({ taskId: 'C05', status: 'PASS_DENO_PROBE_BUNDLE',
  runtime: Deno.version.deno, simulatedProviderCalls: providerCalls,
  simulatedResolutionCalls: resolutions, networkPermissions: false, realNetworkCalls: 0 }));

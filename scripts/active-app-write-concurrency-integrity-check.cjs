const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = process.cwd();
const failures = [];

function requireMarkers(file, markers) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  for (const marker of markers) {
    if (!source.includes(marker)) failures.push(`${file} is missing: ${marker}`);
  }
}

function loadTypeScriptModule(file) {
  const filePath = path.join(root, file);
  const compiled = ts.transpileModule(fs.readFileSync(filePath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filePath,
  });
  const moduleRecord = { exports: {} };
  const execute = new Function('exports', 'module', compiled.outputText);
  execute(moduleRecord.exports, moduleRecord);
  return moduleRecord.exports;
}

requireMarkers('supabase/migrations/202608020007_write_concurrency_guards.sql', [
  'create or replace function public.create_dating_conversation',
  'pg_advisory_xact_lock(hashtextextended(pair_lock_key, 0))',
  'create or replace function public.guard_event_rsvp_capacity()',
  'pg_advisory_xact_lock(hashtextextended(new.event_id::text, 0))',
  "raise exception 'Event capacity has been reached.'",
  'create trigger event_rsvps_capacity_guard',
]);

requireMarkers('supabase/migrations/202608020008_dating_pair_concurrency_lock.sql', [
  'create or replace function public.guard_dating_action_pair_concurrency()',
  'pg_advisory_xact_lock(hashtextextended(pair_lock_key, 0))',
  'create trigger dating_actions_pair_concurrency_guard',
]);

requireMarkers('supabase/migrations/202608020009_message_send_idempotency.sql', [
  'client_message_id uuid',
  'messages_sender_client_message_unique_idx',
  'message_attachments_message_unique_idx',
  'create or replace function public.send_message_idempotent(',
  'on conflict (sender_id, client_message_id) where client_message_id is not null',
  'on conflict (message_id) do nothing',
  "raise exception 'Client message id was already used for different content.'",
]);

requireMarkers('supabase/migrations/202608020010_message_attachment_ownership_guard.sql', [
  'ma.owner_id = m.sender_id',
  "raise exception 'Message attachment media asset must be owned by the message sender.'",
  'create trigger messages_client_identity_immutable_guard',
  "guard_activity_identity_immutable('client_message_id')",
]);

requireMarkers('supabase/migrations/202608020011_message_media_owner_retry_access.sql', [
  'storage_message_media_read_conversation_member',
  "bucket_id = 'message-media'",
  '(storage.foldername(name))[1] = (select auth.uid())::text',
  'member.user_id = (select auth.uid())',
]);

requireMarkers('rork-2026-main/expo/lib/messages/messageOutbox.ts', [
  'Crypto.randomUUID()',
  'loadPendingLiveMessages',
  'preparePendingLiveMessage',
  'clearPendingLiveMessage',
  'MAX_PENDING_MESSAGES_PER_CONVERSATION = 50',
  'withOutboxMutation',
  'appendPendingQueueItem',
  'removePendingQueueItem',
]);

requireMarkers('rork-2026-main/expo/lib/messages/messageOutboxQueue.ts', [
  'appendPendingQueueItem',
  'removePendingQueueItem',
  'queue: [...queue, item]',
]);

requireMarkers('rork-2026-main/expo/app/(tabs)/messages/chat.tsx', [
  'preparePendingLiveMessage(liveCurrentUserId',
  'clientMessageId: pending.clientMessageId',
  'const messageForeground = useMessageForeground()',
  'messageForeground.isCurrent()',
  'window.addEventListener("online"',
  'for (const pending of pendingMessages)',
]);

requireMarkers('rork-2026-main/expo/lib/messages/useMessageForeground.ts', [
  'AppState.addEventListener("change"',
  'AppState.addEventListener("blur"',
  'AppState.addEventListener("focus"',
  'current.current === snapshot',
]);

requireMarkers('scripts/supabase-target-full-lifecycle-smoke.cjs', [
  'capacityContenderCount = 12',
  'capacityPlaces = 5',
  'concurrentCommentCount = 8',
  'concurrentPostReactionCount = 12',
  'concurrentStoryReactionCount = 12',
  'Concurrent RSVP capacity did not accept exactly one attendee',
  'Multi-user RSVP contention did not fill exactly the available places',
  'A retry entered an event that was already full',
  'One freed event place was not assigned exactly once',
  'multiUserCapacityContention: await runMultiUserEventCapacity',
  'concurrentConversationCount = 12',
  'concurrentMessageCount = 16',
  'idempotentRetryCount = 12',
  'attachmentRetryCount = 8',
  'reconnectWaveCount = 8',
  'reconnectAttemptsPerMessage = 3',
  'refreshSession(deviceASession.refresh_token, a.id)',
  'Multi-session reconnect soak did not persist exactly one row per logical message',
  'A repeated media upload created duplicate storage objects',
  'mixedSurfaceWaveCount = 12',
  'mixedWritesPerWave = 10',
  'mixedReadsPerWave = 6',
  'Mixed all-surface soak persisted missing or duplicate final state',
  'result.mixedAllSurfaceSoak',
  'Concurrent retries persisted duplicate messages',
  'Attachment retries did not persist exactly one message and one attachment',
  'A message sender could attach media owned by another user',
  'concurrentDatingActionCount = 12',
  'reciprocalDatingResults = await Promise.all',
  'Simultaneous reciprocal dating actions did not create a match',
  'Concurrent dating actions persisted duplicate state',
]);

requireMarkers('scripts/sql/write-concurrency-read-scan.sql', [
  'duplicate_conversation_pairs',
  'duplicate_active_match_pairs',
  'over_capacity_events',
]);

requireMarkers('scripts/sql/message-idempotency-read-scan.sql', [
  'duplicate_sender_client_message_groups',
  'duplicate_message_attachment_groups',
  'orphaned_message_attachments',
  'cross_owner_message_attachments',
]);

requireMarkers('scripts/sql/full-lifecycle-cleanup-read-scan.sql', [
  'lifecycle_auth_users',
  'lifecycle_profiles',
  'orphaned_lifecycle_storage_objects',
]);

try {
  const { appendPendingQueueItem, removePendingQueueItem } = loadTypeScriptModule('rork-2026-main/expo/lib/messages/messageOutboxQueue.ts');
  const first = { clientMessageId: 'a', fingerprint: 'first' };
  const second = { clientMessageId: 'b', fingerprint: 'second' };
  const third = { clientMessageId: 'c', fingerprint: 'third' };
  let queue = appendPendingQueueItem([], first, 50).queue;
  queue = appendPendingQueueItem(queue, second, 50).queue;
  queue = appendPendingQueueItem(queue, third, 50).queue;
  const duplicate = appendPendingQueueItem(queue, { clientMessageId: 'duplicate', fingerprint: 'second' }, 50);
  if (duplicate.appended || duplicate.item.clientMessageId !== 'b' || duplicate.queue !== queue) {
    failures.push('Message outbox queue did not deduplicate a pending fingerprint.');
  }
  const removed = removePendingQueueItem(queue, 'b');
  if (!removed.removed || removed.queue.map((item) => item.clientMessageId).join(',') !== 'a,c') {
    failures.push('Message outbox queue did not preserve order after clearing a middle item.');
  }
  let fullQueue = [];
  for (let index = 0; index < 50; index += 1) {
    fullQueue = appendPendingQueueItem(fullQueue, { clientMessageId: String(index), fingerprint: String(index) }, 50).queue;
  }
  try {
    appendPendingQueueItem(fullQueue, { clientMessageId: 'overflow', fingerprint: 'overflow' }, 50);
    failures.push('Message outbox queue did not enforce its bounded capacity.');
  } catch (error) {
    if (!String(error?.message).includes('Too many pending messages')) throw error;
  }
} catch (error) {
  failures.push(`Message outbox executable queue check failed: ${error instanceof Error ? error.message : String(error)}`);
}

if (failures.length) {
  console.error('Active app write-concurrency integrity check failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('Write-concurrency source markers and pure outbox queue cases passed. This does not prove deployed capacity enforcement, concurrent database writes, client retry safety or complete lifecycle behavior; run the separate behavior checks and approved isolated database tests.');

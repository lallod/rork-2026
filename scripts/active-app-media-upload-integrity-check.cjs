const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = process.cwd();
const failures = [];

function source(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}

function requireMarkers(file, markers) {
  const contents = source(file);
  for (const marker of markers) {
    if (!contents.includes(marker)) failures.push(`${file} is missing: ${marker}`);
  }
}

function loadTypeScriptModule(file) {
  const filePath = path.join(root, file);
  const compiled = ts.transpileModule(source(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filePath,
  });
  const moduleRecord = { exports: {} };
  const execute = new Function('exports', 'module', compiled.outputText);
  execute(moduleRecord.exports, moduleRecord);
  return moduleRecord.exports;
}

function bypassesMediaWriter(contents) {
  const tree = ts.createSourceFile('media.ts', contents, ts.ScriptTarget.Latest, true);
  let bypass = false;
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && node.expression.name.text === 'from' && node.arguments[0] && ts.isStringLiteral(node.arguments[0])
      && node.arguments[0].text === 'media_assets') {
      const methods = [];
      let cursor = node;
      while (ts.isPropertyAccessExpression(cursor.parent) && cursor.parent.expression === cursor
        && ts.isCallExpression(cursor.parent.parent) && cursor.parent.parent.expression === cursor.parent) {
        methods.push(cursor.parent.name.text);
        cursor = cursor.parent.parent;
      }
      const readMethods = new Set(['select', 'eq', 'is', 'in', 'order', 'limit', 'single', 'maybeSingle']);
      if (methods[0] !== 'select' || methods.some(method => !readMethods.has(method))) bypass = true;
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return bypass;
}

async function main() {
  for (const [code, expected] of [
    ['client.from("media_assets").select("id").eq("id", id).maybeSingle()', false],
    ["client.from('media_assets').insert(payload).select('id')", true],
    ['client.from("media_assets").update(payload).eq("id", id)', true],
    ['client.from("media_assets").delete().eq("id", id)', true],
    ['client.from("media_assets").upsert(payload)', true],
    ['client.from("media_assets").select("id").update(payload)', true],
    ['const alias = client.from("media_assets")', true],
  ]) {
    if (bypassesMediaWriter(code) !== expected) failures.push('Media writer guard regression: ' + code);
  }
  const mediaModules = [
    'profilePhotos.ts',
    'postMedia.ts',
    'storyMedia.ts',
    'serviceMedia.ts',
    'eventMedia.ts',
    'messageMedia.ts',
    'reportMedia.ts',
    'profileVerification.ts',
  ];
  for (const name of mediaModules) {
    const file = `rork-2026-main/expo/lib/supabase/${name}`;
    requireMarkers(file, ['uploadMediaAsset({']);
    if (bypassesMediaWriter(source(file))) {
      failures.push(`${file} bypasses the shared recoverable media upload helper.`);
    }
  }

  requireMarkers('rork-2026-main/expo/lib/media/storage.ts', [
    'trackPendingMediaUpload(ownerId, bucket, path)',
    'runCompensatingMediaUpload({',
    '.eq("storage_path", uploaded.path)',
    'if (!reconcileError && committedAsset?.id)',
    'client.storage.from(bucket).remove([uploaded.path])',
    'client = supabase',
    'uploaded.length > 0 && canRollback()',
    'clearPendingMediaUpload(bucket, path).catch(() => undefined)',
    'markMediaUploadActive(bucket, path)',
    'clearMediaUploadActive(bucket, path)',
  ]);
  requireMarkers('rork-2026-main/expo/lib/media/composerImageUpload.ts', [
    'JSON.stringify([ownerId, bucket, slot, uri]) : JSON.stringify([ownerId, bucket, uri])',
    'publicationAttemptId(attempts, key)',
    'withPublicationAccount(ownerId',
    'resume: { assetId, client: account.client, assertCurrent',
    'await inspectAsset(true)',
    'return { id: uploaded.id, path, url: "" }',
  ]);
  requireMarkers('rork-2026-main/expo/app/create-post.tsx', [
    'uploadAttempts = useRef(new Map<string, string>())',
    'uploadComposerImage({',
    'const storyCreation = useDirectStory(currentUser, isStoryMode ? liveCurrentUserId : "", queryClient, allowStoryExit)',
    'await storyCreation.publishSelectedStory(mediaAttachments[0])',
    'bucket: "post-media", isCurrent: account.isCurrent',
  ]);
  requireMarkers('rork-2026-main/expo/lib/stories/useDirectStory.ts', [
    'storyImages.active && account.isCurrent()',
    'await createDirectStoryFromUri({ currentUser, dataSourceMode, liveCurrentUserId, queryClient, uri: attempt.uri, attempt, isCurrent,',
  ]);
  for (const file of ['create-event.tsx', 'create-service-profile.tsx']) {
    requireMarkers(`rork-2026-main/expo/app/${file}`, [
      'uploadAttempts = useRef(new Map<string, string>())',
      'uploadComposerImage({ attempts: uploadAttempts.current, ownerId: liveCurrentUserId',
      'isCurrent: account.isCurrent',
    ]);
  }
  requireMarkers('rork-2026-main/expo/app/create-service-profile.tsx', [
    'bucket: "service-media", slot: "logo"',
    'bucket: "service-media", slot: "cover"',
    'bucket: "service-media", slot: "gallery"',
    'await fetchLiveServiceProvider(createdProvider.id)',
  ]);
  requireMarkers('rork-2026-main/expo/lib/media/mediaUploadRecovery.ts', [
    'supabase.auth.getSession()',
    '.eq("storage_path", item.path)',
    'client.storage.from(item.bucket).remove([item.path])',
    'withPublicationAccount(userId',
    'if (item.bucket === "reports-media") continue;',
    'if (!linkedReport?.id) continue;',
  ]);
  requireMarkers('rork-2026-main/expo/app/_layout.tsx', [
    'recoverPendingMediaUploads()',
    'AppState.addEventListener("change"',
    'window.addEventListener("online", recoverUploads)',
  ]);
  requireMarkers('rork-2026-main/expo/lib/supabase/mediaUrls.ts', [
    'for (let attempt = 0; attempt < 3; attempt += 1)',
    '250 * (attempt + 1)',
  ]);
  requireMarkers('rork-2026-main/expo/lib/supabase/profilePhotos.ts', [
    'supabase.auth.getUser(accessToken)',
    'authenticatedProfilePhotoOwnerId(userId, account.accessToken)',
    'uploadSupabaseProfilePhotoForOwner(ownerId',
  ]);
  requireMarkers('scripts/supabase-target-full-lifecycle-smoke.cjs', [
    'verifyInterruptedUploadRecoveryPolicy',
    'Interrupted upload fixture was not an orphaned storage object',
    'Authenticated upload recovery could not remove its orphaned storage object',
    'result.interruptedMediaUploadRecovery',
  ]);

  try {
    const { runCompensatingMediaUpload } = loadTypeScriptModule('rork-2026-main/expo/lib/media/mediaUploadTransaction.ts');
    const calls = [];
    const success = await runCompensatingMediaUpload({
      upload: async () => { calls.push('upload'); return { path: 'ok' }; },
      persist: async (uploaded) => { calls.push(`persist:${uploaded.path}`); return 'saved'; },
      rollback: async () => { calls.push('rollback'); },
    });
    if (success !== 'saved' || calls.join(',') !== 'upload,persist:ok') {
      failures.push('Successful media transaction did not preserve the uploaded asset without rollback.');
    }

    const rollbackCalls = [];
    try {
      await runCompensatingMediaUpload({
        upload: async () => ({ path: 'orphan-risk' }),
        persist: async () => { throw new Error('metadata unavailable'); },
        rollback: async (uploaded) => { rollbackCalls.push(uploaded.path); },
      });
      failures.push('Metadata failure did not reject the media transaction.');
    } catch (error) {
      if (!String(error?.message).includes('metadata unavailable')) throw error;
    }
    if (rollbackCalls.join(',') !== 'orphan-risk') {
      failures.push('Metadata failure did not rollback exactly the uploaded object.');
    }

    let rolledBackBeforeUpload = false;
    try {
      await runCompensatingMediaUpload({
        upload: async () => { throw new Error('offline before upload'); },
        persist: async () => 'never',
        rollback: async () => { rolledBackBeforeUpload = true; },
      });
    } catch (error) {
      if (!String(error?.message).includes('offline before upload')) throw error;
    }
    if (rolledBackBeforeUpload) failures.push('A failed upload incorrectly ran object rollback.');

    try {
      await runCompensatingMediaUpload({
        upload: async () => ({ path: 'cleanup-failure' }),
        persist: async () => { throw new Error('metadata failed'); },
        rollback: async () => { throw new Error('storage offline'); },
      });
      failures.push('Combined metadata and cleanup failure did not reject.');
    } catch (error) {
      const message = String(error?.message);
      if (!message.includes('metadata failed') || !message.includes('storage offline')) {
        failures.push('Combined failure hid either the primary error or cleanup error.');
      }
    }
  } catch (error) {
    failures.push(`Executable media transaction check failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    const {
      appendPendingMediaUpload,
      removePendingMediaUpload,
      markMediaUploadActive,
      clearMediaUploadActive,
      isMediaUploadActive,
      MAX_PENDING_MEDIA_UPLOADS,
    } = loadTypeScriptModule('rork-2026-main/expo/lib/media/mediaUploadRecoveryQueue.ts');
    const first = { version: 1, userId: 'user-a', bucket: 'post-media', path: 'user-a/first.jpg', createdAt: 'now' };
    let queue = appendPendingMediaUpload([], first).queue;
    const duplicate = appendPendingMediaUpload(queue, { ...first, createdAt: 'later' });
    if (duplicate.appended || duplicate.queue !== queue) failures.push('Media recovery queue did not deduplicate bucket/path identity.');
    const removed = removePendingMediaUpload(queue, first.bucket, first.path);
    if (!removed.removed || removed.queue.length !== 0) failures.push('Media recovery queue did not clear a completed upload.');
    markMediaUploadActive(first.bucket, first.path);
    if (!isMediaUploadActive(first.bucket, first.path)) failures.push('In-flight media upload was not protected from resume recovery.');
    clearMediaUploadActive(first.bucket, first.path);
    if (isMediaUploadActive(first.bucket, first.path)) failures.push('Completed media upload remained protected from later recovery.');

    queue = [];
    for (let index = 0; index < MAX_PENDING_MEDIA_UPLOADS; index += 1) {
      queue = appendPendingMediaUpload(queue, { ...first, path: `user-a/${index}.jpg` }).queue;
    }
    try {
      appendPendingMediaUpload(queue, { ...first, path: 'user-a/overflow.jpg' });
      failures.push('Media recovery queue did not enforce its bounded capacity.');
    } catch (error) {
      if (!String(error?.message).includes('Too many unfinished media uploads')) throw error;
    }
  } catch (error) {
    failures.push(`Executable media recovery queue check failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (failures.length) {
    console.error('Active app media-upload integrity check failed:');
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log('Active app media-upload integrity check passed: shared upload entry points retained; verification/direct stories use journaled resume and the composer uses mounted-draft resume. Private report evidence is retained on uncertainty and explicit cleanup is handed to the server queue. Other uploaders keep their existing compensation contract.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

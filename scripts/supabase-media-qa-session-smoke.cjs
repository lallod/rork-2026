const { Entry } = require("@napi-rs/keyring");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("Invalid Supabase target project ref");

const baseUrl = `https://${projectRef}.supabase.co`;
const anonKey = new Entry("kurdlove-supabase-anon", projectRef).getPassword();
if (!anonKey) throw new Error("Supabase anonymous key is unavailable");

const accounts = [
  { label: "QA-01", email: "kurdish.designer+qa01@gmail.com", expectedEnabled: true },
  { label: "QA-02", email: "kurdish.designer+qa02@gmail.com", expectedEnabled: true },
  { label: "QA-03", email: "kurdish.designer+qa03@gmail.com", expectedEnabled: false },
];

async function request(path, accessToken, init = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      apikey: anonKey,
      "content-type": "application/json",
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      ...init.headers,
    },
  });
}

async function readJson(response) {
  return response.json().catch(() => ({}));
}

async function signIn(account) {
  const password = new Entry(`kurdlove-qa-password-${projectRef}`, account.email).getPassword();
  if (!password) throw new Error(`${account.label} password is unavailable`);
  const response = await request("/auth/v1/token?grant_type=password", "", {
    method: "POST",
    body: JSON.stringify({ email: account.email, password }),
  });
  const session = await readJson(response);
  if (!response.ok || !session.access_token || !session.user?.id) {
    throw new Error(`${account.label} could not sign in`);
  }
  return { accessToken: session.access_token, userId: session.user.id };
}

async function checkAccount(account) {
  const session = await signIn(account);
  try {
    const flagResponse = await request("/rest/v1/rpc/media_feature_enabled", session.accessToken, {
      method: "POST",
      body: JSON.stringify({ target_key: "media_pipeline_v2" }),
    });
    const enabled = await readJson(flagResponse);
    if (!flagResponse.ok || enabled !== account.expectedEnabled) {
      throw new Error(`${account.label} received an unexpected media rollout state`);
    }

    if (!account.expectedEnabled) {
      return { label: account.label, enabled: false, resolvedPhotos: 0, signedUrlsReachable: 0 };
    }

    const photoResponse = await request(
      `/rest/v1/profile_photos?select=id,storage_path&user_id=eq.${encodeURIComponent(session.userId)}&status=eq.approved&deleted_at=is.null&order=is_primary.desc,sort_order.asc`,
      session.accessToken,
    );
    const photos = await readJson(photoResponse);
    if (!photoResponse.ok || !Array.isArray(photos) || photos.length < 1) {
      throw new Error(`${account.label} has no readable approved profile photos`);
    }

    const storagePaths = photos.map((photo) => photo.storage_path).filter(Boolean);
    if (storagePaths.length !== photos.length) {
      throw new Error(`${account.label} has an incomplete profile photo storage reference`);
    }
    const replacementResponse = await request(
      "/rest/v1/rpc/commit_profile_photo_replacement",
      session.accessToken,
      {
        method: "POST",
        body: JSON.stringify({ storage_paths_value: storagePaths }),
      },
    );
    const replacement = await readJson(replacementResponse);
    if (!replacementResponse.ok || !Array.isArray(replacement) || replacement.length !== photos.length) {
      throw new Error(`${account.label} could not atomically publish its profile photos`);
    }
    if (replacement.filter((photo) => photo.is_primary === true).length !== 1) {
      throw new Error(`${account.label} profile photo replacement did not preserve one primary photo`);
    }

    const resolverResponse = await request("/functions/v1/resolve-profile-media", session.accessToken, {
      method: "POST",
      body: JSON.stringify({ photoIds: photos.map((photo) => photo.id), kind: "card" }),
    });
    const resolverBody = await readJson(resolverResponse);
    const media = resolverBody?.media;
    if (!resolverResponse.ok || !Array.isArray(media) || media.length !== photos.length) {
      throw new Error(`${account.label} did not resolve every profile photo`);
    }
    const serialized = JSON.stringify(resolverBody);
    if (/storage_path|storagePath|bucket/i.test(serialized)) {
      throw new Error(`${account.label} resolver response exposed internal Storage metadata`);
    }

    let signedUrlsReachable = 0;
    for (const item of media) {
      if (item.variantKind !== "card" || !/^https:\/\//iu.test(item.url || "")) {
        throw new Error(`${account.label} received an invalid card variant`);
      }
      const imageResponse = await fetch(item.url, { headers: { range: "bytes=0-0" } });
      if (!imageResponse.ok || !/^image\//iu.test(imageResponse.headers.get("content-type") || "")) {
        throw new Error(`${account.label} received an unreachable signed image URL`);
      }
      signedUrlsReachable += 1;
    }

    return {
      label: account.label,
      enabled: true,
      replacementCommitted: replacement.length,
      resolvedPhotos: media.length,
      signedUrlsReachable,
    };
  } finally {
    await request("/auth/v1/logout", session.accessToken, { method: "POST" }).catch(() => undefined);
  }
}

async function main() {
  const results = [];
  for (const account of accounts) results.push(await checkAccount(account));
  console.log(JSON.stringify({ ok: true, projectRef, results }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

function assessInventory(localFunctions, remoteFunctions) {
  if (!Array.isArray(localFunctions) || !localFunctions.length || localFunctions.some((slug) => typeof slug !== 'string' || !slug) || new Set(localFunctions).size !== localFunctions.length) {
    throw new Error('Expected a non-empty unique local function inventory');
  }
  if (!Array.isArray(remoteFunctions)) throw new Error('Expected a JSON array from the function inventory');
  const remoteBySlug = new Map();
  for (const item of remoteFunctions) {
    if (!item || typeof item.slug !== 'string' || typeof item.status !== 'string' || remoteBySlug.has(item.slug)) {
      throw new Error('Invalid or duplicate function inventory entry');
    }
    remoteBySlug.set(item.slug, item);
  }
  const results = localFunctions.map((slug) => {
    const entry = remoteBySlug.get(slug);
    return { slug, deployed: entry?.status === 'ACTIVE', status: entry?.status ?? 'MISSING', version: entry?.version ?? null };
  });
  const missing = results.filter((result) => !result.deployed);
  return { ok: missing.length === 0, localCount: localFunctions.length, deployedCount: results.length - missing.length, missing, results };
}

module.exports = { assessInventory };

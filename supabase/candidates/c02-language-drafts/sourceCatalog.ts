import { createDatabaseTextDraftBinding } from "../../../packages/shared/src/databaseTextDraft";
import { checkedProfileChoiceSource } from "../../../packages/shared/src/profileChoiceReview";
import { checkedAppContentSource } from "../../../packages/shared/src/appContentReview";

type Query = (sql: string, parameters?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
type Scope = { environment: "local-fixture" | "staging"; project: string; sourceLocale: "en-US" };
type Binding = Awaited<ReturnType<typeof createDatabaseTextDraftBinding>>;
type Catalog = ReturnType<Binding["composeCatalog"]>;
type Seed = Pick<Catalog, "locale" | "catalogHash" | "mappingHash" | "entries" | "draftEnabled">;
type Sources = { profileChoices: ReturnType<typeof checkedProfileChoiceSource>; appContent: ReturnType<typeof checkedAppContentSource> };
type Registry = { locale: string; catalog_id: string; draft_enabled: boolean; catalog_hash: string; mapping_hash: string; entries: Catalog["entries"] };
const LOCALES = ["en-US", "ckb-IQ"] as const;
const STAGING = "jajzwkfwuoxkvisvznet";
const encoder = new TextEncoder();
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const stable = (value: unknown): string => JSON.stringify(value, (_, item) => item && typeof item === "object" && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
const digest = async (value: unknown) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(stable(value)))),
  byte => byte.toString(16).padStart(2, "0")).join("");
const invalid = (message: string): never => { throw new Error(message); };
const SOURCES = [
  { name: "groups", table: "profile_option_groups", columns: "id,slug,label,description,active,sort_order", limit: 200, where: "" },
  { name: "options", table: "profile_options", columns: "id,group_slug,value,label,keywords,active,sort_order", limit: 5000, where: "" },
  { name: "blocks", table: "app_content_blocks", columns: "id,slug,area,title,body,cta_label,cta_target,image_key,locale,active,sort_order", limit: 2000,
    where: "where locale in ('en','en-US')" },
] as const;

async function rows(query: Query, sql: string, parameters: unknown[] = []) { return (await query(sql, parameters)).rows; }
async function readSources(query: Query, scope: Scope, capturedAt: string): Promise<Sources> {
  const result: Record<string, unknown[]> = {};
  for (const source of SOURCES) {
    // Bound both row count and bytes before materializing source text in the process.
    const selection = `select ${source.columns} from public.${source.table} ${source.where} order by id limit ${source.limit + 1}`;
    const bounds = (await rows(query, `select count(*)::int as count, coalesce(sum(octet_length(row_to_json(s)::text)),0)::text as bytes from (${selection}) s`))[0];
    if (!bounds || !Number.isInteger(Number(bounds.count)) || Number(bounds.count) < 0 || Number(bounds.count) > source.limit
      || !Number.isFinite(Number(bounds.bytes)) || Number(bounds.bytes) < 0 || Number(bounds.bytes) > 8 * 1024 * 1024) invalid("Database source exceeds review bounds.");
    result[source.name] = (await rows(query, selection));
    if (result[source.name].length !== Number(bounds.count)) invalid("Inconsistent database source snapshot.");
  }
  return {
    profileChoices: checkedProfileChoiceSource({ format: "kurdlove.profile-choice-source.v1", scope, capturedAt, groups: result.groups, options: result.options }),
    appContent: checkedAppContentSource({ format: "kurdlove.app-content-source.v1", scope, capturedAt, blocks: result.blocks }),
  };
}

async function readRegistry(query: Query): Promise<Registry[]> {
  const result = await rows(query, `select r.locale,r.catalog_id::text,r.draft_enabled,c.catalog_hash,c.mapping_hash,
    case when octet_length(c.entries::text)<=16777216 then c.entries else null end as entries
    from language_private.registry r join language_private.catalog_versions c on c.id=r.catalog_id and c.locale=r.locale
    where r.locale in ('en-US','ckb-IQ') order by r.locale`);
  if (result.some(row => row.draft_enabled !== false || !row.entries)) invalid("Catalog is active or exceeds preparation bounds.");
  if (result.length !== 0 && result.length !== 2) invalid("Both locale registries must be present or both absent.");
  return result as Registry[];
}

async function begin(query: Query, readOnly: boolean) {
  await query(`begin isolation level repeatable read ${readOnly ? "read only" : "read write"}`);
  await query("set local statement_timeout='15s'");
  await query("set local lock_timeout='3s'");
  await query("set local row_security=off");
  if (!readOnly) {
    // Acquire locks before the first SELECT establishes the repeatable-read snapshot.
    await query("lock table public.profile_option_groups,public.profile_options,public.app_content_blocks in share mode");
    await query("lock table language_private.catalog_versions,language_private.registry in share row exclusive mode");
  }
  const state = (await rows(query, `select current_user as actor,current_setting('transaction_isolation') as isolation,
    current_setting('transaction_read_only') as readonly`))[0];
  if (state?.actor !== "postgres" || state.isolation !== "repeatable read" || state.readonly !== (readOnly ? "on" : "off")) {
    invalid("Source preparation requires a dedicated owner transaction.");
  }
}

type Internal = { sources: Sources; registry: Registry[]; catalogs: Catalog[]; preparedAt: number };
export type SourcePreparation = { format: "kurdlove.database-source-preparation.v1"; sources: Sources; catalogs: Catalog[];
  registryFingerprint: string; sourceFingerprint: string; registration: "not-applied"; activation: "not-requested" };

// Internal tooling only. The caller must own an exclusive, idle connection and verify its TLS/project target.
// No uploaded snapshot, browser caller, credential, live connector or commit path is accepted here.
export function createDatabaseSourcePreparation(query: Query, scopeInput: Scope) {
  const scope = copy(scopeInput), prepared = new WeakMap<SourcePreparation, Internal>();
  if (scope.sourceLocale !== "en-US" || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(scope.project)
    || !["local-fixture", "staging"].includes(scope.environment)
    || scope.environment === "staging" && scope.project !== STAGING) invalid("Unsupported source preparation target.");
  let busy = false, unusable = false;
  async function transaction<T>(readOnly: boolean, action: () => Promise<T>): Promise<T> {
    if (unusable) invalid("Connection must be discarded after unconfirmed rollback.");
    if (busy) invalid("Source preparation already running on this connection.");
    busy = true;
    try {
      await begin(query, readOnly);
      return await action();
    } finally {
      try { await query("rollback"); }
      catch { unusable = true; invalid("Rollback unconfirmed. Discard the connection; no automatic retry."); }
      finally { busy = false; }
    }
  }
  async function prepare(seedInput: readonly Seed[]): Promise<SourcePreparation> {
    // Bootstrap seeds come from the checked repository catalog builder, never an uploaded source file.
    const seeds = copy(seedInput);
    if (seeds.length !== 2 || LOCALES.some(locale => seeds.filter(seed => seed.locale === locale).length !== 1)
      || seeds.some(seed => seed.draftEnabled !== false)) invalid("Two disabled bootstrap catalogs are required.");
    const snapshot = await transaction(true, async () => {
      const capturedAt = (await rows(query, "select to_char(transaction_timestamp() at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') as captured"))[0]?.captured;
      if (typeof capturedAt !== "string") invalid("Database capture time unavailable.");
      const sources = await readSources(query, scope, capturedAt as string);
      return { sources, registry: await readRegistry(query) };
    });
    const catalogs = [] as Catalog[];
    for (const locale of LOCALES) {
      const registered = snapshot.registry.find(row => row.locale === locale), seed = seeds.find(row => row.locale === locale)!;
      const base = registered ? { locale, catalogHash: registered.catalog_hash, mappingHash: registered.mapping_hash }
        : { locale, catalogHash: seed.catalogHash, mappingHash: seed.mappingHash };
      const binding = await createDatabaseTextDraftBinding(snapshot.sources, base);
      // Composition rejects existing dynamic-ID collisions rather than discarding prior reviewed text.
      catalogs.push(binding.composeCatalog({ base, entries: registered?.entries ?? seed.entries }));
    }
    const publicValue: SourcePreparation = { format: "kurdlove.database-source-preparation.v1", sources: copy(snapshot.sources), catalogs: copy(catalogs),
      registryFingerprint: await digest(snapshot.registry), sourceFingerprint: await digest(snapshot.sources), registration: "not-applied", activation: "not-requested" };
    prepared.set(publicValue, { ...snapshot, catalogs, preparedAt: Date.now() });
    return publicValue;
  }
  async function rehearse(value: SourcePreparation) {
    const internal = prepared.get(value);
    if (!internal || Date.now() - internal.preparedAt > 30 * 60 * 1000 || Date.now() < internal.preparedAt) invalid("Preparation missing or expired. Read sources again.");
    const snapshot = internal!;
    const result = await transaction(false, async () => {
      const fresh = await readSources(query, scope, snapshot.sources.profileChoices.capturedAt);
      if (stable(fresh) !== stable(snapshot.sources) || stable(await readRegistry(query)) !== stable(snapshot.registry)) invalid("Source or catalog changed. Prepare again.");
      const registered: { locale: string; catalogId: string; entries: number }[] = [];
      for (const catalog of snapshot.catalogs) {
        const existing = (await rows(query, `select id::text,entries from language_private.catalog_versions
          where locale=$1 and catalog_hash=$2 and mapping_hash=$3`, [catalog.locale, catalog.catalogHash, catalog.mappingHash]))[0];
        if (existing && stable(existing.entries) !== stable(catalog.entries)) invalid("Immutable catalog identity collision.");
        const row = existing ?? (await rows(query, `insert into language_private.catalog_versions(locale,catalog_hash,mapping_hash,entries)
          values($1,$2,$3,$4::jsonb) returning id::text`, [catalog.locale, catalog.catalogHash, catalog.mappingHash, JSON.stringify(catalog.entries)]))[0];
        if (typeof row?.id !== "string") invalid("Catalog registration not confirmed.");
        await query(`insert into language_private.registry(locale,catalog_id,draft_enabled) values($1,$2::uuid,false)
          on conflict(locale) do update set catalog_id=excluded.catalog_id where language_private.registry.draft_enabled=false`, [catalog.locale, row.id]);
        registered.push({ locale: catalog.locale, catalogId: row.id as string, entries: Object.keys(catalog.entries).length });
      }
      const after = await readRegistry(query);
      for (const catalog of snapshot.catalogs) {
        const actual = after.find(row => row.locale === catalog.locale);
        if (!actual || actual.catalog_hash !== catalog.catalogHash || actual.mapping_hash !== catalog.mappingHash
          || stable(actual.entries) !== stable(catalog.entries)) invalid("Catalog registration readback failed.");
      }
      return registered;
    });
    return { registration: "rolled-back" as const, activation: "not-requested" as const, locales: result };
  }
  return { prepare, rehearse };
}

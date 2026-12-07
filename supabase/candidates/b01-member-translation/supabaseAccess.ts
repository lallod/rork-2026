import { buildTranslationPilotRequest } from "./pilotContract.ts";
import { runMemberTranslationBoundary, type MemberTranslationPorts } from "./memberBoundary.ts";
import { translationField } from "./contentFields.ts";

// Inactive server adapter. No route, environment reads, refresh tokens or deployment.
type Reference = Parameters<MemberTranslationPorts["readAuthorizedContent"]>[1];
type ProviderOptions = Parameters<typeof runMemberTranslationBoundary>[2];
export type TranslationDocument = Readonly<{ id: string; kind: string; field: string; text: string;
  fields: Readonly<Record<string, string>>; knownLiterals?: readonly string[] }>;
type SourceMetadata = Readonly<{ source: "en" | "ckb" | "nb"; preserve: readonly string[] }>;
export type SupabaseTranslationOptions = {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  authorization: string;
  fetch: typeof fetch;
  // Server-owned, synchronous, local-only language metadata. Never infer it from UI language.
  // Missing/ambiguous metadata must return null; this adapter does not install a detector.
  resolveLocalSource: (document: TranslationDocument) => SourceMetadata | null;
  signal?: AbortSignal;
  requestTimeoutMs?: number;
  totalTimeoutMs?: number;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const key = /^[A-Za-z0-9._-]{20,8192}$/;
const invalidNameControls = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\ufeff]/u;

function visibleName(value: unknown): value is string {
  return typeof value === "string" && value.trim() === value && value.length > 0
    && value.length <= 256 && !invalidNameControls.test(value);
}

function containsName(text: string, name: string) {
  const word = /[\p{L}\p{M}\p{N}_\u200c\u200d]/u;
  let offset = text.indexOf(name);
  while (offset >= 0) {
    const before = Array.from(text.slice(0, offset)).at(-1) ?? "";
    const after = Array.from(text.slice(offset + name.length))[0] ?? "";
    if (!(word.test(Array.from(name)[0]) && word.test(before)) && !(word.test(Array.from(name).at(-1)!) && word.test(after))) return true;
    offset = text.indexOf(name, offset + 1);
  }
  return false;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function rejected(reason: string) {
  return { status: "rejected" as const, reason, quotaDebitAttempted: false,
    requestAttempted: false, automaticRetry: false as const };
}

function bounded<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error("REQUEST_CANCELLED"));
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error("REQUEST_CANCELLED"));
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve().then(() => {
      if (signal.aborted) throw new Error("REQUEST_CANCELLED");
      return operation();
    }).then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

/** Auth/REST credentials are server configuration, never fields in the client input. */
export async function runSupabaseMemberTranslation(
  input: unknown, options: SupabaseTranslationOptions, providerOptions: ProviderOptions,
) {
  const config = options && { ...options };
  const provider = providerOptions && { ...providerOptions };
  let origin: string;
  try {
    const url = new URL(config.url);
    if (url.protocol !== "https:" || !/^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname)
      || url.username || url.password || url.port || url.search || url.hash || url.pathname !== "/") {
      return rejected("invalid-configuration");
    }
    origin = url.origin;
  } catch { return rejected("invalid-configuration"); }
  const token = typeof config.authorization === "string"
    ? /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(config.authorization)?.[1] : null;
  const requestMs = config.requestTimeoutMs ?? 5000;
  const totalMs = config.totalTimeoutMs ?? 30000;
  if (typeof config.anonKey !== "string" || typeof config.serviceRoleKey !== "string"
    || !key.test(config.anonKey) || !key.test(config.serviceRoleKey) || config.anonKey === config.serviceRoleKey
    || typeof config.fetch !== "function" || typeof config.resolveLocalSource !== "function"
    || !Number.isInteger(requestMs) || requestMs < 1000 || requestMs > 10000
    || !Number.isInteger(totalMs) || totalMs < 1000 || totalMs > 60000 || requestMs > totalMs
    || !provider || (provider.signal && provider.signal !== config.signal)) return rejected("invalid-configuration");
  if (!token || token.length > 8192 || token === config.serviceRoleKey || token === config.anonKey) return rejected("unauthorized");

  const lifetime = new AbortController();
  const ownerAbort = () => lifetime.abort();
  config.signal?.addEventListener("abort", ownerAbort, { once: true });
  if (config.signal?.aborted) lifetime.abort();
  const timer = setTimeout(() => lifetime.abort(), totalMs);
  let state: Record<string, unknown> | null = null;
  let pinnedMember: string | null = null;

  async function json(path: string, method: "GET" | "POST", body?: unknown, service = false) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    lifetime.signal.addEventListener("abort", abort, { once: true });
    if (lifetime.signal.aborted) controller.abort();
    const requestTimer = setTimeout(abort, requestMs);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      return await bounded(controller.signal, async () => {
        const response = await config.fetch(`${origin}${path}`, {
          method, redirect: "error", cache: "no-store", credentials: "omit", signal: controller.signal,
          headers: { apikey: service ? config.serviceRoleKey : config.anonKey,
            Authorization: `Bearer ${service ? config.serviceRoleKey : token}`,
            Accept: "application/json", "Content-Type": "application/json" },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        if (controller.signal.aborted || response.redirected || response.status !== 200 || !response.body
          || !/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "")
          || Number(response.headers.get("content-length") ?? 0) > 65536) {
          void response.body?.cancel().catch(() => undefined);
          throw new Error("SUPABASE_UNAVAILABLE");
        }
        reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8", { fatal: true });
        let text = "", size = 0;
        while (true) {
          if (controller.signal.aborted) throw new Error("REQUEST_CANCELLED");
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > 65536) throw new Error("SUPABASE_UNAVAILABLE");
          text += decoder.decode(chunk.value, { stream: true });
        }
        return JSON.parse(text + decoder.decode()) as unknown;
      });
    } finally {
      clearTimeout(requestTimer);
      lifetime.signal.removeEventListener("abort", abort);
      controller.abort();
      void reader?.cancel().catch(() => undefined);
    }
  }

  const ports: MemberTranslationPorts = {
    async readPolicy() {
      state = null;
      // Live GoTrue user lookup, not getSession, JWT decoding or caller-supplied identity.
      const user = record(await json("/auth/v1/user", "GET"));
      if (!user || typeof user.id !== "string" || !uuid.test(user.id)
        || user.role !== "authenticated" || user.is_anonymous === true) return null;
      const memberId = user.id.toLowerCase();
      if (pinnedMember && pinnedMember !== memberId) return null;
      pinnedMember = memberId;
      const next = record(await json("/rest/v1/rpc/member_translation_status", "POST", {}));
      const member = record(next?.member), consent = record(next?.consent);
      if (!next || (member && member.id !== pinnedMember) || (consent && consent.memberId !== pinnedMember)) return null;
      state = next;
      return state.policy;
    },
    async authenticate() { return state?.member ?? null; },
    async readConsent(memberId, version) {
      if (!state || memberId !== pinnedMember || record(state.policy)?.version !== version) return null;
      return state.consent;
    },
    async readAuthorizedContent(memberId, reference: Reference) {
      const spec = translationField(reference.kind, reference.field);
      if (!state || memberId !== pinnedMember || !uuid.test(reference.id) || !spec) return null;
      const columns = [spec.id, spec.field, "deleted_at", ...(spec.status ? ["status"] : []), ...(spec.context ?? [])];
      let row: Record<string, unknown> | null;
      let storyContext: Record<string, unknown> | null = null;
      let activityContext: Record<string, unknown> | null = null;
      let memberCommentContext: Record<string, unknown> | null = null;
      let questionContext: Record<string, unknown> | null = null;
      const names: string[] = [];
      const authors = new Set<string>();
      const addAuthor = (value: unknown) => {
        if (typeof value !== "string" || !uuid.test(value)) return false;
        authors.add(value.toLowerCase());
        return true;
      };
      const addSyntheticNames = (activity: Record<string, unknown>) => {
        const name = record(activity.actor)?.name;
        if (!visibleName(name)) return false;
        names.push(name);
        if (activity.activityType === "service") {
          if (!visibleName(activity.businessName)) return false;
          names.push(activity.businessName);
        }
        return true;
      };
      const excludedSyntheticActors = new Set<string>();
      if (spec.syntheticType || spec.memberCommentSource || spec.memberReviewSource || spec.memberAnswerSource) {
        // Public AI projections do not apply a member's personal profile blocks.
        for (const interaction of ["hide", "block"]) {
          const excluded = await json("/rest/v1/rpc/beta_synthetic_user_profile_ids", "POST", { interaction_type_value: interaction });
          if (!Array.isArray(excluded)) return null;
          for (const item of excluded) {
            const id = record(item)?.profile_id;
            if (typeof id !== "string" || !uuid.test(id)) return null;
            excludedSyntheticActors.add(id.toLowerCase());
          }
        }
      }
      if (spec.questionSource) {
        const root = spec.questionSource === "question";
        const rows = await json(`/rest/v1/${spec.table}`, "POST", { [root ? "question_id_value" : "answer_id_value"]: reference.id });
        const item = Array.isArray(rows) && rows.length === 1 ? record(rows[0]) : null;
        const allowed = root ? ["id", "title", "body", "author_id", "is_anonymous", "created_at"]
          : ["id", "body", "author_id", "question_id", "created_at", "parent_author_id", "parent_is_anonymous", "parent_created_at"];
        if (!item || item.id !== reference.id || Object.keys(item).some(key => !allowed.includes(key))
          || typeof item.created_at !== "string" || !Number.isFinite(Date.parse(item.created_at))) return null;
        const anonymous = root ? item.is_anonymous : item.parent_is_anonymous;
        const parentAuthor = root ? item.author_id : item.parent_author_id;
        if (typeof anonymous !== "boolean" || (anonymous ? parentAuthor !== null : typeof parentAuthor !== "string" || !uuid.test(parentAuthor))
          || (!root && (typeof item.author_id !== "string" || !uuid.test(item.author_id)
            || typeof item.question_id !== "string" || !uuid.test(item.question_id) || item.question_id === reference.id
            || typeof item.parent_created_at !== "string" || !Number.isFinite(Date.parse(item.parent_created_at))))) return null;
        row = { id: reference.id, [spec.field]: item[spec.field] };
        questionContext = { ownerId: item.author_id, createdAt: item.created_at, anonymous,
          parentId: root ? reference.id : item.question_id, parentOwnerId: parentAuthor,
          parentCreatedAt: root ? item.created_at : item.parent_created_at };
        // Anonymous question authors are never looked up for name preservation.
        if ((!root && !addAuthor(item.author_id)) || (!anonymous && !addAuthor(parentAuthor))) return null;
      } else if (spec.memberCommentSource || spec.memberReviewSource || spec.memberAnswerSource) {
        const parentColumn = spec.memberAnswerSource ? "question_activity_id" : spec.memberReviewSource ? "service_activity_id" : "post_activity_id";
        const rows = await json(`/rest/v1/${spec.table}`, "POST", { [spec.memberAnswerSource ? "answer_id_value" : spec.memberReviewSource ? "review_id_value" : "comment_id_value"]: reference.id });
        const item = Array.isArray(rows) && rows.length === 1 ? record(rows[0]) : null;
        const allowed = ["id", "body", "author_id", parentColumn, "created_at", "parent_actor_id", "parent_occurred_at", "parent_disclosure"];
        if (!item || Object.keys(item).some(column => !allowed.includes(column)) || item.id !== reference.id
          || typeof item.author_id !== "string" || !uuid.test(item.author_id)
          || typeof item[parentColumn] !== "string" || !uuid.test(item[parentColumn] as string)
          || typeof item.parent_actor_id !== "string" || !uuid.test(item.parent_actor_id)
          || excludedSyntheticActors.has(item.parent_actor_id.toLowerCase())
          || typeof item.created_at !== "string" || !Number.isFinite(Date.parse(item.created_at))
          || typeof item.parent_occurred_at !== "string" || !Number.isFinite(Date.parse(item.parent_occurred_at))
          || typeof item.parent_disclosure !== "string" || !item.parent_disclosure.trim()
          || typeof item.body !== "string" || item.body.length > (spec.memberReviewSource || spec.memberAnswerSource ? 2000 : 1000)) return null;
        row = { id: reference.id, body: item.body };
        memberCommentContext = { authorId: item.author_id, parentId: item[parentColumn], createdAt: item.created_at,
          parentActorId: item.parent_actor_id, parentOccurredAt: item.parent_occurred_at, parentDisclosure: item.parent_disclosure };
        if (!addAuthor(item.author_id)) return null;
        const parentType = spec.memberAnswerSource ? "question" : spec.memberReviewSource ? "service" : "post";
        const parents = await json("/rest/v1/rpc/beta_synthetic_public_activities", "POST", {
          activity_type_value: parentType, activity_id_value: item[parentColumn], parent_activity_id_value: null, result_limit: 1 });
        const parent = Array.isArray(parents) && parents.length === 1 ? record(record(parents[0])?.activity) : null;
        const actor = record(parent?.actor);
        if (!parent || parent.id !== `ai:${item[parentColumn]}` || parent.activityType !== parentType
          || parent.parentId !== null || parent.isSynthetic !== true || actor?.isSynthetic !== true
          || actor.id !== item.parent_actor_id || typeof parent.occurredAt !== "string"
          || Date.parse(parent.occurredAt) !== Date.parse(item.parent_occurred_at)
          || parent.syntheticDisclosure !== item.parent_disclosure || !addSyntheticNames(parent)) return null;
      } else if (spec.syntheticType) {
        // Disclosed fixtures never authorize ordinary member rows or use a service key.
        const rows = await json(`/rest/v1/${spec.table}`, "POST", { activity_type_value: spec.syntheticType,
          activity_id_value: reference.id, parent_activity_id_value: null, result_limit: 1 });
        if (!Array.isArray(rows) || rows.length !== 1) return null;
        const activity = record(record(rows[0])?.activity), actor = record(activity?.actor);
        if (!activity || activity.id !== `ai:${reference.id}` || activity.activityType !== spec.syntheticType
          || activity.isSynthetic !== true || (!["post_comment", "service_review", "answer"].includes(spec.syntheticType) && activity.parentId !== null) || actor?.isSynthetic !== true
          || typeof actor.id !== "string" || !uuid.test(actor.id)
          || excludedSyntheticActors.has(actor.id.toLowerCase())
          || typeof activity.syntheticDisclosure !== "string" || !activity.syntheticDisclosure.trim()
          || typeof activity.occurredAt !== "string" || !Number.isFinite(Date.parse(activity.occurredAt))) return null;
        if (!addSyntheticNames(activity)) return null;
        const offering = spec.syntheticType === "service" ? /^offering_(\d{1,2})_(name|duration)$/.exec(spec.field) : null;
        const offeringRow = offering ? record(Array.isArray(activity.servicesOffered) ? activity.servicesOffered[Number(offering[1])] : null) : null;
        row = { id: reference.id, [spec.field]: offering ? offeringRow?.[offering[2]] : activity[spec.field] };
        storyContext = { actorId: actor.id, occurredAt: activity.occurredAt, disclosure: activity.syntheticDisclosure };
        if (spec.syntheticType !== "story") {
          let parentContext: Record<string, unknown> | null = null;
          const ids = [reference.id];
          if (spec.syntheticType === "post_comment" || spec.syntheticType === "service_review" || spec.syntheticType === "answer") {
            const parentType = spec.syntheticType === "answer" ? "question" : spec.syntheticType === "post_comment" ? "post" : "service";
            const parentId = typeof activity.parentId === "string" && activity.parentId.startsWith("ai:") ? activity.parentId.slice(3) : "";
            if (!uuid.test(parentId) || parentId === reference.id) return null;
            const parents = await json(`/rest/v1/${spec.table}`, "POST", { activity_type_value: parentType,
              activity_id_value: parentId, parent_activity_id_value: null, result_limit: 1 });
            const parent = Array.isArray(parents) && parents.length === 1 ? record(record(parents[0])?.activity) : null;
            const parentActor = record(parent?.actor);
            if (!parent || parent.id !== activity.parentId || parent.activityType !== parentType || parent.parentId !== null
              || parent.isSynthetic !== true || parentActor?.isSynthetic !== true || typeof parentActor.id !== "string" || !uuid.test(parentActor.id)
              || excludedSyntheticActors.has(parentActor.id.toLowerCase())
              || typeof parent.syntheticDisclosure !== "string" || !parent.syntheticDisclosure.trim()
              || typeof parent.occurredAt !== "string" || !Number.isFinite(Date.parse(parent.occurredAt))) return null;
            if (!addSyntheticNames(parent)) return null;
            ids.push(parentId);
            parentContext = { id: parentId, actorId: parentActor.id, occurredAt: parent.occurredAt, disclosure: parent.syntheticDisclosure };
          }
          const engagement = await json("/rest/v1/rpc/beta_synthetic_activity_engagement", "POST", { activity_ids: ids });
          if (!Array.isArray(engagement) || engagement.length !== ids.length
            || ids.some(id => engagement.filter(value => record(value)?.activity_id === id && record(value)?.hidden === false).length !== 1)) return null;
          activityContext = { ...storyContext, parent: parentContext, ...(offering ? { offering: offeringRow } : {}) };
          storyContext = null;
        }
      } else {
        const params = new URLSearchParams({ select: columns.join(","), [spec.id]: `eq.${reference.id}`,
          deleted_at: "is.null", limit: "2", ...(spec.status ? { status: `eq.${spec.status}` } : {}),
          ...(reference.kind === "story" ? { expires_at: `gt.${new Date().toISOString()}` } : {}) });
        // All content is read with the same member JWT. Existing row/column policies remain authoritative.
        const rows = await json(`/rest/v1/${spec.table}?${params}`, "GET");
        if (!Array.isArray(rows) || rows.length !== 1) return null;
        row = record(rows[0]);
        if (!row || Object.keys(row).some((column) => !columns.includes(column))
          || row[spec.id] !== reference.id || row.deleted_at !== null || (spec.status && row.status !== spec.status)) return null;
        if (reference.kind === "profile") {
          if (!visibleName(row.display_name)) return null;
          names.push(row.display_name);
        } else if (["post", "comment", "story"].includes(reference.kind)) {
          if (!addAuthor(row.author_id)) return null;
        } else if (reference.kind === "message") {
          if (!addAuthor(row.sender_id)) return null;
        } else if (reference.kind === "event" && !addAuthor(row.organizer_id)) return null;
        if (reference.kind === "story") {
          if (typeof row.author_id !== "string" || !uuid.test(row.author_id)
            || typeof row.expires_at !== "string" || !Number.isFinite(Date.parse(row.expires_at))
            || Date.parse(row.expires_at) <= Date.now()) return null;
          if (await json("/rest/v1/rpc/is_real_active_profile", "POST", { profile_user_id: row.author_id }) !== true) return null;
          if (await json("/rest/v1/rpc/can_view_public_profile", "POST", { target_user_id: row.author_id }) !== true) return null;
          if (Date.parse(row.expires_at) <= Date.now()) return null;
          storyContext = { authorId: row.author_id, expiresAt: row.expires_at };
        }
      }
      let serviceContext: { providerId: string; ownerId: string; serviceId: string | null; reviewerId?: string } | null = null;
      if (["service", "service-provider", "service-offering", "service-review"].includes(reference.kind)) {
        const isReview = reference.kind === "service-review";
        const serviceId = isReview || reference.kind === "service-offering" ? row.service_id : null;
        let linked: Record<string, unknown> | null = null;
        if (serviceId !== null) {
          if (typeof serviceId !== "string" || !uuid.test(serviceId)) return null;
          const serviceParams = new URLSearchParams({ select: "id,provider_id,status,deleted_at",
            id: `eq.${serviceId}`, status: "eq.approved", deleted_at: "is.null", limit: "2" });
          const services = await json(`/rest/v1/services?${serviceParams}`, "GET");
          linked = Array.isArray(services) && services.length === 1 ? record(services[0]) : null;
          if (!linked || linked.id !== serviceId || linked.status !== "approved" || linked.deleted_at !== null) return null;
        }
        const providerId = reference.kind === "service-provider" ? reference.id : isReview ? linked?.provider_id : row.provider_id;
        if (typeof providerId !== "string" || !uuid.test(providerId)) return null;
        if (linked && linked.provider_id !== providerId) return null;
        const providerParams = new URLSearchParams({ select: "id,owner_id,status,deleted_at,display_name,business_name",
          id: `eq.${providerId}`, status: "eq.approved", deleted_at: "is.null", limit: "2" });
        const providers = reference.kind === "service-provider" ? [row]
          : await json(`/rest/v1/service_providers?${providerParams}`, "GET");
        const owner = Array.isArray(providers) && providers.length === 1 ? record(providers[0]) : null;
        if (!owner || owner.id !== providerId || owner.status !== "approved" || owner.deleted_at !== null
          || typeof owner.owner_id !== "string" || !uuid.test(owner.owner_id)) return null;
        // Owners can read their unpublished rows through RLS; translation is public-content only.
        if (await json("/rest/v1/rpc/is_public_service_provider", "POST", { target_provider_id: providerId }) !== true) return null;
        if (await json("/rest/v1/rpc/can_view_public_profile", "POST", { target_user_id: owner.owner_id }) !== true) return null;
        if (!addAuthor(owner.owner_id) || !visibleName(owner.display_name)) return null;
        names.push(owner.display_name);
        if (owner.business_name !== null && owner.business_name !== "") {
          if (!visibleName(owner.business_name)) return null;
          names.push(owner.business_name);
        }
        if (isReview) {
          if (typeof row.reviewer_id !== "string" || !uuid.test(row.reviewer_id)) return null;
          if (await json("/rest/v1/rpc/is_real_active_profile", "POST", { profile_user_id: row.reviewer_id }) !== true) return null;
          if (await json("/rest/v1/rpc/can_view_public_profile", "POST", { target_user_id: row.reviewer_id }) !== true) return null;
          if (!addAuthor(row.reviewer_id)) return null;
        }
        serviceContext = { providerId, ownerId: owner.owner_id, serviceId: serviceId as string | null,
          ...(isReview ? { reviewerId: row.reviewer_id as string } : {}) };
      }
      const text = row[spec.field];
      if (typeof text !== "string" || !text.trim() || text.length > 2000) return null;
      if (authors.size > 0) {
        if (authors.size > 4) return null;
        const ids = [...authors].sort();
        const params = new URLSearchParams({ select: "user_id,display_name,status,deleted_at",
          user_id: `in.(${ids.join(",")})`, status: "eq.active", deleted_at: "is.null", limit: String(ids.length + 1) });
        // Same member JWT and RLS as the content read; never use the service key for names.
        const profiles = await json(`/rest/v1/profiles?${params}`, "GET");
        if (!Array.isArray(profiles) || profiles.length !== ids.length) return null;
        const seen = new Set<string>();
        for (const value of profiles) {
          const profile = record(value);
          if (!profile || Object.keys(profile).some(column => !["user_id", "display_name", "status", "deleted_at"].includes(column))
            || typeof profile.user_id !== "string" || !authors.has(profile.user_id) || seen.has(profile.user_id)
            || profile.status !== "active" || profile.deleted_at !== null || !visibleName(profile.display_name)) return null;
          seen.add(profile.user_id);
          names.push(profile.display_name);
        }
      }
      const knownLiterals = Object.freeze([...new Set(names.filter(name => containsName(text, name)))].sort());
      const document = Object.freeze({ id: reference.id, kind: reference.kind, field: spec.field,
        text, fields: Object.freeze({ [spec.field]: text }), knownLiterals });
      const resolved: unknown = config.resolveLocalSource(document);
      if (typeof record(resolved)?.then === "function") {
        void Promise.resolve(resolved).catch(() => undefined);
        return null;
      }
      const source = record(resolved);
      const pilotInput = { text, source: source?.source,
        preserve: Array.isArray(source?.preserve) ? [...source.preserve] : undefined, target: reference.target };
      if (!buildTranslationPilotRequest(pilotInput) || !knownLiterals.every(name => pilotInput.preserve?.includes(name))) return null;
      const digest = await bounded(lifetime.signal,
        () => crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(serviceContext ? { document, serviceContext }
          : storyContext ? { document, storyContext } : activityContext ? { document, activityContext }
          : memberCommentContext ? { document, memberCommentContext } : questionContext ? { document, questionContext } : document))));
      const revision = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      return { forMemberId: memberId, id: reference.id, kind: reference.kind, field: spec.field, revision,
        text, source: pilotInput.source, preserve: pilotInput.preserve };
    },
    async debitQuota(memberId, _reference, version) {
      if (!state || memberId !== pinnedMember || record(state.policy)?.version !== version) return false;
      return await json("/rest/v1/rpc/debit_member_translation_budget", "POST",
        { member_id_value: memberId, policy_version_value: version }, true) === true;
    },
  };
  try {
    return await runMemberTranslationBoundary(input, ports, { ...provider, signal: lifetime.signal });
  } finally {
    clearTimeout(timer);
    config.signal?.removeEventListener("abort", ownerAbort);
    lifetime.abort();
    state = null;
    pinnedMember = null;
  }
}

const { loadSource } = require('./isolated-source-test.cjs');

const id = (n) => `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`;
const OWNER = id(1);
const OTHER = id(2);
const EVENT = id(3);
const POST = id(4);
const COMMENT = id(5);
const PROVIDER = id(6);
const SERVICE = id(7);
const REVIEW = id(8);

function profile(userId = OWNER) {
  return { user_id: userId, display_name: 'Fixture member', status: 'active', profile_completed_at: '2026-08-01', completion_score: 100, is_synthetic_user: false, deleted_at: null };
}

function seed() {
  return {
    profiles: [profile(), profile(OTHER)],
    events: [{ id: EVENT, organizer_id: OTHER, title: 'Fixture event', description: '', starts_at: '2030-09-01T12:00:00Z', city: 'Fixture city', country: 'Fixture country', status: 'approved', capacity: 10, deleted_at: null }],
    event_rsvps: [],
    post_comments: [],
    post_comment_reactions: [],
    service_providers: [{ id: PROVIDER, owner_id: OTHER, status: 'approved', deleted_at: null }],
    services: [{ id: SERVICE, provider_id: PROVIDER, title: 'Fixture service', status: 'approved', deleted_at: null, sort_order: 1 }],
    service_offerings: [],
    service_listings: [],
    service_gallery: [],
    service_contacts: [],
    service_reviews: [],
    media_assets: [],
    user_settings: [],
    profile_photos: [],
    stories: [],
    story_views: [],
    story_reactions: [],
    questions: [],
    answers: [],
    answer_reactions: [],
    question_categories: [],
    reports: [],
    report_categories: [],
  };
}

// Only the small query subset used by these cases is modeled. This is not PostgreSQL or RLS.
function fixture(overrides = {}) {
  const state = { user: OWNER, rows: { ...seed(), ...overrides }, calls: [], writes: [], fail: () => null, scopeRows: (_table, rows) => rows, rpc: new Map() };
  let serial = 100;
  const keys = { event_rsvps: ['event_id', 'user_id'], service_reviews: ['service_id', 'reviewer_id'] };
  const supabase = {
    auth: { getUser: async () => ({ data: { user: state.user ? { id: state.user } : null }, error: null }) },
    async rpc(name, args) {
      state.calls.push({ rpc: name, args });
      const rpcError = state.fail({ rpc: name, args });
      if (rpcError) return { data: null, error: rpcError };
      if (state.rpc.has(name)) return state.rpc.get(name)(args);
      if (name === 'beta_synthetic_public_activities') return { data: [], error: null };
      if (name === 'beta_synthetic_user_activity_ids') return { data: [], error: null };
      if (name === 'get_event_rsvp_summaries') {
        const requested = new Set(args.requested_event_ids ?? []);
        const visibleEvents = state.scopeRows('events', state.rows.events).filter((event) => requested.has(event.id));
        return {
          data: visibleEvents.map((event) => {
            const eventRows = state.rows.event_rsvps.filter((row) => row.event_id === event.id);
            return {
              event_id: event.id,
              going_count: eventRows.filter((row) => row.status === 'going').length,
              current_status: eventRows.find((row) => row.user_id === state.user)?.status ?? null,
            };
          }),
          error: null,
        };
      }
      if (name === 'queue_unlinked_report_media_for_deletion') {
        const requested = new Set(args.target_media_asset_ids ?? []);
        const referenced = new Set(state.rows.reports.flatMap((report) => report.evidence_media_asset_ids ?? []));
        return {
          data: state.rows.media_assets
            .filter((asset) => requested.has(asset.id) && asset.owner_id === state.user && asset.bucket === 'reports-media' && !referenced.has(asset.id))
            .map((asset) => asset.id),
          error: null,
        };
      }
      if (name === 'get_visible_questions') {
        const search = String(args.search_value ?? '').toLowerCase();
        const rows = state.scopeRows('questions', state.rows.questions)
          .filter((question) => !question.deleted_at)
          .filter((question) => question.status === 'approved' || question.author_id === state.user)
          .filter((question) => !args.requested_question_id || question.id === args.requested_question_id)
          .filter((question) => !args.requested_city || String(question.city ?? '').toLowerCase().includes(String(args.requested_city).toLowerCase()))
          .filter((question) => !args.requested_language || question.language === args.requested_language)
          .filter((question) => !args.requested_category || question.category === args.requested_category)
          .filter((question) => !search || `${question.title} ${question.body} ${question.city ?? ''}`.toLowerCase().includes(search))
          .sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)))
          .slice(args.result_offset ?? 0, (args.result_offset ?? 0) + (args.result_limit ?? 25))
          .map((question) => ({
            ...question,
            author_id: question.is_anonymous && question.author_id !== state.user ? null : question.author_id,
          }));
        return { data: rows, error: null };
      }
      if (name === 'submit_service_review') {
        const existing = state.rows.service_reviews.find((review) => review.service_id === args.target_service_id && review.reviewer_id === state.user);
        if (existing) {
          Object.assign(existing, { body: args.review_body, rating: args.review_rating, status: 'pending', deleted_at: null });
          state.writes.push({ table: 'service_reviews', operation: 'update', affected: 1 });
          return { data: { ...existing }, error: null };
        }
        const row = {
          id: id(++serial), service_id: args.target_service_id, reviewer_id: state.user,
          body: args.review_body, rating: args.review_rating, status: 'pending',
          created_at: '2026-08-31T00:00:00Z', deleted_at: null,
        };
        state.rows.service_reviews.push(row);
        state.writes.push({ table: 'service_reviews', operation: 'insert', affected: 1 });
        return { data: { ...row }, error: null };
      }
      throw new Error(`Unmodeled RPC: ${name}`);
    },
    from(table) {
      if (!Object.hasOwn(state.rows, table)) throw new Error(`Unmodeled table: ${table}`);
      const request = { table, operation: 'select', filters: [], orders: [], start: 0, limit: Infinity, one: null, values: null, columns: null, options: null };
      const query = {
        select(columns, options) { request.columns = columns; request.selectOptions = options; return this; },
        insert(values) { request.operation = 'insert'; request.values = values; return this; },
        upsert(values, options) { request.operation = 'upsert'; request.values = values; request.options = options; return this; },
        update(values) { request.operation = 'update'; request.values = values; return this; },
        delete() { request.operation = 'delete'; return this; },
        eq(key, value) { request.filters.push({ op: 'eq', key, value }); return this; },
        neq(key, value) { request.filters.push({ op: 'neq', key, value }); return this; },
        in(key, value) { request.filters.push({ op: 'in', key, value }); return this; },
        contains(key, value) { request.filters.push({ op: 'contains', key, value }); return this; },
        or(value) { request.orFilter = value; return this; },
        is(key, value) { request.filters.push({ op: 'eq', key, value }); return this; },
        not(key, op, value) {
          if (op !== 'is') throw new Error(`Unmodeled negated filter: ${op}`);
          return this.neq(key, value);
        },
        gte(key, value) { request.filters.push({ op: 'gte', key, value }); return this; },
        gt(key, value) { request.filters.push({ op: 'gt', key, value }); return this; },
        order(key, options = {}) { request.orders.push({ key, ascending: options.ascending !== false }); return this; },
        limit(value) { request.limit = value; return this; },
        range(start, end) { request.start = start; request.limit = end - start + 1; return this; },
        single() { request.one = 'required'; return this; },
        maybeSingle() { request.one = 'optional'; return this; },
        then(resolve, reject) { return Promise.resolve().then(execute).then(resolve, reject); },
      };
      function execute() {
        state.calls.push(request);
        const error = state.fail(request);
        if (error) return { data: null, error, count: null };
        const tableRows = state.rows[table];
        let rows = state.scopeRows(table, tableRows).filter((row) => request.filters.every(({ op, key, value }) => {
          if (op === 'eq') return row[key] === value;
          if (op === 'neq') return row[key] !== value;
          if (op === 'in') return value.includes(row[key]);
          if (op === 'contains') return Array.isArray(row[key]) && value.every((item) => row[key].includes(item));
          if (op === 'gte') return row[key] >= value;
          if (op === 'gt') return row[key] > value;
          throw new Error(`Unmodeled filter: ${op}`);
        }));
        for (const { key, ascending } of [...request.orders].reverse()) rows.sort((a, b) => (a[key] === b[key] ? 0 : a[key] < b[key] ? -1 : 1) * (ascending ? 1 : -1));
        const matchingCount = rows.length;
        rows = rows.slice(request.start, request.start + request.limit);
        if (request.operation === 'insert' || request.operation === 'upsert') {
          const payloads = Array.isArray(request.values) ? request.values : [request.values];
          const conflictKeys = request.options?.onConflict?.split(',') ?? keys[table] ?? ['id'];
          if (request.operation === 'insert' && payloads.some((values) => values.id && tableRows.some((row) => row.id === values.id))) {
            return { data: null, error: { code: '23505', message: 'Fixture duplicate key' }, count: null };
          }
          rows = payloads.map((values) => {
            const existing = request.operation === 'upsert' && tableRows.find((row) => conflictKeys.every((key) => values[key] !== undefined && row[key] === values[key]));
            if (existing) { Object.assign(existing, values); return existing; }
            const row = { id: id(++serial), created_at: '2026-08-31T00:00:00Z', deleted_at: null, ...values };
            tableRows.push(row);
            return row;
          });
        } else if (request.operation === 'update') {
          for (const row of rows) Object.assign(row, request.values);
        } else if (request.operation === 'delete') {
          state.rows[table] = tableRows.filter((row) => !rows.includes(row));
        }
        if (request.operation !== 'select') state.writes.push({ table, operation: request.operation, affected: rows.length });
        if (request.one && (rows.length > 1 || (rows.length === 0 && request.one === 'required'))) return { data: null, error: new Error('Fixture expected one row') };
        return { data: request.one ? rows[0] ?? null : rows.map((row) => ({ ...row })), error: null, count: request.operation === 'select' && request.selectOptions?.count === 'exact' ? matchingCount : rows.length };
      }
      return query;
    },
  };
  const base = { '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true, supabase } };
  const synthetic = loadSource('rork-2026-main/expo/lib/api/syntheticActivity.ts', { imports: base });
  const { confirmPublication } = loadSource('rork-2026-main/expo/lib/api/publicationAccount.ts', { imports: {
    '@/lib/supabase/client': {}, '@/lib/supabase/accountScope': {},
  } });
  const publication = {
    confirmPublication,
    async withPublicationAccount(userId, run) {
      if (!userId || userId !== state.user) throw new Error('Not signed in');
      const assertCurrent = () => { if (userId !== state.user) throw new Error('Not signed in'); };
      const result = await run({ userId, client: supabase, assertCurrent });
      assertCurrent(); return result;
    },
  };
  const interactions = loadSource('rork-2026-main/expo/lib/api/syntheticInteractions.ts', { imports: {
    ...base, '@/lib/api/syntheticActivity': synthetic, '@/lib/api/publicationAccount': publication,
  } });
  const imports = {
    '@/lib/messages/messageAcknowledgement': loadSource('rork-2026-main/expo/lib/messages/messageAcknowledgement.ts'),
    '@/lib/messages/messageHistory': loadSource('rork-2026-main/expo/lib/messages/messageHistory.ts', { imports: {
      '@/lib/api/userIds': loadSource('rork-2026-main/expo/lib/api/userIds.ts'),
    } }),
    ...base,
    '@/lib/messages/messageAccount': { withMessageAccount() { throw new Error('Unexpected message send in community fixture'); } },
    '@/lib/supabase/messageMedia': {
      uploadSupabaseMessageAudio() { throw new Error('Unexpected message upload in community fixture'); },
      uploadSupabaseMessageImage() { throw new Error('Unexpected message upload in community fixture'); },
    },
    '@/lib/api/client': { apiClient: {}, withApiQuery() { throw new Error('Unexpected legacy API'); } },
    './publicationResult': loadSource('rork-2026-main/expo/lib/api/publicationResult.ts'),
    '@/lib/feed/postAudience': loadSource('rork-2026-main/expo/lib/feed/postAudience.ts'),
    './postCapability': { requirePostAudienceCapability() { throw new Error('Unexpected restricted publication'); } },
    './postPublication': loadSource('rork-2026-main/expo/lib/api/postPublication.ts', { imports: {
      uuid: require('../../rork-2026-main/expo/node_modules/uuid'),
    } }),
    './publicationAccount': publication,
    '@/lib/api/discoveryPaging': loadSource('rork-2026-main/expo/lib/api/discoveryPaging.ts'),
    '@/lib/api/searchFilter': loadSource('rork-2026-main/expo/lib/api/searchFilter.ts'),
    '@/lib/api/userIds': loadSource('rork-2026-main/expo/lib/api/userIds.ts'),
    '@/lib/api/syntheticActivity': synthetic,
    '@/lib/api/syntheticInteractions': interactions,
    '@/lib/i18n': {
      formatAppDate: (value) => state.formatDate ? state.formatDate(value) : new Date(value).toISOString().slice(0, 10),
      formatAppTime: (value) => state.formatTime ? state.formatTime(value) : new Date(value).toISOString().slice(11, 16),
    },
    '@/lib/api/profiles': { fetchSupabaseProfileAvatars: async () => new Map() },
    '@/lib/supabase/mediaUrls': {
      attachSignedSupabaseMediaUrls: async (rows) => rows,
      resolvedSupabaseMediaUrl: (row) => row?.external_url ?? '',
      createSignedSupabaseMediaUrl: async () => { throw new Error('Unexpected signing'); },
    },
    '@/constants/serviceCategories': { serviceCategories: [] },
    'expo-crypto': { randomUUID: () => id(++serial) },
  };
  const authors = loadSource('rork-2026-main/expo/lib/api/commentAuthors.ts', { globals: { URL } });
  imports['./syntheticComments'] = loadSource('rork-2026-main/expo/lib/api/syntheticComments.ts', { imports: {
    './publicationAccount': publication, './syntheticInteractions': interactions, './commentAuthors': authors,
  }, globals: { URL } });
  imports['./postComments'] = loadSource('rork-2026-main/expo/lib/api/postComments.ts', { imports: {
    './publicationAccount': publication, './commentAuthors': authors,
  } });
  imports['./postCommentMutations'] = loadSource('rork-2026-main/expo/lib/api/postCommentMutations.ts', { imports: {
    './publicationAccount': publication,
  } });
  imports['./postReactions'] = loadSource('rork-2026-main/expo/lib/api/postReactions.ts', { imports: {
    './publicationAccount': publication,
  } });
  imports['./eventRsvps'] = loadSource('rork-2026-main/expo/lib/api/eventRsvps.ts', { imports: {
    './publicationAccount': publication,
  } });
  imports['./eventRemoval'] = loadSource('rork-2026-main/expo/lib/api/eventRemoval.ts', { imports: { './publicationAccount': publication } });
  return { state, supabase, imports, api: (name) => loadSource(`rork-2026-main/expo/lib/api/${name}.ts`, { imports }) };
}

module.exports = { fixture, id, profile, OWNER, OTHER, EVENT, POST, COMMENT, PROVIDER, SERVICE, REVIEW };

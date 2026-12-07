#!/usr/bin/env node

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");

function loadTargetContext() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const allowed = new Set(["SUPABASE_TARGET_PROJECT_REF", "SUPABASE_TARGET_DB_HOST"]);
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/u)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(rawLine.trim());
    if (!match || !allowed.has(match[1]) || process.env[match[1]]) continue;
    let value = match[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
    process.env[match[1]] = value;
  }
}

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted && char === '"' && line[index + 1] === '"') {
      current += '"';
      index += 1;
    } else if (char === '"') quoted = !quoted;
    else if (!quoted && char === ",") {
      values.push(current);
      current = "";
    } else current += char;
  }
  values.push(current);
  return values;
}

function readCatalog() {
  const filePath = path.join(process.cwd(), "docs", "disclosed-ai-profile-200-catalog.csv");
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/u).filter(Boolean);
  const header = parseCsvLine(lines[0] || "");
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(header.map((column, index) => [column, values[index] || ""]));
  });
}

function stableUuid(seed) {
  const bytes = crypto.createHash("sha256").update(`kurdlove-disclosed-ai:${seed}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function imageUrl(baseUrl, identityKey, slot) {
  const situations = ["primary_portrait", "daily_lifestyle", "culture_style", "full_body_activity"];
  return `${baseUrl}/${identityKey.toLowerCase()}-${slot + 1}-${situations[slot]}.webp`;
}

const postTexts = [
  "A quiet coffee, a good playlist, and plans for the weekend. What are you all doing?",
  "Missing the mountains today. Kurdish landscapes always make me feel grounded.",
  "Trying a new family recipe tonight. The kitchen already smells like home.",
  "A long walk after work is still the best way to clear my head.",
  "What Kurdish song has been on repeat for you lately?",
  "Small reminder: clear communication and kindness never go out of style.",
  "Exploring a new part of the city today. I love finding quiet local places.",
  "Family dinner, too much tea, and stories everyone has heard ten times. Perfect evening.",
  "Training done. Now I have earned a slow breakfast and an even slower Sunday.",
  "Newroz memories always bring the brightest colors back to mind.",
];
const commentTexts = [
  "That sounds like such a good day.", "I completely agree with this.", "Adding this to my weekend list.",
  "The family stories part is very relatable.", "Beautiful picture and a lovely thought.", "Now I want tea too.",
];
const questionTemplates = [
  ["Community", "How do you stay connected to Kurdish culture where you live?"],
  ["Dating", "What does respectful communication look like early in dating?"],
  ["Culture", "Which Kurdish tradition means the most to your family?"],
  ["Life", "What helped you build a social circle in a new city?"],
  ["Events", "Which Kurdish artists would you like to see live in Europe?"],
  ["Services", "Where do you usually discover trusted Kurdish-owned businesses?"],
];
const answerTexts = [
  "For me it is language, music, and making time for family traditions even when life is busy.",
  "Consistency matters most. Kind words mean more when actions stay respectful too.",
  "Community events helped me meet people naturally without forcing anything.",
  "I usually ask friends first and then check recent reviews before contacting anyone.",
  "Food and music are the easiest ways for me to keep that connection alive.",
  "Being curious and honest has helped more than trying to impress people.",
];
const eventTemplates = [
  ["Kurdish Culture Evening", "Cultural"], ["Community Coffee Meetup", "Community"],
  ["Kurdish Film Night", "Film"], ["Govend Dance Workshop", "Cultural"],
  ["Kurdish Food Gathering", "Food"], ["Acoustic Music Evening", "Music"],
];
const serviceTemplates = [
  ["Kurdish Home Kitchen", "food", "Traditional dishes and small-event catering made with family recipes."],
  ["Diaspora Photography", "photography", "Warm portraits, celebrations, and community event photography."],
  ["Newroz Beauty Studio", "beauty", "Hair and makeup for celebrations, weddings, and everyday confidence."],
  ["Kurdish Language Support", "education", "Friendly conversation practice and beginner Kurdish lessons."],
  ["Community Design Studio", "creative", "Branding, invitations, and social content for small businesses."],
];

function buildActivities(profiles, profileIds, baseUrl) {
  const rows = [];
  const now = Date.now();
  const add = ({ seedKey, type, actorIndex, payload = {}, visible = false, parentSeedKey, subjectIndex, minutesAgo }) => {
    rows.push({
      id: stableUuid(seedKey),
      seed_key: seedKey,
      actor_profile_id: profileIds.get(profiles[actorIndex % profiles.length].slot_id),
      activity_type: type,
      parent_activity_id: parentSeedKey ? stableUuid(parentSeedKey) : null,
      subject_profile_id: Number.isInteger(subjectIndex) ? profileIds.get(profiles[subjectIndex % profiles.length].slot_id) : null,
      payload,
      visible_to_users: visible,
      status: "available",
      occurred_at: new Date(now - minutesAgo * 60_000).toISOString(),
    });
  };

  for (let index = 0; index < 60; index += 1) {
    const actor = profiles[index];
    const postKey = `post-${String(index + 1).padStart(3, "0")}`;
    add({ seedKey: postKey, type: "post", actorIndex: index, visible: true, minutesAgo: 45 + index * 83, payload: {
      caption: postTexts[index % postTexts.length],
      mediaUrl: index % 2 === 0 ? imageUrl(baseUrl, actor.image_identity_key, 1 + (index % 3)) : "",
      likes: 4,
      comments: 2,
      reactions: [{ type: "like", count: 2 }, { type: "love", count: 1 }, { type: "celebrate", count: 1 }],
      type: index % 2 === 0 ? "image" : "status",
      city: actor.city,
      country: actor.country,
      language: "English",
    }});
    for (let comment = 0; comment < 2; comment += 1) add({
      seedKey: `${postKey}-comment-${comment + 1}`, type: "post_comment", actorIndex: index + comment + 17,
      parentSeedKey: postKey, visible: true, minutesAgo: 30 + index * 83 + comment * 7,
      payload: { body: commentTexts[(index + comment) % commentTexts.length], likes: 1 + comment },
    });
    for (let reaction = 0; reaction < 4; reaction += 1) add({
      seedKey: `${postKey}-reaction-${reaction + 1}`, type: "post_reaction", actorIndex: index + reaction + 41,
      parentSeedKey: postKey, minutesAgo: 25 + index * 83 + reaction,
      payload: { reaction: ["like", "love", "celebrate", "like"][reaction] },
    });
  }

  for (let index = 0; index < 40; index += 1) {
    const actor = profiles[60 + index];
    const storyKey = `story-${String(index + 1).padStart(3, "0")}`;
    add({ seedKey: storyKey, type: "story", actorIndex: 60 + index, visible: true, minutesAgo: 20 + index * 31, payload: {
      imageUrl: imageUrl(baseUrl, actor.image_identity_key, 2 + (index % 2)),
      caption: index % 2 === 0 ? "A little moment from today. AI test story." : "Sharing some color from my day. AI test story.",
    }});
    for (let reaction = 0; reaction < 3; reaction += 1) add({
      seedKey: `${storyKey}-reaction-${reaction + 1}`, type: "story_reaction", actorIndex: 90 + index + reaction,
      parentSeedKey: storyKey, minutesAgo: 10 + index * 31 + reaction, payload: { reaction: reaction === 1 ? "love" : "like" },
    });
  }

  for (let index = 0; index < 30; index += 1) {
    const actor = profiles[100 + index];
    const [category, title] = questionTemplates[index % questionTemplates.length];
    const questionKey = `question-${String(index + 1).padStart(3, "0")}`;
    add({ seedKey: questionKey, type: "question", actorIndex: 100 + index, visible: true, minutesAgo: 180 + index * 191, payload: {
      title, body: "I would love to hear different experiences from people across the diaspora.", category,
      city: actor.city, country: actor.country, language: "English", answersCount: 2,
    }});
    for (let answer = 0; answer < 2; answer += 1) {
      const answerKey = `${questionKey}-answer-${answer + 1}`;
      add({ seedKey: answerKey, type: "answer", actorIndex: 130 + index + answer, parentSeedKey: questionKey,
        visible: true, minutesAgo: 150 + index * 191 + answer * 19,
        payload: { body: answerTexts[(index + answer) % answerTexts.length], likes: 3, isBestAnswer: answer === 0 },
      });
      for (let reaction = 0; reaction < 3; reaction += 1) add({
        seedKey: `${answerKey}-reaction-${reaction + 1}`, type: "answer_reaction", actorIndex: 150 + index + reaction,
        parentSeedKey: answerKey, minutesAgo: 120 + index * 191 + reaction, payload: { reaction: "like" },
      });
    }
  }

  for (let index = 0; index < 20; index += 1) {
    const actor = profiles[20 + index];
    const [title, category] = eventTemplates[index % eventTemplates.length];
    const eventKey = `event-${String(index + 1).padStart(3, "0")}`;
    const startsAt = new Date(now + (7 + index) * 86_400_000).toISOString();
    add({ seedKey: eventKey, type: "event", actorIndex: 20 + index, visible: true, minutesAgo: 500 + index * 211, payload: {
      title, description: "A clearly labeled AI test listing for community discovery and interface testing.",
      cover: imageUrl(baseUrl, actor.image_identity_key, 3), startsAt, location: `${actor.city}, ${actor.country}`,
      city: actor.city, country: actor.country, attendees: 5, maxAttendees: 40, category, price: "Free",
    }});
    for (let rsvp = 0; rsvp < 5; rsvp += 1) add({
      seedKey: `${eventKey}-rsvp-${rsvp + 1}`, type: "event_rsvp", actorIndex: 50 + index + rsvp,
      parentSeedKey: eventKey, minutesAgo: 450 + index * 211 + rsvp, payload: { status: "going" },
    });
  }

  for (let index = 0; index < 20; index += 1) {
    const actor = profiles[160 + index];
    const [businessName, category, bio] = serviceTemplates[index % serviceTemplates.length];
    const serviceKey = `service-${String(index + 1).padStart(3, "0")}`;
    add({ seedKey: serviceKey, type: "service", actorIndex: 160 + index, visible: true, minutesAgo: 900 + index * 277, payload: {
      businessName: `${businessName} · AI test`, category, subcategories: [], location: `${actor.city}, ${actor.country}`,
      bio: `${bio} This is a non-contactable AI test listing.`, profileImage: imageUrl(baseUrl, actor.image_identity_key, 0),
      coverImage: imageUrl(baseUrl, actor.image_identity_key, 1), gallery: [imageUrl(baseUrl, actor.image_identity_key, 2), imageUrl(baseUrl, actor.image_identity_key, 3)],
      servicesOffered: [{ name: "Example consultation", price: "Test listing", duration: "45 min" }],
      priceIndication: "Test only", rating: 4.5, reviews: 2, tags: ["AI test", "Kurdish community"], audience: "all",
    }});
    for (let contact = 0; contact < 2; contact += 1) add({
      seedKey: `${serviceKey}-contact-${contact + 1}`, type: "service_contact", actorIndex: 10 + index + contact,
      parentSeedKey: serviceKey, minutesAgo: 800 + index * 277 + contact, payload: { message: "Internal AI QA contact flow." },
    });
    for (let review = 0; review < 2; review += 1) add({
      seedKey: `${serviceKey}-review-${review + 1}`, type: "service_review", actorIndex: 80 + index + review,
      parentSeedKey: serviceKey, visible: true, minutesAgo: 700 + index * 277 + review,
      payload: { rating: review === 0 ? 5 : 4, body: review === 0 ? "Clear communication and a welcoming experience. AI test review." : "Helpful and friendly service. AI test review." },
    });
  }

  for (let index = 0; index < 100; index += 1) add({
    seedKey: `follow-${String(index + 1).padStart(3, "0")}`, type: "follow", actorIndex: index,
    subjectIndex: index + 37, minutesAgo: 1_000 + index * 43, payload: {},
  });
  for (let index = 0; index < 200; index += 1) add({
    seedKey: `swipe-${String(index + 1).padStart(3, "0")}`, type: "dating_swipe", actorIndex: index,
    subjectIndex: index + 101, minutesAgo: 300 + index * 23, payload: { direction: index % 4 === 0 ? "pass" : "like" },
  });
  for (let index = 0; index < 40; index += 1) {
    const matchKey = `match-${String(index + 1).padStart(3, "0")}`;
    add({ seedKey: matchKey, type: "dating_match", actorIndex: index, subjectIndex: 100 + index, minutesAgo: 250 + index * 89, payload: {} });
    for (let message = 0; message < 5; message += 1) add({
      seedKey: `${matchKey}-message-${message + 1}`, type: "dating_message",
      actorIndex: message % 2 === 0 ? index : 100 + index, subjectIndex: message % 2 === 0 ? 100 + index : index,
      parentSeedKey: matchKey, minutesAgo: 220 + index * 89 + (4 - message) * 4,
      payload: { body: ["Hi, how has your week been?", "Good, a little busy. How about yours?", "Same here. Any weekend plans?", "Coffee with family and a long walk.", "That sounds like a good weekend."][message] },
    });
  }
  return rows;
}

const expectedCounts = {
  post: 60, post_comment: 120, post_reaction: 240, story: 40, story_reaction: 120,
  question: 30, answer: 60, answer_reaction: 180, event: 20, event_rsvp: 100,
  service: 20, service_contact: 40, service_review: 40, follow: 100,
  dating_swipe: 200, dating_match: 40, dating_message: 200,
};

async function insertBatch(client, rows) {
  if (!rows.length) return;
  await client.query(
    `insert into public.beta_synthetic_activities (
       id, seed_key, actor_profile_id, activity_type, parent_activity_id, subject_profile_id,
       payload, visible_to_users, status, occurred_at
     )
     select x.id::uuid, x.seed_key, x.actor_profile_id::uuid, x.activity_type,
            nullif(x.parent_activity_id, '')::uuid, nullif(x.subject_profile_id, '')::uuid,
            x.payload, x.visible_to_users, x.status, x.occurred_at::timestamptz
     from jsonb_to_recordset($1::jsonb) as x(
       id text, seed_key text, actor_profile_id text, activity_type text,
       parent_activity_id text, subject_profile_id text, payload jsonb,
       visible_to_users boolean, status text, occurred_at text
     )
     on conflict (seed_key) do update set
       actor_profile_id = excluded.actor_profile_id,
       activity_type = excluded.activity_type,
       parent_activity_id = excluded.parent_activity_id,
       subject_profile_id = excluded.subject_profile_id,
       payload = excluded.payload,
       visible_to_users = excluded.visible_to_users,
       status = 'available',
       occurred_at = excluded.occurred_at,
       updated_at = now()`,
    [JSON.stringify(rows)],
  );
}

loadTargetContext();
const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const enable = args.has("--enable");
const baseUrl = "https://kurdlove-synthetic-photo-pool.autoviken.chatgpt.site/synthetic-pool-ai20";
const profiles = readCatalog();

async function main() {
  const expectedTotal = Object.values(expectedCounts).reduce((sum, count) => sum + count, 0);
  if (!apply) {
    console.log(JSON.stringify({ ok: true, mode: "plan", profiles: profiles.length, activities: expectedTotal, byType: expectedCounts, enable: false }));
    return;
  }
  const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
  if (!projectRef || process.env.SUPABASE_TARGET_CONFIRM !== projectRef) throw new Error("SUPABASE_TARGET_CONFIRM must match the target project ref");
  if (enable && !apply) throw new Error("--enable requires --apply");
  const host = process.env.SUPABASE_TARGET_DB_HOST;
  const password = new Entry("kurdlove-supabase", projectRef).getPassword();
  if (!host || !password) throw new Error("Supabase target database context is incomplete");
  const client = new Client({ host, port: 5432, user: `postgres.${projectRef}`, password, database: "postgres", ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20_000 });
  await client.connect();
  try {
    await client.query("begin");
    const profileRows = await client.query(
      `select id, identity_key from public.beta_synthetic_profiles
       where status = 'available' and identity_key = any($1::text[])`,
      [profiles.map((profile) => profile.slot_id)],
    );
    const profileIds = new Map(profileRows.rows.map((row) => [row.identity_key, row.id]));
    if (profileIds.size !== 200) throw new Error(`Expected 200 available AI profiles, found ${profileIds.size}`);
    const rows = buildActivities(profiles, profileIds, baseUrl);
    if (rows.length !== expectedTotal) throw new Error(`Expected ${expectedTotal} activities, generated ${rows.length}`);
    const seedKeys = rows.map((row) => row.seed_key);
    const roots = rows.filter((row) => !row.parent_activity_id);
    const children = rows.filter((row) => row.parent_activity_id && !row.seed_key.includes("-answer-") || (row.activity_type === "answer"));
    const grandchildren = rows.filter((row) => row.activity_type === "answer_reaction");
    await insertBatch(client, roots);
    await insertBatch(client, children.filter((row) => row.activity_type !== "answer_reaction"));
    await insertBatch(client, grandchildren);
    await client.query(
      `update public.beta_synthetic_activities set status = 'paused', updated_at = now()
       where not (seed_key = any($1::text[])) and status <> 'paused'`,
      [seedKeys],
    );
    if (enable) await client.query(
      `update public.beta_synthetic_activity_settings
       set enabled = true, max_items_per_surface = 100, updated_by = null, updated_at = now()
       where singleton = true`,
    );
    const countResult = await client.query(
      `select activity_type, count(*)::integer as item_count
       from public.beta_synthetic_activities where status = 'available'
       group by activity_type order by activity_type`,
    );
    const actualCounts = Object.fromEntries(countResult.rows.map((row) => [row.activity_type, row.item_count]));
    for (const [type, count] of Object.entries(expectedCounts)) {
      if (actualCounts[type] !== count) throw new Error(`${type} expected ${count}, found ${actualCounts[type] || 0}`);
    }
    await client.query(
      `insert into public.admin_actions (admin_id, action, target_type, metadata)
       values (null, $1, 'beta_synthetic_activity', $2::jsonb)`,
      [enable ? "seed_and_enable_disclosed_ai_activity" : "seed_disclosed_ai_activity", JSON.stringify({ total: expectedTotal, by_type: expectedCounts, public_read_only: true, isolated_from_auth: true, enabled: enable })],
    );
    await client.query("commit");
    console.log(JSON.stringify({ ok: true, mode: "apply", activities: expectedTotal, byType: actualCounts, enabled: enable, isolatedFromAuth: true }));
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

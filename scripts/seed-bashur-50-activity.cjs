#!/usr/bin/env node

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");

const root = process.cwd();
const args = process.argv.slice(2);
const batchKey = "BASHUR_50_ACTIVITY";
const baseUrl = "https://kurdlove-synthetic-photo-pool.autoviken.chatgpt.site/synthetic-pool-bashur50";

const expectedCounts = {
  post: 25,
  post_comment: 50,
  post_reaction: 75,
  story: 20,
  story_reaction: 40,
  question: 10,
  answer: 20,
  answer_reaction: 40,
  event: 8,
  event_rsvp: 24,
  service: 8,
  service_contact: 16,
  service_review: 16,
  follow: 50,
  dating_swipe: 100,
  dating_match: 20,
  dating_message: 100,
};

const postTexts = [
  "A calm coffee near the old city before the day begins. AI test post.",
  "The mountain air always makes the week feel lighter. AI test post.",
  "Family dinner, tea, and stories we all know by heart. AI test post.",
  "A small walk through the bazaar turned into an afternoon of photography. AI test post.",
  "Which Kurdish song has been on repeat for you lately? AI test post.",
];
const commentTexts = [
  "That looks like a lovely day. AI test comment.",
  "This feels very familiar in the best way. AI test comment.",
  "Adding this place to my weekend list. AI test comment.",
  "Now I want tea too. AI test comment.",
];
const questionTexts = [
  "Which Kurdish tradition feels most important in your family?",
  "What makes communication feel respectful early in dating?",
  "Where do you find the best local food in your city?",
  "How do you make time for culture, friends, and family?",
  "Which Kurdish city would you recommend for a weekend visit?",
];
const answerTexts = [
  "For me it is language, food, music, and making time for family. AI test answer.",
  "Consistency and kindness matter more than trying to impress someone. AI test answer.",
  "Community events and friends are still the best recommendations. AI test answer.",
  "A walk, honest conversation, and no pressure is a good beginning. AI test answer.",
];
const eventTemplates = [
  ["Kurdish Culture Evening", "Cultural"],
  ["Community Coffee Meetup", "Community"],
  ["Kurdish Film Night", "Film"],
  ["Govend Dance Workshop", "Cultural"],
];
const serviceTemplates = [
  ["Kurdish Home Kitchen", "food", "Traditional dishes and small-event catering."],
  ["Kurdistan Portrait Studio", "photography", "Portraits and community event photography."],
  ["Newroz Beauty Studio", "beauty", "Hair and makeup for celebrations and weddings."],
  ["Kurdish Language Support", "education", "Conversation practice and beginner lessons."],
];

function loadTargetContext() {
  const envPath = path.join(root, ".env.local");
  if (!fs.existsSync(envPath)) return;
  const allowed = new Set(["SUPABASE_TARGET_PROJECT_REF", "SUPABASE_TARGET_DB_HOST", "SUPABASE_TARGET_CONFIRM"]);
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/u)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(rawLine.trim());
    if (!match || !allowed.has(match[1]) || process.env[match[1]]) continue;
    let value = match[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
    process.env[match[1]] = value;
  }
}

function argValue(name, fallback = "") {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1] || fallback;
}

function hasFlag(name) {
  return args.includes(name);
}

function stableUuid(seed) {
  const bytes = crypto.createHash("sha256").update(`kurdlove-bashur50:${seed}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function imageUrl(identityKey, slot) {
  const names = ["0-primary.webp", "1-city.webp", "2-lifestyle.webp", "3-culture.webp"];
  return `${baseUrl}/${identityKey.toLowerCase()}/${names[slot]}`;
}

function buildActivities(profiles) {
  const rows = [];
  const now = Date.now();
  const profileAt = (index) => profiles[((index % profiles.length) + profiles.length) % profiles.length];
  const add = ({ key, type, actorIndex, payload = {}, visible = false, parentKey, subjectIndex, minutesAgo }) => {
    rows.push({
      id: stableUuid(key),
      seed_key: `bashur50-${key}`,
      actor_profile_id: profileAt(actorIndex).id,
      activity_type: type,
      parent_activity_id: parentKey ? stableUuid(parentKey) : null,
      subject_profile_id: Number.isInteger(subjectIndex) ? profileAt(subjectIndex).id : null,
      payload,
      visible_to_users: visible,
      status: "available",
      occurred_at: new Date(now - minutesAgo * 60_000).toISOString(),
    });
  };

  for (let index = 0; index < expectedCounts.post; index += 1) {
    const actor = profileAt(index);
    const key = `post-${String(index + 1).padStart(3, "0")}`;
    add({ key, type: "post", actorIndex: index, visible: true, minutesAgo: 60 + index * 101, payload: {
      caption: postTexts[index % postTexts.length],
      mediaUrl: imageUrl(actor.identity_key, 1 + (index % 3)),
      likes: 3,
      comments: 2,
      reactions: [{ type: "like", count: 2 }, { type: "love", count: 1 }],
      type: "image",
      city: actor.city,
      country: actor.country,
      language: "English",
    } });
    for (let comment = 0; comment < 2; comment += 1) add({
      key: `${key}-comment-${comment + 1}`,
      type: "post_comment",
      actorIndex: index + 25 + comment,
      parentKey: key,
      visible: true,
      minutesAgo: 45 + index * 101 + comment,
      payload: { body: commentTexts[(index + comment) % commentTexts.length], likes: 1 },
    });
    for (let reaction = 0; reaction < 3; reaction += 1) add({
      key: `${key}-reaction-${reaction + 1}`,
      type: "post_reaction",
      actorIndex: index + 10 + reaction,
      parentKey: key,
      minutesAgo: 40 + index * 101 + reaction,
      payload: { reaction: reaction === 1 ? "love" : "like" },
    });
  }

  for (let index = 0; index < expectedCounts.story; index += 1) {
    const actor = profileAt(25 + index);
    const key = `story-${String(index + 1).padStart(3, "0")}`;
    add({ key, type: "story", actorIndex: 25 + index, visible: true, minutesAgo: 20 + index * 31, payload: {
      imageUrl: imageUrl(actor.identity_key, 2 + (index % 2)),
      caption: "A small moment from today. AI test story.",
    } });
    for (let reaction = 0; reaction < 2; reaction += 1) add({
      key: `${key}-reaction-${reaction + 1}`,
      type: "story_reaction",
      actorIndex: index + reaction,
      parentKey: key,
      minutesAgo: 10 + index * 31 + reaction,
      payload: { reaction: reaction === 0 ? "like" : "love" },
    });
  }

  for (let index = 0; index < expectedCounts.question; index += 1) {
    const actor = profileAt(index + 5);
    const key = `question-${String(index + 1).padStart(3, "0")}`;
    add({ key, type: "question", actorIndex: index + 5, visible: true, minutesAgo: 180 + index * 191, payload: {
      title: questionTexts[index % questionTexts.length],
      body: "I would like to hear different experiences. AI test question.",
      category: ["Culture", "Dating", "Food", "Life", "Travel"][index % 5],
      city: actor.city,
      country: actor.country,
      language: "English",
      answersCount: 2,
    } });
    for (let answer = 0; answer < 2; answer += 1) {
      const answerKey = `${key}-answer-${answer + 1}`;
      add({ key: answerKey, type: "answer", actorIndex: index + 20 + answer, parentKey: key, visible: true,
        minutesAgo: 150 + index * 191 + answer, payload: {
          body: answerTexts[(index + answer) % answerTexts.length], likes: 2, isBestAnswer: answer === 0,
        } });
      for (let reaction = 0; reaction < 2; reaction += 1) add({
        key: `${answerKey}-reaction-${reaction + 1}`,
        type: "answer_reaction",
        actorIndex: index + 35 + reaction,
        parentKey: answerKey,
        minutesAgo: 140 + index * 191 + reaction,
        payload: { reaction: "like" },
      });
    }
  }

  for (let index = 0; index < expectedCounts.event; index += 1) {
    const actor = profileAt(index + 8);
    const [title, category] = eventTemplates[index % eventTemplates.length];
    const key = `event-${String(index + 1).padStart(3, "0")}`;
    add({ key, type: "event", actorIndex: index + 8, visible: true, minutesAgo: 400 + index * 211, payload: {
      title: `${title} · AI test`,
      description: "A disclosed AI test listing for interface and discovery testing.",
      cover: imageUrl(actor.identity_key, 3),
      startsAt: new Date(now + (7 + index) * 86_400_000).toISOString(),
      location: `${actor.city}, ${actor.country}`,
      city: actor.city,
      country: actor.country,
      attendees: 3,
      maxAttendees: 30,
      category,
      price: "Free",
    } });
    for (let rsvp = 0; rsvp < 3; rsvp += 1) add({
      key: `${key}-rsvp-${rsvp + 1}`,
      type: "event_rsvp",
      actorIndex: index + 20 + rsvp,
      parentKey: key,
      minutesAgo: 350 + index * 211 + rsvp,
      payload: { status: "going" },
    });
  }

  for (let index = 0; index < expectedCounts.service; index += 1) {
    const actor = profileAt(index + 30);
    const [name, category, bio] = serviceTemplates[index % serviceTemplates.length];
    const key = `service-${String(index + 1).padStart(3, "0")}`;
    add({ key, type: "service", actorIndex: index + 30, visible: true, minutesAgo: 700 + index * 277, payload: {
      businessName: `${name} · AI test`,
      category,
      subcategories: [],
      location: `${actor.city}, ${actor.country}`,
      bio: `${bio} This is a non-contactable AI test listing.`,
      profileImage: imageUrl(actor.identity_key, 0),
      coverImage: imageUrl(actor.identity_key, 1),
      gallery: [imageUrl(actor.identity_key, 2), imageUrl(actor.identity_key, 3)],
      servicesOffered: [{ name: "Example consultation", price: "Test listing", duration: "45 min" }],
      priceIndication: "Test only",
      rating: 4.5,
      reviews: 2,
      tags: ["AI test", "Kurdish community"],
      audience: "all",
    } });
    for (let contact = 0; contact < 2; contact += 1) add({
      key: `${key}-contact-${contact + 1}`,
      type: "service_contact",
      actorIndex: index + 5 + contact,
      parentKey: key,
      minutesAgo: 650 + index * 277 + contact,
      payload: { message: "Internal AI QA contact flow." },
    });
    for (let review = 0; review < 2; review += 1) add({
      key: `${key}-review-${review + 1}`,
      type: "service_review",
      actorIndex: index + 15 + review,
      parentKey: key,
      visible: true,
      minutesAgo: 600 + index * 277 + review,
      payload: { rating: review === 0 ? 5 : 4, body: "Friendly and clear experience. AI test review." },
    });
  }

  for (let index = 0; index < expectedCounts.follow; index += 1) add({
    key: `follow-${String(index + 1).padStart(3, "0")}`,
    type: "follow",
    actorIndex: index,
    subjectIndex: index + 17,
    minutesAgo: 900 + index * 13,
  });
  for (let index = 0; index < expectedCounts.dating_swipe; index += 1) add({
    key: `swipe-${String(index + 1).padStart(3, "0")}`,
    type: "dating_swipe",
    actorIndex: index,
    subjectIndex: index + 23,
    minutesAgo: 300 + index * 7,
    payload: { direction: index % 4 === 0 ? "pass" : "like" },
  });
  for (let index = 0; index < expectedCounts.dating_match; index += 1) {
    const key = `match-${String(index + 1).padStart(3, "0")}`;
    add({ key, type: "dating_match", actorIndex: index, subjectIndex: index + 25, minutesAgo: 250 + index * 29 });
    for (let message = 0; message < 5; message += 1) add({
      key: `${key}-message-${message + 1}`,
      type: "dating_message",
      actorIndex: message % 2 === 0 ? index : index + 25,
      subjectIndex: message % 2 === 0 ? index + 25 : index,
      parentKey: key,
      minutesAgo: 220 + index * 29 + (4 - message),
      payload: { body: [
        "Hi, how has your week been?",
        "Good, a little busy. How about yours?",
        "Same here. Any weekend plans?",
        "Coffee with family and a long walk.",
        "That sounds like a good weekend.",
      ][message] },
    });
  }
  return rows;
}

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

async function main() {
  loadTargetContext();
  const apply = hasFlag("--apply");
  const enable = hasFlag("--enable");
  const total = Object.values(expectedCounts).reduce((sum, count) => sum + count, 0);
  if (!apply) {
    console.log(JSON.stringify({
      ok: true,
      mode: "plan",
      batch: batchKey,
      profiles: 50,
      activities: total,
      byType: expectedCounts,
      publicActivityTypes: ["post", "post_comment", "story", "question", "answer", "event", "service", "service_review"],
      privateQaOnlyTypes: ["follow", "dating_swipe", "dating_match", "dating_message", "service_contact"],
      databaseWrites: false,
      enable: false,
    }, null, 2));
    return;
  }

  const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF || "";
  const confirmedProjectRef = argValue("--confirm-project", process.env.SUPABASE_TARGET_CONFIRM || "");
  const host = process.env.SUPABASE_TARGET_DB_HOST || "";
  if (!/^[a-z0-9]{20}$/u.test(projectRef) || confirmedProjectRef !== projectRef) throw new Error("Target project confirmation is missing or incorrect");
  if (argValue("--confirm-batch") !== batchKey) throw new Error(`Use --confirm-batch ${batchKey} for database writes`);
  if (!host.endsWith(".pooler.supabase.com")) throw new Error("Supabase target host is invalid");
  const password = new Entry("kurdlove-supabase", projectRef).getPassword();
  if (!password) throw new Error("Supabase database credential is missing");
  const client = new Client({ host, port: 5432, user: `postgres.${projectRef}`, password, database: "postgres", ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20_000 });
  await client.connect();

  try {
    await client.query("begin");
    const profileRows = await client.query(
      `select id, identity_key, city, country from public.beta_synthetic_profiles
       where status = 'available' and identity_key like 'B50-%'
       order by identity_key`,
    );
    if (profileRows.rows.length !== 50) throw new Error(`Expected 50 available BASHUR_50 profiles; found ${profileRows.rows.length}`);
    const rows = buildActivities(profileRows.rows);
    if (rows.length !== total) throw new Error(`Expected ${total} activities; generated ${rows.length}`);
    const actualGeneratedCounts = rows.reduce((counts, row) => {
      counts[row.activity_type] = (counts[row.activity_type] || 0) + 1;
      return counts;
    }, {});
    for (const [type, count] of Object.entries(expectedCounts)) {
      if (actualGeneratedCounts[type] !== count) throw new Error(`${type} expected ${count}, generated ${actualGeneratedCounts[type] || 0}`);
    }

    const roots = rows.filter((row) => !row.parent_activity_id);
    const children = rows.filter((row) => row.parent_activity_id && row.activity_type !== "answer_reaction");
    const grandchildren = rows.filter((row) => row.activity_type === "answer_reaction");
    await insertBatch(client, roots);
    await insertBatch(client, children);
    await insertBatch(client, grandchildren);
    if (enable) await client.query(
      `update public.beta_synthetic_activity_settings
       set enabled = true, max_items_per_surface = greatest(max_items_per_surface, 100), updated_by = null, updated_at = now()
       where singleton = true`,
    );

    const countResult = await client.query(
      `select activity_type, count(*)::integer as item_count
       from public.beta_synthetic_activities
       where seed_key like 'bashur50-%' and status = 'available'
       group by activity_type order by activity_type`,
    );
    const actualCounts = Object.fromEntries(countResult.rows.map((row) => [row.activity_type, row.item_count]));
    for (const [type, count] of Object.entries(expectedCounts)) {
      if (actualCounts[type] !== count) throw new Error(`${type} expected ${count}, found ${actualCounts[type] || 0}`);
    }
    const settings = await client.query(
      `select enabled, max_items_per_surface from public.beta_synthetic_activity_settings where singleton = true`,
    );
    await client.query(
      `insert into public.admin_actions (admin_id, action, target_type, metadata)
       values (null, $1, 'beta_synthetic_activity', $2::jsonb)`,
      [
        enable ? "seed_and_enable_bashur_50_activity" : "seed_bashur_50_activity",
        JSON.stringify({ batch: batchKey, total, byType: expectedCounts, disclosed: true, publicReadOnly: true, isolatedFromAuth: true, enabled: enable }),
      ],
    );
    await client.query("commit");
    console.log(JSON.stringify({
      ok: true,
      mode: "apply",
      projectRef,
      batch: batchKey,
      profiles: profileRows.rows.length,
      activities: total,
      byType: actualCounts,
      activityPoolEnabled: settings.rows[0]?.enabled || false,
      maxItemsPerSurface: settings.rows[0]?.max_items_per_surface || 0,
      isolatedFromAuth: true,
    }, null, 2));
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

#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const COVERAGE_PATH = path.join(ROOT, "docs", "i18n", "active-app-sorani-coverage.csv");
const DYNAMIC_PATH = path.join(ROOT, "rork-2026-main", "expo", "lib", "i18n", "soraniDynamic.ts");

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function extractRuntimePatterns(source) {
  const patterns = [];
  const pattern = /\[\s*(\/(?:\\.|[^/\n])+\/[dgimsuvy]*)\s*,/g;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    // Regex literals are maintained in the trusted local i18n source.
    patterns.push(Function(`"use strict"; return (${match[1]});`)());
  }
  return patterns;
}

function placeholderValue(expression) {
  const quotedChoice = expression.match(/\?\s*[`'"]([^`'"]*)[`'"]/);
  if (quotedChoice) return quotedChoice[1];
  if (/count|length|index|idx\b|age|progress|percent|min|max|total|remaining|uploaded|sent|spot|star|radius|value|cm\b|(?:days?|hours?|minutes?)|Math\.(?:floor|round)/i.test(expression)) return "2";
  if (/toLocaleDateString|date|time/i.test(expression)) return "9/2/2026";
  if (/price/i.test(expression)) return "$20";
  if (/location/i.test(expression)) return "Oslo";
  if (/actionLabel/i.test(expression)) return "Follow";
  if (/call/i.test(expression)) return "video call";
  if (/plan/i.test(expression)) return "Gold";
  if (/status|visibility/i.test(expression)) return "Active";
  if (/label|category|field|option|reason|topic|step|sub\b/i.test(expression)) return "All";
  if (/type|entityType/i.test(expression)) return "post";
  if (/content|body|caption|snippet|text/i.test(expression)) return "Shared text";
  return "Sample";
}

function materializeTemplate(source) {
  if (source.startsWith("{formatBirthDate(value)}")) return "14 Jan 1997 · public age 29";
  if (source.startsWith("Verification was rejected{")) {
    return "Verification was rejected: image unclear. Submit a clearer selfie to try again.";
  }
  let candidate = source;
  for (let pass = 0; pass < 8 && candidate.includes("{"); pass += 1) {
    candidate = candidate.replace(/\{([^{}]*)\}/g, (_, expression) => placeholderValue(expression));
  }
  return candidate.replace(/\s+/g, " ").trim();
}

function needsTranslation(candidate) {
  const stripped = candidate
    .replace(/\b(?:Sample|Oslo|Gold|Active|All|Follow)\b/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[\d\s.,:;!?%#·'"()/$+-]+/g, "");
  return /[A-Za-z]{2,}/.test(stripped);
}

const [headers, ...rows] = parseCsv(fs.readFileSync(COVERAGE_PATH, "utf8"));
const index = Object.fromEntries(headers.map((header, position) => [header, position]));
const patterns = extractRuntimePatterns(fs.readFileSync(DYNAMIC_PATH, "utf8"));
const uncovered = [];

for (const row of rows) {
  if (row[index.status] !== "dynamic-runtime") continue;
  const source = row[index.source_text];
  const candidate = materializeTemplate(source);
  if (!needsTranslation(candidate)) continue;
  if (patterns.some((pattern) => pattern.test(candidate))) continue;
  uncovered.push({ source, candidate, files: row[index.files] });
}

if (uncovered.length) {
  console.error(`Dynamic Sorani coverage failed: ${uncovered.length} runtime examples have no matching rule.`);
  for (const item of uncovered) {
    console.error(`- ${item.source}\n  example: ${item.candidate}\n  files: ${item.files}`);
  }
  process.exit(1);
}

console.log(`Dynamic Sorani coverage passed: ${patterns.length} runtime patterns cover all translatable dynamic examples.`);

// Pattern coverage alone cannot detect a translated time with the wrong unit.
const assert = require("node:assert/strict");
const { loadSource, evaluate, ts } = require("./lib/isolated-source-test.cjs");
const app = "rork-2026-main/expo/";
const legacy = loadSource(app + "lib/i18n/soraniLegacy.generated.ts");
const manual = loadSource(app + "lib/i18n/soraniManual.ts");
const dynamic = loadSource(app + "lib/i18n/soraniDynamic.ts", { imports: {
  "./soraniLegacy.generated": legacy, "./soraniManual": manual,
} });
const i18n = loadSource(app + "lib/i18n/index.ts", { imports: {
  "@/lib/i18n/soraniLegacy.generated": legacy,
  "@/lib/i18n/soraniManual": manual,
  "@/lib/i18n/soraniDynamic": dynamic,
  "@/lib/i18n/formatters": {},
  "./appLanguagePacks": { appLanguagePacks: { lookup: () => undefined } },
} });
const commentsFile = app + "components/CommentsSheet.tsx";
const comments = ts.createSourceFile(commentsFile, fs.readFileSync(path.join(ROOT, commentsFile), "utf8"), ts.ScriptTarget.Latest, true);
const formatters = comments.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === "formatCommentTime");
assert.equal(formatters.length, 1, "Test the actual comment timestamp formatter");
const now = Date.parse("2026-10-12T12:00:00Z");
class FixedDate extends Date { static now() { return now; } }
const formatCommentTime = evaluate(formatters[0].getText(comments) + "\nmodule.exports = formatCommentTime;", commentsFile, { globals: { Date: FixedDate } });
const localizedFile = app + "components/LocalizedText.tsx";
const localized = ts.createSourceFile(localizedFile, fs.readFileSync(path.join(ROOT, localizedFile), "utf8"), ts.ScriptTarget.Latest, true);
const childFunctions = localized.statements.filter(node => ts.isFunctionDeclaration(node) && node.name?.text === "localizeChildren");
assert.equal(childFunctions.length, 1);
const localizeChildren = evaluate(childFunctions[0].getText(localized) + "\nmodule.exports = localizeChildren;", localizedFile, { globals: {
  translateTextNode: i18n.translateTextNode,
  React: require(require.resolve("react", { paths: [path.join(ROOT, app)] })),
} });
const units = { m: "\u062e\u0648\u0644\u06d5\u06a9", h: "\u06a9\u0627\u062a\u0698\u0645\u06ce\u0631", d: "\u0695\u06c6\u0698" };
const failures = [];
let passed = 0;
const check = (name, run) => {
  try { run(); passed += 1; }
  catch (error) { failures.push({ name, detail: error.message }); }
};
for (const kind of ['image', 'audio']) check(`Existing message-media metadata failure: ${kind}`, () => {
  const source = `Could not save message ${kind} metadata`;
  const translated = i18n.translate(source, undefined, 'ckb');
  assert.match(translated, /[\u0600-\u06ff]/);
  assert.doesNotMatch(translated, /[A-Za-z]/);
  assert.equal(i18n.translate(source, undefined, 'en'), source);
});
for (const [minutes, label, unit] of [[1, "1m", "m"], [2, "2m", "m"], [59, "59m", "m"],
  [60, "1h", "h"], [119, "1h", "h"], [120, "2h", "h"], [1439, "23h", "h"],
  [1440, "1d", "d"], [2880, "2d", "d"]]) {
  const timestamp = new Date(now - minutes * 60000).toISOString();
  for (const language of ["en", "ckb"]) check(`${language}: comment age ${minutes} minutes`, () => {
    const actual = formatCommentTime(timestamp);
    assert.equal(actual, label);
    assert.deepEqual(localizeChildren(actual, language), [language === "en" ? label : `${label.slice(0, -1)} ${units[unit]}`]);
  });
}
for (const source of [undefined, "not-a-date", new Date(now + 60000).toISOString(), new Date(now - 59000).toISOString()]) {
  check(`Immediate or invalid comment time: ${source}`, () => {
    assert.equal(formatCommentTime(source), "Now");
    assert.equal(i18n.translateTextNode("Now", "ckb"), "\u0626\u06ce\u0633\u062a\u0627");
  });
}
for (const [suffix, unit] of Object.entries(units)) check(`Existing ${suffix} ago keeps the correct time unit`, () => {
  assert.equal(i18n.translateTextNode(`2${suffix} ago`, "ckb"), `2 ${unit} \u0644\u06d5\u0645\u06d5\u0648\u0628\u06d5\u0631`);
  assert.equal(i18n.translateTextNode(`2${suffix} ago`, "en"), `2${suffix} ago`);
});
check("Minute and hour rules require a complete numeric timestamp", () => {
  for (const source of ["member2h", "2h-note", "2m-note", "2h3m", "https://example.test/2h"]) {
    assert.equal(dynamic.translateSoraniDynamic(source), undefined);
  }
  assert.equal(i18n.translateTextNode("  2h  ", "ckb"), `  2 ${units.h}  `);
});
check("Comment timestamp JSX uses localized Text without opting out", () => {
  const binding = comments.statements.find(node => ts.isImportDeclaration(node) && node.moduleSpecifier.text === "@/components/LocalizedText");
  assert.ok(binding?.importClause?.namedBindings?.elements.some(item => item.name.text === "Text" && item.propertyName?.text === "LocalizedText"));
  const labels = [];
  const visit = node => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(comments) === "Text"
      && node.children.some(child => ts.isJsxExpression(child) && child.expression?.getText(comments) === "comment.timeAgo")) labels.push(node);
    ts.forEachChild(node, visit);
  };
  visit(comments);
  assert.equal(labels.length, 1);
  assert.ok(!labels[0].openingElement.attributes.properties.some(item => ts.isJsxSpreadAttribute(item) || item.name?.text === "translate"));
});
const memberCategories = ["Travel and guidance", "Food and catering", "Clothing and culture", "Music and events", "Beauty and wedding"];
for (const category of memberCategories) check(`Published member service category: ${category}`, () => {
  const translated = i18n.translate(category, undefined, "ckb");
  assert.match(translated, /[\u0600-\u06ff]/);
  assert.doesNotMatch(translated, /[A-Za-z]/);
  const filter = i18n.translate(`Filter services by ${category}`, undefined, "ckb");
  assert.ok(filter.includes(translated));
  assert.doesNotMatch(filter, /[A-Za-z]/);
  assert.equal(i18n.translate(category, undefined, "en"), category);
});
for (const key of ["grid", "saved", "liked"]) check(`Named profile content tab: ${key}`, () => {
  const source = `Open ${key} profile tab`;
  assert.doesNotMatch(i18n.translate(source, undefined, "ckb"), /[A-Za-z]/);
  assert.equal(i18n.translate(source, undefined, "en"), source);
});
for (const source of ["Kurdish variant: Sorani", "Kurdish variant: Kurmanji", "Kurdish variant: Mixed", "Content language: Same as app", "Content language: English", "Content language: Norwegian"]) {
  check(`Language option accessible name: ${source}`, () => {
    assert.doesNotMatch(i18n.translate(source, undefined, "ckb"), /[A-Za-z]/);
    assert.equal(i18n.translate(source, undefined, "en"), source);
  });
}
const postActions = ["Post options for", "Open media for", "Open", "Show comments for", "Hide comments for", "Like", "Unlike", "Share", "Save", "Remove saved", "Hide", "Report"];
for (const action of postActions) for (const snippet of ["", ": Music and events: my own words"]) {
  check(`Compound post action preserves original text: ${action}${snippet ? " with snippet" : ""}`, () => {
    const name = "Student · AI test";
    const source = `${action} ${name}'s post${snippet}`;
    const translated = i18n.translate(source, undefined, "ckb");
    assert.ok(translated.includes(name));
    if (snippet) assert.ok(translated.endsWith(snippet));
    assert.doesNotMatch(translated.replace(name, "").replace(snippet, ""), /[A-Za-z]/);
    assert.equal(i18n.translate(source, undefined, "en"), source);
  });
}
for (const snippet of ["", ": Music and events: my own words"]) {
  check(`Post hashtag action preserves tag, name and snippet${snippet ? " with snippet" : ""}`, () => {
    const name = "Student · AI test", tag = "KurdishCommunity";
    const source = `Search hashtag ${tag} from ${name}'s post${snippet}`;
    const translated = i18n.translate(source, undefined, "ckb");
    assert.ok(translated.includes(name));
    assert.ok(translated.includes(tag));
    if (snippet) assert.ok(translated.endsWith(snippet));
    assert.doesNotMatch(translated.replace(name, "").replace(tag, "").replace(snippet, ""), /[A-Za-z]/);
    assert.equal(i18n.translate(source, undefined, "en"), source);
  });
}
for (const [prefix, suffix] of [["Open service profile for ", ""], ["Message ", ""], ["Open ", " story"]]) {
  check(`Accessible member action outranks AI suffix: ${prefix}${suffix}`, () => {
    const name = "AI test · Student · AI test";
    const source = prefix + name + suffix;
    const translated = i18n.translate(source, undefined, "ckb");
    assert.ok(translated.includes(name));
    assert.doesNotMatch(translated.replace(name, ""), /[A-Za-z]/);
    assert.equal(i18n.translate(source, undefined, "en"), source);
  });
}
function sourceTree(file) {
  return ts.createSourceFile(file, fs.readFileSync(path.join(ROOT, app, file), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
for (const category of ["Life", "Kurdish concerts", "Dance and Govend", "Cultural nights", "Community events"]) {
  check(`Community category translates in visible and accessible labels: ${category}`, () => {
    const translated = i18n.translate(category, undefined, "ckb");
    assert.match(translated, /[\u0600-\u06ff]/);
    assert.doesNotMatch(translated, /[A-Za-z]/);
    const contexts = category === "Life"
      ? [`Filter questions by ${category}`, `${category} questions`, `Question category ${category}`]
      : [`Filter events by ${category}`, `Choose ${category} event category`, `More ${category} Events`];
    for (const source of contexts) {
      const label = i18n.translate(source, undefined, "ckb");
      assert.ok(label.includes(translated), label);
      assert.doesNotMatch(label, /[A-Za-z]/);
      assert.equal(i18n.translate(source, undefined, "en"), source);
    }
    assert.equal(i18n.translate(category, undefined, "en"), category);
  });
}
check("Question category Events outranks the generic event heading", () => {
  assert.equal(i18n.translate("Question category Events", undefined, "ckb"), "پۆلی پرسیار: ڕووداوەکان");
});
check("Known Newroz category does not absorb the event qualifier", () => {
  assert.equal(i18n.translate("Choose Newroz event category", undefined, "ckb"), "پۆلی ڕووداوی نەورۆز هەڵبژێرە");
});
for (const action of ["Like", "Unlike"]) for (const snippet of ["", ": Life: these are my own words"]) {
  check(`Comment action preserves author and original content: ${action}${snippet ? " with text" : ""}`, () => {
    const name = "Nishtiman · AI test";
    const source = `${action} ${name}'s comment${snippet}`;
    const actual = i18n.translate(source, undefined, "ckb");
    assert.ok(actual.includes(name));
    if (snippet) assert.ok(actual.endsWith(snippet));
    assert.doesNotMatch(actual.replace(name, "").replace(snippet, ""), /[A-Za-z]/);
    assert.equal(i18n.translate(source, undefined, "en"), source);
  });
}
for (const prefix of ["Reply to ", "Open event ", "Open event details for ", "Open event image for ", "RSVP to ", "Remove RSVP for "]) {
  for (const content of ["AI test · Life · AI test", "Life Events"]) {
    check(`Community action outranks content suffixes: ${prefix}${content}`, () => {
      const source = prefix + content;
      const actual = i18n.translate(source, undefined, "ckb");
      assert.ok(actual.includes(content), actual);
      assert.doesNotMatch(actual.replace(content, ""), /[A-Za-z]/);
      assert.equal(i18n.translate(source, undefined, "en"), source);
    });
  }
}
check("Web date and time accessible names use the active language", () => {
  const tree = sourceTree("app/create-event.tsx");
  const picker = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "PickerField");
  assert.ok(picker);
  const [attr] = nodesMatching(picker, node => ts.isPropertyAssignment(node) && ts.isStringLiteral(node.name) && node.name.text === "aria-label");
  assert.equal(attr.initializer.getText(tree), "t(label)");
  for (const language of ["en", "ckb"]) for (const label of ["Date", "Time"]) {
    const actual = evaluate("module.exports = " + attr.initializer.getText(tree), "picker-label.ts", { globals: {
      label, t: source => i18n.translate(source, undefined, language),
    } });
    if (language === "en") assert.equal(actual, label);
    else assert.doesNotMatch(actual, /[A-Za-z]/);
  }
});
function nodesMatching(tree, predicate) {
  const result = [];
  const visit = node => { if (predicate(node)) result.push(node); ts.forEachChild(node, visit); };
  visit(tree);
  return result;
}
for (const [file, label] of [["components/AppBottomNav.tsx", "Primary navigation"], ["app/(tabs)/profile/index.tsx", "Profile content"], ["app/(tabs)/(feed)/index.tsx", "Loading feed posts"]]) {
  check(`Native View label uses the active translator: ${label}`, () => {
    const tree = sourceTree(file);
    const attrs = nodesMatching(tree, node => ts.isJsxAttribute(node) && node.name.text === "accessibilityLabel"
      && node.initializer && ts.isJsxExpression(node.initializer)
      && node.initializer.expression?.getText(tree) === `t("${label}")`);
    assert.equal(attrs.length, 1);
    assert.doesNotMatch(i18n.translate(label, undefined, "ckb"), /[A-Za-z]/);
  });
}
for (const name of ["EditProfileSection", "ProfileActionRow"]) check(`Profile section composed from localized system strings: ${name}`, () => {
  const tree = sourceTree("app/edit-profile.tsx");
  const fn = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(fn);
  const [attr] = nodesMatching(fn, node => ts.isJsxAttribute(node) && node.name.text === "accessibilityLabel");
  const expr = attr.initializer.expression.getText(tree);
  for (const language of ["en", "ckb"]) {
    const title = "About", description = "Short bio appears in profile previews. About me appears on your full profile.";
    const actual = evaluate("module.exports = " + expr, "section-label.ts", { globals: {
      title, description, t: source => i18n.translate(source, undefined, language),
    } });
    if (language === "ckb") assert.doesNotMatch(actual, /[A-Za-z]/);
    else assert.equal(actual, `${title}. ${description}`);
  }
});
check("Settings summaries translate system choices but keep stored values unchanged", () => {
  const tree = sourceTree("app/(tabs)/profile/settings.tsx");
  const preferenceSummary = { language: "ckb", ageRange: "18-60", distance: "80 km", genderPreference: "Everyone", intent: "Friendship" };
  const unchanged = JSON.stringify(preferenceSummary);
  const subtitle = label => {
    const [item] = nodesMatching(tree, node => ts.isObjectLiteralExpression(node) && node.properties.some(prop =>
      ts.isPropertyAssignment(prop) && prop.name.getText(tree) === "label" && ts.isStringLiteral(prop.initializer) && prop.initializer.text === label));
    return item.properties.find(prop => ts.isPropertyAssignment(prop) && prop.name.getText(tree) === "subtitle").initializer.getText(tree);
  };
  for (const label of ["Language", "Dating Preferences"]) {
    const value = evaluate("module.exports = " + subtitle(label), "settings-subtitle.ts", { globals: {
      preferenceSummary, t: source => i18n.translate(source, undefined, "ckb"),
      getAppLanguageDefinition: i18n.getAppLanguageDefinition, normalizeAppLanguage: i18n.normalizeAppLanguage,
    } });
    assert.doesNotMatch(i18n.translateTextNode(value, "ckb"), /[A-Za-z]/);
  }
  assert.equal(JSON.stringify(preferenceSummary), unchanged);
});
for (const source of ["Map", "1 review", "2 reviews", "0 reviews", "20 reviews", "1 service", "2 services", "Gallery 1 preview", "Gallery 8 preview"]) {
  check(`Service UI label translates: ${source}`, () => {
    assert.doesNotMatch(i18n.translate(source, undefined, "ckb"), /[A-Za-z]/);
    assert.equal(i18n.translate(source, undefined, "en"), source);
  });
}
for (const category of ["Food and catering", "Clothing and culture", "Music and events", "Travel and guidance", "Beauty and wedding"]) {
  check(`Service subcategory accessible label translates: ${category}`, () => {
    const source = `Toggle ${category} service subcategory`;
    assert.doesNotMatch(i18n.translate(source, undefined, "ckb"), /[A-Za-z]/);
    assert.equal(i18n.translate(source, undefined, "en"), source);
  });
}
check("Service preview localizes system summary without changing the entered price", () => {
  const tree = sourceTree("app/create-service-profile.tsx");
  const [element] = nodesMatching(tree, node => ts.isJsxElement(node) && node.openingElement.tagName.getText(tree) === "Text"
    && node.openingElement.getText(tree).includes("styles.previewCategory"));
  assert.ok(element.openingElement.getText(tree).includes("translate={false}"));
  const expressions = element.children.filter(ts.isJsxExpression).map(node => node.expression.getText(tree));
  for (const language of ["en", "ckb"]) for (const price of ["Private", "", "From 650 NOK"]) {
    const actual = expressions.map(expression => evaluate("module.exports = " + expression, "service-preview.ts", { globals: {
      t: source => i18n.translate(source, undefined, language),
      selectedCategoryData: { label: "Food and catering" }, servicesOffered: [{}], price,
      formatServiceCount: count => `${count} ${count === 1 ? "service" : "services"}`,
    } }));
    assert.equal(actual[2], price || i18n.translate("Price indication", undefined, language));
    if (language === "ckb") assert.doesNotMatch(actual.slice(0, 2).join(" / "), /[A-Za-z]/);
    else assert.deepEqual(actual.slice(0, 2), ["Food and catering", "1 service"]);
  }
});
check("Service creation image labels use the active language", () => {
  const tree = sourceTree("app/create-service-profile.tsx");
  const images = nodesMatching(tree, node => ts.isJsxSelfClosingElement(node) && node.tagName.getText(tree) === "Image");
  const labels = images.flatMap(node => node.attributes.properties.filter(attr => ts.isJsxAttribute(attr) && attr.name.text === "accessibilityLabel"));
  assert.equal(labels.length, 4);
  for (const attr of labels) {
    assert.ok(ts.isJsxExpression(attr.initializer));
    assert.match(attr.initializer.expression.getText(tree), /^t\(/);
  }
  for (const source of ["Build your service identity.", "Show what people can book.", "Place it in the right search.", "Choose how it should appear.", "Make the profile visual.", "Review and create."])
    assert.doesNotMatch(i18n.translate(source, undefined, "ckb"), /[A-Za-z]/);
});
check("Service map owned labels use the active language without translating provider names", () => {
  const tree = sourceTree("components/ServiceMapCanvas.tsx");
  for (const source of ["OpenStreetMap service locations", "Service locations map"]) {
    const [attr] = nodesMatching(tree, node => ts.isPropertyAssignment(node) && node.initializer.getText(tree) === `t("${source}")`);
    assert.ok(attr, source);
    assert.notEqual(i18n.translate(source, undefined, "ckb"), source);
  }
  const labels = nodesMatching(tree, node => ts.isJsxAttribute(node) && node.name.text === "accessibilityLabel"
    && node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression.getText(tree) === "t(`${point.label} map location`)");
  assert.equal(labels.length, 1);
  for (const name of ["Student · AI test", "AI test · Kurdish Language Support · AI test"]) {
    const source = `${name} map location`;
    const translated = i18n.translate(source, undefined, "ckb");
    assert.ok(translated.includes(name));
    assert.doesNotMatch(translated.replace(name, ""), /[A-Za-z]/);
    assert.equal(i18n.translate(source, undefined, "en"), source);
  }
});
for (const name of ["Student", "AI test · Newroz Beauty Studio · AI test", "Private · AI test"]) {
  check(`Map list action keeps provider name: ${name}`, () => {
    const source = `Open map location for ${name}`;
    const translated = i18n.translate(source, undefined, "ckb");
    assert.ok(translated.includes(name));
    assert.doesNotMatch(translated.replace(name, ""), /[A-Za-z]/);
    assert.equal(i18n.translate(source, undefined, "en"), source);
  });
}
for (const count of [0, 1, 8, 100]) check(`Map counts translate as complete sentences: ${count}`, () => {
  const tree = sourceTree("app/service-map.tsx");
  for (const suffix of ["locations on map", "available from Services and chat."]) {
    const [expression] = nodesMatching(tree, node => ts.isTemplateExpression(node) && node.getText(tree).includes(suffix));
    assert.ok(expression, suffix);
    if (suffix === "available from Services and chat.") {
      const fragments = nodesMatching(tree, node => ts.isStringLiteral(node) && ["provider remains", "providers remain"].includes(node.text));
      assert.equal(fragments.length, 2);
      for (const fragment of fragments) {
        assert.ok(ts.isConditionalExpression(fragment.parent));
        assert.ok(ts.isTemplateSpan(fragment.parent.parent));
        assert.equal(fragment.parent.parent.parent, expression);
      }
    }
    const source = evaluate("module.exports = " + expression.getText(tree), "map-count.ts", { globals: {
      providers: Array(count).fill({}), onlineProviderCount: count, mappedProviderCount: count,
    } });
    assert.ok(source.startsWith(`${count} `));
    assert.doesNotMatch(i18n.translate(source, undefined, "ckb"), /[A-Za-z]/);
    assert.equal(i18n.translate(source, undefined, "en"), source);
  }
});
for (const [mapped, total] of [[0, 0], [0, 8], [6, 8], [8, 100]]) check(`Map translation retains mapped and total counts: ${mapped}/${total}`, () => {
  const source = `${mapped} of ${total} locations on map`;
  assert.equal(i18n.translate(source, undefined, "ckb"), `${mapped} لە ${total} شوێن لەسەر نەخشە`);
  assert.equal(i18n.translate(source, undefined, "en"), source);
});
check("Map approximate-coordinate fallback translates without inventing coordinates", () => {
  assert.equal(i18n.translate("Approximate", undefined, "ckb"), "نزیکەیی");
  assert.equal(i18n.translate("Approximate", undefined, "en"), "Approximate");
});
check("Remote service metadata is translated rather than shown as an English coordinate", () => {
  assert.equal(i18n.translate("Remote", undefined, "ckb"), "لە دوورەوە");
  assert.equal(i18n.translate("Remote", undefined, "en"), "Remote");
});
for (const [location, physical] of [["Online", false], ["Remote", false], ["Online service", false], ["", false], ["Berlin, Germany", true], ["Private venue, Oslo", true]]) {
  check(`Map location metadata translates remote status but preserves supplied places: ${location}`, () => {
    const tree = sourceTree("app/service-map.tsx");
    const [label] = nodesMatching(tree, node => ts.isJsxElement(node)
      && node.openingElement.tagName.getText(tree) === "Text"
      && node.children.some(child => ts.isJsxExpression(child) && child.expression?.getText(tree).includes("provider.location")));
    assert.ok(label);
    const attr = label.openingElement.attributes.properties.find(node => ts.isJsxAttribute(node) && node.name.text === "translate");
    assert.ok(attr && ts.isJsxExpression(attr.initializer));
    const expression = label.children.find(node => ts.isJsxExpression(node) && node.expression);
    const globals = { provider: { location }, providerHasPhysicalLocation: physical };
    const translate = evaluate("module.exports = " + attr.initializer.expression.getText(tree), "online-translate.ts", { globals });
    const text = evaluate("module.exports = " + expression.expression.getText(tree), "online-location.ts", { globals });
    assert.equal(translate, !physical);
    assert.equal(text, physical ? location : "Online");
    if (translate) assert.doesNotMatch(i18n.translate(text, undefined, "ckb"), /[A-Za-z]/);
  });
}
check("Service map content fits narrow screens without shrinking header controls", () => {
  const tree = sourceTree("app/service-map.tsx");
  const [declaration] = nodesMatching(tree, node => ts.isVariableDeclaration(node) && node.name.getText(tree) === "styles");
  for (const OS of ["web", "ios", "android"]) {
    const styles = evaluate("module.exports = " + declaration.initializer.getText(tree), "map-layout.ts", { globals: {
      Platform: { OS }, StyleSheet: { create: value => value, hairlineWidth: 1 },
    } });
    assert.equal(styles.content.width, "100%");
    assert.equal(styles.headerTitle.flex, 1);
    assert.equal(styles.headerTitle.minWidth, 0);
    assert.equal(styles.providerInfo.minWidth, 0);
    assert.equal(styles.iconButton.width, 44);
    assert.equal(styles.iconButton.height, 44);
  }
});
check("Rejected sign-in explains credentials without identifying which field was wrong", () => {
  const source = "Invalid login credentials";
  assert.equal(i18n.translate(source, undefined, "ckb"), "ئیمەیڵ یان وشەی نهێنی هەڵەیە.");
  assert.equal(i18n.translateStatic(source, undefined, "ckb"), "ئیمەیڵ یان وشەی نهێنی هەڵەیە.");
  assert.equal(i18n.translate(source, undefined, "en"), source);
});
check("Credential rejection normalization keeps other invalid-data errors separate", () => {
  assert.equal(i18n.translate("  INVALID   LOGIN credentials  ", undefined, "ckb"), "ئیمەیڵ یان وشەی نهێنی هەڵەیە.");
  assert.equal(i18n.translate("Invalid server payload", undefined, "ckb"), "داتای وەرگیراو دروست نییە. دووبارە هەوڵ بدە.");
});
if (failures.length) {
  console.error(JSON.stringify({ check: "comment-time-locale", passed, failed: failures.length, failures }, null, 2));
  process.exit(1);
}
console.log(`Sorani runtime localization passed: ${passed} checks using actual formatters, JSX expressions and bundled translator.`);

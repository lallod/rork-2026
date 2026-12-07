#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const docsDir = path.join(root, "docs");
const manifestPath = path.join(docsDir, "synthetic-photo-realistic-pilot-manifest.csv");
const promptsPath = path.join(docsDir, "synthetic-photo-realistic-pilot-prompts.md");

const situations = [
  {
    key: "primary_portrait",
    label: "Primary profile portrait",
    prompt:
      "clear face, natural smartphone selfie or close portrait, realistic skin texture, relaxed expression, ordinary dating app main photo",
  },
  {
    key: "diaspora_lifestyle",
    label: "Diaspora everyday lifestyle",
    prompt:
      "everyday Kurdish diaspora life in a European city, cafe, street, university, work break, park, train station, or apartment light",
  },
  {
    key: "kurdish_culture",
    label: "Kurdish culture / Newroz / traditional style",
    prompt:
      "subtle Kurdish cultural identity, Newroz colors, Kurdish celebration, modern Kurdish diaspora styling, or tasteful traditional clothing",
  },
  {
    key: "full_body_activity",
    label: "Full body / activity / style",
    prompt:
      "fuller body framing or natural activity photo, walking, nature, dinner, event, city outfit, travel, or casual social setting",
  },
];

const countries = [
  ["Norway", "Oslo/Bergen/Trondheim diaspora style, Nordic light, modern casual layers"],
  ["Norway", "Oslo/Bergen/Trondheim diaspora style, Nordic light, modern casual layers"],
  ["Sweden", "Stockholm/Gothenburg diaspora style, clean city streets, cafe culture"],
  ["Sweden", "Stockholm/Gothenburg diaspora style, clean city streets, cafe culture"],
  ["Germany", "Berlin/Hamburg/Cologne diaspora style, urban apartment or street setting"],
  ["Germany", "Berlin/Hamburg/Cologne diaspora style, urban apartment or street setting"],
  ["Denmark", "Copenhagen diaspora style, soft daylight, simple Scandinavian clothing"],
  ["Netherlands", "Amsterdam/Rotterdam diaspora style, bike-friendly streets and cafes"],
  ["UK", "London/Manchester diaspora style, cloudy street or cafe light"],
  ["France", "Paris/Lyon diaspora style, understated city fashion"],
];

const agePlan = [
  ...Array.from({ length: 6 }, (_, index) => ({ group: "18-22", age: [19, 20, 21, 22, 21, 20][index] })),
  ...Array.from({ length: 20 }, (_, index) => ({ group: "23-29", age: [23, 24, 25, 26, 27, 28, 29, 24, 26, 28][index % 10] })),
  ...Array.from({ length: 10 }, (_, index) => ({ group: "30-36", age: [30, 31, 32, 33, 34, 35, 36, 31, 33, 35][index] })),
  ...Array.from({ length: 4 }, (_, index) => ({ group: "37-45", age: [38, 40, 42, 44][index] })),
];

const styleByGender = {
  woman: [
    "modern Kurdish diaspora woman, natural makeup or no makeup, realistic hair, modest-to-modern casual style",
    "young Kurdish woman, Scandinavian casual outfit, knitwear or coat, normal dating app selfie",
    "Kurdish woman with soft everyday style, cafe light, no glamour retouching",
    "Kurdish diaspora woman with tasteful Newroz or traditional dress detail where relevant",
  ],
  man: [
    "modern Kurdish diaspora man, natural beard or clean-shaven variation, casual jacket or knitwear",
    "young Kurdish man, Scandinavian casual outfit, realistic smartphone photo",
    "Kurdish man with everyday city style, cafe or street light, no model pose",
    "Kurdish diaspora man with tasteful Newroz or traditional clothing detail where relevant",
  ],
};

function csvEscape(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function personRows() {
  const rows = [];
  for (let index = 0; index < 40; index += 1) {
    const gender = index % 2 === 0 ? "woman" : "man";
    const personNumber = String(index + 1).padStart(3, "0");
    const age = agePlan[index];
    const [country, countryStyle] = countries[index % countries.length];
    const cultureIntensity = index % 4 === 0 ? "strong" : index % 3 === 0 ? "medium" : "subtle";
    const wardrobeBase = styleByGender[gender][index % styleByGender[gender].length];
    const personId = `pilot-${personNumber}-${gender}-${age.age}-${slug(country)}`;

    for (const [photoIndex, situation] of situations.entries()) {
      const fileBase = `${personId}-${photoIndex + 1}-${situation.key}`;
      const fullTraditional =
        situation.key === "kurdish_culture" && cultureIntensity === "strong"
          ? "include one tasteful Kurdish traditional outfit or Newroz-inspired clothing, realistic not costume-like"
          : "keep cultural styling natural and not costume-like";

      const prompt = [
        "Photorealistic fictional non-real person for a dating app synthetic profile.",
        `Subject: ${gender}, age ${age.age}, Kurdish diaspora inspired, ${country} context.`,
        `Wardrobe and identity: ${wardrobeBase}. ${fullTraditional}.`,
        `Scene: ${countryStyle}; ${situation.prompt}.`,
        "Image style: candid smartphone photo, plausible real profile photo, natural lighting, normal background, realistic skin texture, slight imperfection, not studio-perfect.",
        "Safety: no celebrity resemblance, no real person identity, no text, no logo, no watermark, no minors, no sexualized pose, no group confusion.",
        "Composition: single clear subject, dating app crop friendly, face visible unless full-body activity still shows face.",
      ].join(" ");

      rows.push({
        person_id: personId,
        image_slot: photoIndex + 1,
        filename: `${fileBase}.webp`,
        gender,
        age: age.age,
        age_group: age.group,
        country_scope: country,
        situation: situation.key,
        situation_label: situation.label,
        culture_intensity: cultureIntensity,
        max_profile_assignments: situation.key === "primary_portrait" ? 12 : 18,
        prompt,
      });
    }
  }
  return rows;
}

const rows = personRows();
const header = [
  "person_id",
  "image_slot",
  "filename",
  "gender",
  "age",
  "age_group",
  "country_scope",
  "situation",
  "situation_label",
  "culture_intensity",
  "max_profile_assignments",
  "prompt",
];

const csv = [header.join(","), ...rows.map((row) => header.map((key) => csvEscape(row[key])).join(","))].join("\n");

const prompts = `# Realistic Synthetic Photo Pilot

This pilot replaces the illustrative synthetic image pool with realistic, fictional, non-real profile photos.

## Pilot Scope

- 40 synthetic people
- 160 total images
- 20 women and 20 men
- Age distribution:
  - 18-22: 6 people
  - 23-29: 20 people
  - 30-36: 10 people
  - 37-45: 4 people
  - 46+: 0 people
- 4 photos per person:
  - primary portrait
  - diaspora lifestyle
  - Kurdish culture / Newroz / traditional style
  - full body / activity / style

## Full Production Target

- 450 synthetic people
- 1,800 unique images
- 225 women and 225 men
- Age distribution:
  - 18-22: 70 people
  - 23-29: 210 people
  - 30-36: 110 people
  - 37-45: 50 people
  - 46-55: 10 people
  - 56+: 0 people

## Quality Rules

- Every image must be photorealistic and look like a normal dating-app photo.
- Every person must be fictional and non-real.
- No celebrity resemblance, no watermarks, no text, no logos.
- No minors.
- No sexualized images.
- No confusing group photos.
- Same synthetic person must stay visually consistent across their 4 images.
- Kurdish style should feel natural: diaspora fashion first, traditional/Newroz details in a controlled share of images.
- Real users continue to use their own uploaded photos. These images are only for internally flagged synthetic profiles.

## Manifest

The generated CSV is:

\`\`\`text
docs/synthetic-photo-realistic-pilot-manifest.csv
\`\`\`

Each row is one image prompt and target filename.
`;

fs.writeFileSync(manifestPath, `${csv}\n`, "utf8");
fs.writeFileSync(promptsPath, prompts, "utf8");

console.log(`Wrote ${rows.length} pilot image rows.`);
console.log(manifestPath);
console.log(promptsPath);

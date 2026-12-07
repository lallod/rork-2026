const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const docsDir = path.join(root, "docs");

const cities = [
  ["Berlin", "Germany", 52.52, 13.405], ["Hamburg", "Germany", 53.5511, 9.9937],
  ["Cologne", "Germany", 50.9375, 6.9603], ["Frankfurt", "Germany", 50.1109, 8.6821],
  ["Munich", "Germany", 48.1351, 11.582], ["Stuttgart", "Germany", 48.7758, 9.1829],
  ["Essen", "Germany", 51.4556, 7.0116], ["Dortmund", "Germany", 51.5136, 7.4653],
  ["Dusseldorf", "Germany", 51.2277, 6.7735], ["Hannover", "Germany", 52.3759, 9.732],
  ["Stockholm", "Sweden", 59.3293, 18.0686], ["Gothenburg", "Sweden", 57.7089, 11.9746],
  ["Malmo", "Sweden", 55.605, 13.0038], ["Uppsala", "Sweden", 59.8586, 17.6389],
  ["Orebro", "Sweden", 59.2753, 15.2134], ["Vasteras", "Sweden", 59.6099, 16.5448],
  ["London", "United Kingdom", 51.5072, -0.1276], ["Manchester", "United Kingdom", 53.4808, -2.2426],
  ["Birmingham", "United Kingdom", 52.4862, -1.8904], ["Leeds", "United Kingdom", 53.8008, -1.5491],
  ["Glasgow", "United Kingdom", 55.8642, -4.2518], ["Paris", "France", 48.8566, 2.3522],
  ["Marseille", "France", 43.2965, 5.3698], ["Lyon", "France", 45.764, 4.8357],
  ["Strasbourg", "France", 48.5734, 7.7521], ["Toulouse", "France", 43.6047, 1.4442],
  ["Amsterdam", "Netherlands", 52.3676, 4.9041], ["Rotterdam", "Netherlands", 51.9244, 4.4777],
  ["The Hague", "Netherlands", 52.0705, 4.3007], ["Utrecht", "Netherlands", 52.0907, 5.1214],
  ["Arnhem", "Netherlands", 51.9851, 5.8987], ["Brussels", "Belgium", 50.8503, 4.3517],
  ["Antwerp", "Belgium", 51.2194, 4.4025], ["Ghent", "Belgium", 51.0543, 3.7174],
  ["Vienna", "Austria", 48.2082, 16.3738], ["Graz", "Austria", 47.0707, 15.4395],
  ["Linz", "Austria", 48.3069, 14.2858], ["Zurich", "Switzerland", 47.3769, 8.5417],
  ["Basel", "Switzerland", 47.5596, 7.5886], ["Geneva", "Switzerland", 46.2044, 6.1432],
  ["Oslo", "Norway", 59.9139, 10.7522], ["Bergen", "Norway", 60.3913, 5.3221],
  ["Stavanger", "Norway", 58.97, 5.7331], ["Copenhagen", "Denmark", 55.6761, 12.5683],
  ["Aarhus", "Denmark", 56.1629, 10.2039], ["Odense", "Denmark", 55.4038, 10.4024],
  ["Helsinki", "Finland", 60.1699, 24.9384], ["Milan", "Italy", 45.4642, 9.19],
  ["Athens", "Greece", 37.9838, 23.7275], ["Dublin", "Ireland", 53.3498, -6.2603],
];

const femaleNames = [
  "Rojin", "Dilan", "Berfin", "Avin", "Narin", "Jiyan", "Rojda", "Helin", "Zilan", "Sara",
  "Lorin", "Delal", "Ronya", "Arya", "Viyan", "Barin", "Nujin", "Sarya", "Jinda", "Nalin",
  "Havin", "Lavin", "Ruken", "Derya", "Zerin", "Arez", "Binevs", "Cilan", "Evin", "Gulan",
  "Hazal", "Jale", "Kezban", "Lale", "Mizgin", "Nudem", "Pelin", "Rezan", "Silan", "Tara",
  "Vejin", "Xezal", "Yara", "Zozan", "Ava", "Bahar", "Canda", "Eylem", "Gonul", "Hevi",
];

const maleNames = [
  "Baran", "Azad", "Shivan", "Aram", "Kawa", "Diyar", "Renas", "Soran", "Jiyan", "Mirza",
  "Alan", "Aso", "Bawer", "Cem", "Dara", "Erdal", "Ferhat", "Goran", "Hozan", "Ivan",
  "Karwan", "Levent", "Mazlum", "Nawroz", "Omer", "Peshraw", "Reber", "Serhat", "Turan", "Welat",
  "Xelil", "Yilmaz", "Zana", "Agir", "Botan", "Ciwan", "Dilshad", "Eren", "Firat", "Hawar",
  "Jan", "Kendal", "Lokman", "Miran", "Nihat", "Orhan", "Rojhat", "Salar", "Teko", "Vano",
];

const occupations = [
  "Student", "Nurse", "Teacher", "Software developer", "Designer", "Engineer", "Accountant", "Social worker",
  "Marketing coordinator", "Pharmacist", "Architect", "Electrician", "Project coordinator", "Chef", "Physiotherapist",
  "Business owner", "Photographer", "Researcher", "Mechanic", "Customer adviser",
];
const interests = [
  ["Newroz", "Kurdish language", "Dolma / Yaprakh", "Travel"],
  ["Kurdish pop", "Govend / Halparke / Shayi", "Coffee", "Photography"],
  ["Kurdish history", "Kurdish cinema", "Reading", "Movies & series"],
  ["Daf / tanbur / saz", "Dengbêj & stran", "Fitness", "Football"],
  ["Kurdish poetry", "Traditional clothing", "Cooking", "Technology"],
];

function seededShuffle(values, seed) {
  const result = [...values];
  let state = seed >>> 0;
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const swap = state % (index + 1);
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function repeatAges(values, count) {
  return Array.from({ length: count }, (_, index) => values[index % values.length]);
}

const masterIdentityAges = {
  female: [21, 23, 24, 25, 27, 29, 32, 35, 39, 44],
  male: [20, 23, 24, 26, 28, 29, 33, 37, 41, 45],
};

const masterIdentities = ["female", "male"].flatMap((gender) => {
  const names = gender === "female" ? femaleNames : maleNames;
  return masterIdentityAges[gender].map((age, index) => ({
    image_identity_key: `AI-${gender === "female" ? "F" : "M"}-${String(index + 1).padStart(2, "0")}`,
    display_name: names[index],
    gender,
    age,
    occupation: occupations[(index + (gender === "male" ? 7 : 0)) % occupations.length],
    interests: interests[(index + (gender === "male" ? 2 : 0)) % interests.length],
  }));
});

const identitiesByGender = {
  female: masterIdentities.filter((identity) => identity.gender === "female"),
  male: masterIdentities.filter((identity) => identity.gender === "male"),
};

function csvCell(value) {
  const text = Array.isArray(value) ? value.join("|") : String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

function csv(rows, columns) {
  return `${columns.join(",")}\n${rows.map((row) => columns.map((column) => csvCell(row[column])).join(",")).join("\n")}\n`;
}

const currentYear = new Date().getUTCFullYear();
const profiles = [];
for (const [cityIndex, [city, country, latitude, longitude]] of cities.entries()) {
  for (const gender of ["female", "male"]) {
    for (let citySlot = 0; citySlot < 2; citySlot += 1) {
      const genderIndex = cityIndex * 2 + citySlot;
      const identity = identitiesByGender[gender][genderIndex % 10];
      const globalIndex = profiles.length + 1;
      profiles.push({
        slot_id: `AI200-${String(globalIndex).padStart(3, "0")}`,
        image_identity_key: identity.image_identity_key,
        display_name: identity.display_name,
        gender,
        age: identity.age,
        birth_date: `${currentYear - identity.age}-06-${String((Number(identity.image_identity_key.slice(-2)) % 27) + 1).padStart(2, "0")}`,
        city,
        country,
        latitude,
        longitude,
        occupation: identity.occupation,
        education: globalIndex % 3 === 0 ? "University or vocational education" : "Higher education",
        interests: identity.interests,
        region: ["bakur", "bashur", "rojava", "rojhalat"][(globalIndex - 1) % 4],
        dialect: globalIndex % 2 === 0 ? "kurmanji" : "sorani",
        image_status: "generate_shared_identity",
        disclosure: "AI-generated test profile. This is not a real person and cannot match or message.",
      });
    }
  }
}

const situations = [
  [0, "primary_portrait", "natural smartphone main portrait, clear face, ordinary indoor or street background"],
  [1, "daily_lifestyle", "candid everyday hobby or work-life photo in the assigned European city"],
  [2, "culture_style", "tasteful Kurdish diaspora or Newroz-inspired outfit, natural and not costume-like"],
  [3, "full_body_activity", "natural full-body activity, walk, cafe, sport, event, nature, or travel setting"],
];

const imageRows = masterIdentities.flatMap((identity) => situations.map(([imageSlot, situation, scene]) => ({
  image_identity_key: identity.image_identity_key,
  image_slot: imageSlot,
  filename: `${identity.image_identity_key.toLowerCase()}-${imageSlot + 1}-${situation}.webp`,
  gender: identity.gender,
  age: identity.age,
  city: "Reusable European setting",
  country: "European diaspora",
  situation,
  prompt: [
    "Photorealistic fictional adult for a clearly disclosed AI dating-app test profile.",
    `Keep the same fictional ${identity.gender} identity, age ${identity.age}, across all four images for ${identity.image_identity_key}.`,
    "Kurdish diaspora context in a neutral European setting without recognizable city landmarks, so the image set can be reused across city test profiles.",
    `Scene: ${scene}.`,
    `Interests: ${identity.interests.join(", ")}.`,
    "Natural phone-camera lighting, realistic skin texture, slight imperfections, no glamour retouching.",
    "One adult only, face identifiable across the set, no celebrity resemblance, no real-person identity, no text, logo, watermark, minors, sexualized pose, or group confusion.",
  ].join(" "),
})));

fs.mkdirSync(docsDir, { recursive: true });
fs.writeFileSync(path.join(docsDir, "disclosed-ai-profile-200-catalog.csv"), csv(profiles, [
  "slot_id", "image_identity_key", "display_name", "gender", "age", "birth_date", "city", "country", "latitude", "longitude",
  "occupation", "education", "interests", "region", "dialect", "image_status", "disclosure",
]), "utf8");
fs.writeFileSync(path.join(docsDir, "disclosed-ai-profile-200-image-prompts.csv"), csv(imageRows, [
  "image_identity_key", "image_slot", "filename", "gender", "age", "city", "country", "situation", "prompt",
]), "utf8");

const ageCounts = profiles.reduce((counts, profile) => {
  const bucket = profile.age <= 22 ? "18-22" : profile.age <= 29 ? "23-29" : profile.age <= 37 ? "30-37" : profile.age <= 45 ? "38-45" : "46+";
  counts[bucket] = (counts[bucket] ?? 0) + 1;
  return counts;
}, {});
const catalogReport = {
  generatedAt: new Date().toISOString(),
  kind: "catalog-evidence",
  executionPlan: "../PLAN.md",
  profiles: profiles.length,
  imageIdentities: masterIdentities.length,
  imageRows: imageRows.length,
  cities: cities.length,
  ageCounts,
  changesLiveData: false,
  authorizesActivation: false,
};
fs.writeFileSync(
  path.join(docsDir, "disclosed-ai-profile-200-catalog-summary.json"),
  JSON.stringify(catalogReport, null, 2) + "\n",
  "utf8",
);

const genderCounts = profiles.reduce((counts, profile) => ({ ...counts, [profile.gender]: (counts[profile.gender] ?? 0) + 1 }), {});
console.log(JSON.stringify({
  ok: profiles.length === 200 && imageRows.length === 80 && masterIdentities.length === 20 && cities.length === 50 && genderCounts.female === 100 && genderCounts.male === 100,
  profiles: profiles.length,
  images: imageRows.length,
  cities: cities.length,
  genderCounts,
  ageCounts,
  sharedImageIdentities: masterIdentities.length,
  profilesPerImageIdentity: profiles.length / masterIdentities.length,
}));

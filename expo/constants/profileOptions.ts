export interface ProfileOption {
  value: string;
  label: string;
  emoji?: string;
}

export interface OptionCategory {
  id: string;
  name: string;
  description: string;
  multiSelect: boolean;
  options: ProfileOption[];
}

export const OCCUPATIONS: ProfileOption[] = [
  { value: "doctor", label: "Doctor", emoji: "🩺" },
  { value: "nurse", label: "Nurse", emoji: "👩‍⚕️" },
  { value: "engineer", label: "Engineer", emoji: "⚙️" },
  { value: "software_developer", label: "Software Developer", emoji: "💻" },
  { value: "ux_designer", label: "UX Designer", emoji: "🎨" },
  { value: "architect", label: "Architect", emoji: "🏛️" },
  { value: "teacher", label: "Teacher", emoji: "📚" },
  { value: "professor", label: "Professor", emoji: "🎓" },
  { value: "lawyer", label: "Lawyer", emoji: "⚖️" },
  { value: "journalist", label: "Journalist", emoji: "📰" },
  { value: "entrepreneur", label: "Entrepreneur", emoji: "🚀" },
  { value: "business_owner", label: "Business Owner", emoji: "🏪" },
  { value: "accountant", label: "Accountant", emoji: "📊" },
  { value: "pharmacist", label: "Pharmacist", emoji: "💊" },
  { value: "dentist", label: "Dentist", emoji: "🦷" },
  { value: "psychologist", label: "Psychologist", emoji: "🧠" },
  { value: "social_worker", label: "Social Worker", emoji: "🤝" },
  { value: "artist", label: "Artist", emoji: "🎭" },
  { value: "musician", label: "Musician", emoji: "🎵" },
  { value: "photographer", label: "Photographer", emoji: "📸" },
  { value: "chef", label: "Chef", emoji: "👨‍🍳" },
  { value: "translator", label: "Translator", emoji: "🌐" },
  { value: "researcher", label: "Researcher", emoji: "🔬" },
  { value: "student", label: "Student", emoji: "📖" },
  { value: "nurse_assistant", label: "Nurse Assistant", emoji: "🏥" },
  { value: "police", label: "Police Officer", emoji: "👮" },
  { value: "military", label: "Military", emoji: "🪖" },
  { value: "driver", label: "Driver", emoji: "🚗" },
  { value: "construction", label: "Construction", emoji: "🔨" },
  { value: "retail", label: "Retail", emoji: "🛍️" },
  { value: "other", label: "Other", emoji: "💼" },
];

export const EDUCATION_LEVELS: ProfileOption[] = [
  { value: "high_school", label: "High School", emoji: "🏫" },
  { value: "vocational", label: "Vocational Training", emoji: "🔧" },
  { value: "some_college", label: "Some College", emoji: "📚" },
  { value: "bachelors", label: "Bachelor's Degree", emoji: "🎓" },
  { value: "masters", label: "Master's Degree", emoji: "🎓" },
  { value: "phd", label: "PhD / Doctorate", emoji: "👨‍🔬" },
  { value: "medical_degree", label: "Medical Degree", emoji: "🩺" },
  { value: "law_degree", label: "Law Degree", emoji: "⚖️" },
  { value: "self_taught", label: "Self-taught", emoji: "💡" },
  { value: "other", label: "Other", emoji: "📖" },
];

export const RELIGIONS: ProfileOption[] = [
  { value: "muslim_sunni", label: "Muslim – Sunni", emoji: "☪️" },
  { value: "muslim_shia", label: "Muslim – Shia", emoji: "☪️" },
  { value: "yezidi", label: "Yezidi", emoji: "🕊️" },
  { value: "christian", label: "Christian", emoji: "✝️" },
  { value: "jewish", label: "Jewish", emoji: "✡️" },
  { value: "zoroastrian", label: "Zoroastrian", emoji: "🔥" },
  { value: "agnostic", label: "Agnostic", emoji: "🤔" },
  { value: "atheist", label: "Atheist", emoji: "⚛️" },
  { value: "spiritual", label: "Spiritual", emoji: "🌿" },
  { value: "other", label: "Other", emoji: "🌍" },
  { value: "prefer_not_to_say", label: "Prefer not to say", emoji: "🤐" },
];

export const KURDISH_REGIONS: ProfileOption[] = [
  { value: "erbil", label: "Erbil (Hewlêr)", emoji: "🟡" },
  { value: "sulaymaniyah", label: "Sulaymaniyah (Silêmanî)", emoji: "🟡" },
  { value: "duhok", label: "Duhok (Dihok)", emoji: "🟡" },
  { value: "halabja", label: "Halabja", emoji: "🟡" },
  { value: "kirkuk", label: "Kirkuk (Kerkûk)", emoji: "🟡" },
  { value: "mosul", label: "Mosul region", emoji: "🟡" },
  { value: "bakur", label: "Bakur (Turkey)", emoji: "🔴" },
  { value: "rojava", label: "Rojava (Syria)", emoji: "🟡" },
  { value: "rojhilat", label: "Rojhilat (Iran)", emoji: "🟢" },
  { value: "diaspora_europe", label: "Diaspora – Europe", emoji: "🇪🇺" },
  { value: "diaspora_north_america", label: "Diaspora – North America", emoji: "🌎" },
  { value: "diaspora_australia", label: "Diaspora – Australia", emoji: "🌏" },
  { value: "diaspora_other", label: "Diaspora – Other", emoji: "🌍" },
];

export const DIALECTS: ProfileOption[] = [
  { value: "kurmanji", label: "Kurmanji", emoji: "🗣️" },
  { value: "sorani", label: "Sorani", emoji: "🗣️" },
  { value: "zazaki", label: "Zazaki", emoji: "🗣️" },
  { value: "gorani", label: "Gorani / Hawrami", emoji: "🗣️" },
  { value: "southern", label: "Southern Kurdish", emoji: "🗣️" },
  { value: "learning", label: "Still learning", emoji: "📖" },
  { value: "none", label: "None / Don't speak Kurdish", emoji: "❌" },
];

export const LANGUAGES: ProfileOption[] = [
  { value: "kurdish", label: "Kurdish", emoji: "🇮🇶" },
  { value: "arabic", label: "Arabic", emoji: "🌙" },
  { value: "turkish", label: "Turkish", emoji: "🇹🇷" },
  { value: "farsi", label: "Farsi / Persian", emoji: "🇮🇷" },
  { value: "english", label: "English", emoji: "🇬🇧" },
  { value: "norwegian", label: "Norwegian", emoji: "🇳🇴" },
  { value: "swedish", label: "Swedish", emoji: "🇸🇪" },
  { value: "danish", label: "Danish", emoji: "🇩🇰" },
  { value: "german", label: "German", emoji: "🇩🇪" },
  { value: "french", label: "French", emoji: "🇫🇷" },
  { value: "dutch", label: "Dutch", emoji: "🇳🇱" },
  { value: "finnish", label: "Finnish", emoji: "🇫🇮" },
  { value: "russian", label: "Russian", emoji: "🇷🇺" },
  { value: "spanish", label: "Spanish", emoji: "🇪🇸" },
  { value: "italian", label: "Italian", emoji: "🇮🇹" },
  { value: "greek", label: "Greek", emoji: "🇬🇷" },
];

export const LOVE_LANGUAGES: ProfileOption[] = [
  { value: "words_of_affirmation", label: "Words of Affirmation", emoji: "💬" },
  { value: "acts_of_service", label: "Acts of Service", emoji: "🤲" },
  { value: "receiving_gifts", label: "Receiving Gifts", emoji: "🎁" },
  { value: "quality_time", label: "Quality Time", emoji: "⏰" },
  { value: "physical_touch", label: "Physical Touch", emoji: "🤗" },
];

export const HEIGHT_OPTIONS: ProfileOption[] = Array.from({ length: 61 }, (_, i) => {
  const cm = 140 + i;
  const totalInches = Math.round(cm / 2.54);
  const ft = Math.floor(totalInches / 12);
  const inches = totalInches % 12;
  return { value: `${cm}`, label: `${cm} cm  (${ft}'${inches}")` };
});

export const BODY_TYPES: ProfileOption[] = [
  { value: "slim", label: "Slim", emoji: "🧘" },
  { value: "athletic", label: "Athletic", emoji: "💪" },
  { value: "average", label: "Average", emoji: "🙂" },
  { value: "curvy", label: "Curvy", emoji: "✨" },
  { value: "stocky", label: "Stocky", emoji: "🏋️" },
  { value: "prefer_not_to_say", label: "Prefer not to say", emoji: "🤐" },
];

export const GENDERS: ProfileOption[] = [
  { value: "male", label: "Man", emoji: "👨" },
  { value: "female", label: "Woman", emoji: "👩" },
  { value: "non-binary", label: "Non-binary", emoji: "🧑" },
];

export const LOOKING_FOR: ProfileOption[] = [
  { value: "serious", label: "Serious relationship", emoji: "💍" },
  { value: "marriage", label: "Marriage", emoji: "💒" },
  { value: "friendship", label: "Friendship", emoji: "🤝" },
  { value: "casual", label: "Casual dating", emoji: "☕" },
  { value: "open", label: "Open to anything", emoji: "🌟" },
];

export const RELATIONSHIP_STATUSES: ProfileOption[] = [
  { value: "single", label: "Single", emoji: "💔" },
  { value: "divorced", label: "Divorced", emoji: "📝" },
  { value: "widowed", label: "Widowed", emoji: "🕊️" },
];

export const SMOKING_OPTIONS: ProfileOption[] = [
  { value: "never", label: "Never", emoji: "🚭" },
  { value: "occasionally", label: "Occasionally", emoji: "🌬️" },
  { value: "regularly", label: "Regularly", emoji: "🚬" },
];

export const DRINKING_OPTIONS: ProfileOption[] = [
  { value: "never", label: "Never", emoji: "🚫" },
  { value: "socially", label: "Socially", emoji: "🥂" },
  { value: "regularly", label: "Regularly", emoji: "🍷" },
];

export const CHILDREN_OPTIONS: ProfileOption[] = [
  { value: "yes", label: "Want children", emoji: "👶" },
  { value: "no", label: "Don't want children", emoji: "🚫" },
  { value: "maybe", label: "Maybe someday", emoji: "🤷" },
  { value: "have_and_want_more", label: "Have kids, want more", emoji: "👨‍👩‍👧" },
  { value: "have_and_done", label: "Have kids, done", emoji: "✅" },
];

export const RELIGIOUS_LEVELS: ProfileOption[] = [
  { value: "very_religious", label: "Very religious", emoji: "🕌" },
  { value: "moderate", label: "Moderate", emoji: "🕊️" },
  { value: "cultural", label: "Cultural only", emoji: "🌙" },
  { value: "secular", label: "Secular", emoji: "🌍" },
];

export const MOTHER_TONGUE_LEVELS: ProfileOption[] = [
  { value: "native", label: "Native speaker", emoji: "⭐" },
  { value: "fluent", label: "Fluent", emoji: "✅" },
  { value: "conversational", label: "Conversational", emoji: "💬" },
  { value: "basic", label: "Basic", emoji: "📖" },
  { value: "learning", label: "Still learning", emoji: "🌱" },
];

export const DIASPORA_GENERATIONS: ProfileOption[] = [
  { value: "homeland", label: "From Kurdistan", emoji: "🏔️" },
  { value: "1st", label: "1st generation diaspora", emoji: "✈️" },
  { value: "2nd", label: "2nd generation diaspora", emoji: "🌍" },
  { value: "3rd", label: "3rd generation diaspora", emoji: "🌎" },
];

export const TRADITIONAL_DANCES: ProfileOption[] = [
  { value: "govend", label: "Govend", emoji: "💃" },
  { value: "choopi", label: "Choopi", emoji: "🕺" },
  { value: "lez", label: "Lez", emoji: "💃" },
  { value: "heyrani", label: "Heyrani", emoji: "🕺" },
  { value: "sema", label: "Sema", emoji: "🌀" },
  { value: "none", label: "None", emoji: "❌" },
];

export const KURDISH_VALUES: ProfileOption[] = [
  { value: "family", label: "Family", emoji: "👨‍👩‍👧‍👦" },
  { value: "hospitality", label: "Hospitality", emoji: "🫂" },
  { value: "honor", label: "Honor", emoji: "🛡️" },
  { value: "community", label: "Community", emoji: "🤝" },
  { value: "freedom", label: "Freedom", emoji: "🕊️" },
  { value: "loyalty", label: "Loyalty", emoji: "💛" },
  { value: "education", label: "Education", emoji: "📚" },
  { value: "culture", label: "Cultural pride", emoji: "🏔️" },
  { value: "resistance", label: "Resistance", emoji: "✊" },
];

export const ALL_INTERESTS: ProfileOption[] = [
  { value: "poetry", label: "Poetry", emoji: "📜" },
  { value: "hiking", label: "Hiking", emoji: "🥾" },
  { value: "photography", label: "Photography", emoji: "📸" },
  { value: "cooking", label: "Cooking", emoji: "🍳" },
  { value: "music", label: "Music", emoji: "🎵" },
  { value: "travel", label: "Travel", emoji: "✈️" },
  { value: "art", label: "Art", emoji: "🎨" },
  { value: "film", label: "Film", emoji: "🎬" },
  { value: "dance", label: "Dance", emoji: "💃" },
  { value: "fitness", label: "Fitness", emoji: "💪" },
  { value: "reading", label: "Reading", emoji: "📚" },
  { value: "gaming", label: "Gaming", emoji: "🎮" },
  { value: "yoga", label: "Yoga", emoji: "🧘" },
  { value: "fashion", label: "Fashion", emoji: "👗" },
  { value: "history", label: "History", emoji: "🏛️" },
  { value: "science", label: "Science", emoji: "🔬" },
  { value: "language", label: "Languages", emoji: "🌐" },
  { value: "culture", label: "Culture", emoji: "🏔️" },
  { value: "sports", label: "Sports", emoji: "⚽" },
  { value: "technology", label: "Technology", emoji: "💻" },
  { value: "cooking_kurdish", label: "Kurdish Cuisine", emoji: "🫕" },
  { value: "politics", label: "Politics", emoji: "🗳️" },
  { value: "nature", label: "Nature", emoji: "🌿" },
  { value: "animals", label: "Animals", emoji: "🐾" },
];

export const ALL_OPTION_CATEGORIES: OptionCategory[] = [
  { id: "occupations", name: "Occupations", description: "Job roles users can select", multiSelect: false, options: OCCUPATIONS },
  { id: "education_levels", name: "Education Levels", description: "Academic backgrounds", multiSelect: false, options: EDUCATION_LEVELS },
  { id: "religions", name: "Religions", description: "Religious affiliations", multiSelect: false, options: RELIGIONS },
  { id: "kurdish_regions", name: "Kurdish Regions", description: "Regions users identify with", multiSelect: false, options: KURDISH_REGIONS },
  { id: "dialects", name: "Kurdish Dialects", description: "Kurdish dialects spoken", multiSelect: false, options: DIALECTS },
  { id: "languages", name: "Languages", description: "Additional languages spoken", multiSelect: true, options: LANGUAGES },
  { id: "love_languages", name: "Love Languages", description: "Primary love language", multiSelect: false, options: LOVE_LANGUAGES },
  { id: "body_types", name: "Body Types", description: "Physical build descriptions", multiSelect: false, options: BODY_TYPES },
  { id: "looking_for", name: "Relationship Goals", description: "What users are looking for", multiSelect: false, options: LOOKING_FOR },
  { id: "interests", name: "Interests", description: "Hobbies and interests", multiSelect: true, options: ALL_INTERESTS },
  { id: "kurdish_values", name: "Kurdish Values", description: "Core cultural values", multiSelect: true, options: KURDISH_VALUES },
  { id: "traditional_dances", name: "Traditional Dances", description: "Kurdish dances known", multiSelect: true, options: TRADITIONAL_DANCES },
];

export function getZodiacSign(birthday: string): string {
  const date = new Date(birthday);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) return "Aries ♈";
  if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) return "Taurus ♉";
  if ((month === 5 && day >= 21) || (month === 6 && day <= 20)) return "Gemini ♊";
  if ((month === 6 && day >= 21) || (month === 7 && day <= 22)) return "Cancer ♋";
  if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) return "Leo ♌";
  if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) return "Virgo ♍";
  if ((month === 9 && day >= 23) || (month === 10 && day <= 22)) return "Libra ♎";
  if ((month === 10 && day >= 23) || (month === 11 && day <= 21)) return "Scorpio ♏";
  if ((month === 11 && day >= 22) || (month === 12 && day <= 21)) return "Sagittarius ♐";
  if ((month === 12 && day >= 22) || (month === 1 && day <= 19)) return "Capricorn ♑";
  if ((month === 1 && day >= 20) || (month === 2 && day <= 18)) return "Aquarius ♒";
  return "Pisces ♓";
}

export function calculateAge(birthday: string): number {
  const today = new Date();
  const birth = new Date(birthday);
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age;
}

export type ListingType = "product" | "service";
export type ListingCategory =
  | "klær"
  | "smykker"
  | "hjemmeartikler"
  | "mat_drikke"
  | "bøker_musikk"
  | "teknologi"
  | "håndlaget"
  | "frisør"
  | "fotograf"
  | "oversetter"
  | "musikk_dj"
  | "event"
  | "transport"
  | "reparasjon"
  | "annet";

export type ListingCondition = "ny" | "som_ny" | "god" | "brukt";

export interface MarketplaceListing {
  id: string;
  type: ListingType;
  category: ListingCategory;
  title: string;
  titleKu?: string;
  description: string;
  price: string;
  priceNote?: string;
  images: string[];
  city: string;
  country: string;
  delivery: boolean;
  pickup: boolean;
  condition?: ListingCondition;
  sellerId: string;
  sellerName: string;
  sellerAvatar: string;
  sellerVerified: boolean;
  sellerRating: number;
  sellerReviews: number;
  postedAt: string;
  tags: string[];
  isFeatured?: boolean;
  views: number;
  savedCount: number;
}

export const CATEGORIES: { key: ListingCategory; label: string; emoji: string }[] = [
  { key: "klær", label: "Clothing", emoji: "👗" },
  { key: "smykker", label: "Jewelry", emoji: "💍" },
  { key: "hjemmeartikler", label: "Home", emoji: "🏠" },
  { key: "mat_drikke", label: "Food", emoji: "🍽️" },
  { key: "bøker_musikk", label: "Music", emoji: "🎶" },
  { key: "håndlaget", label: "Handmade", emoji: "🪡" },
  { key: "frisør", label: "Hairdresser", emoji: "✂️" },
  { key: "fotograf", label: "Photography", emoji: "📸" },
  { key: "oversetter", label: "Translator", emoji: "🌐" },
  { key: "musikk_dj", label: "DJ / Music", emoji: "🎧" },
  { key: "event", label: "Event", emoji: "🎉" },
  { key: "transport", label: "Transport", emoji: "🚗" },
];

export const mockListings: MarketplaceListing[] = [
  {
    id: "l1",
    type: "product",
    category: "håndlaget",
    title: "Håndvevd kurdisk teppe",
    titleKu: "Gilim destçêkirî",
    description:
      "Autentisk håndvevd kurdisk teppe fra Hewlêr-regionen. Laget av ren ull med tradisjonelle geometriske mønstre i dyp rød, gull og marine. 140x90 cm. Perfekt til stue eller soverom.",
    price: "1 200 kr",
    images: [
      "https://images.unsplash.com/photo-1541123356219-284ebe98ae3b?w=800&h=600&fit=crop",
      "https://images.unsplash.com/photo-1506439773649-6e0eb8cfb237?w=800&h=600&fit=crop",
    ],
    city: "Oslo",
    country: "Norge",
    delivery: true,
    pickup: true,
    condition: "ny",
    sellerId: "2",
    sellerName: "Lana Barwari",
    sellerAvatar: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face",
    sellerVerified: true,
    sellerRating: 4.9,
    sellerReviews: 34,
    postedAt: "2d",
    tags: ["teppe", "kurdisk", "håndlaget", "tradisjonell"],
    isFeatured: true,
    views: 312,
    savedCount: 28,
  },
  {
    id: "l2",
    type: "product",
    category: "mat_drikke",
    title: "Hjemmelaget kubba og dolma",
    titleKu: "Kubba û dolme malê",
    description:
      "Ferske hjemmelagede kurdiske retter. Kubba (bulgur fylt med kjøtt og krydder) og dolma (fylte vinblader og grønnsaker). Bestilles 2 dager i forveien. Leveres i Oslo og omegn.",
    price: "Fra 150 kr",
    priceNote: "per porsjon",
    images: [
      "https://images.unsplash.com/photo-1547592166-23ac45744acd?w=800&h=600&fit=crop",
      "https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=800&h=600&fit=crop",
    ],
    city: "Oslo",
    country: "Norge",
    delivery: true,
    pickup: true,
    sellerId: "4",
    sellerName: "Karwan Soran",
    sellerAvatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face",
    sellerVerified: true,
    sellerRating: 5.0,
    sellerReviews: 67,
    postedAt: "5t",
    tags: ["mat", "kurdisk", "kubba", "dolma", "hjemmelaget"],
    isFeatured: true,
    views: 540,
    savedCount: 61,
  },
  {
    id: "l3",
    type: "service",
    category: "fotograf",
    title: "Portrett- og bryllupsfotograf",
    titleKu: "Wênekêş bo dawet û portre",
    description:
      "Profesjonell fotograf med 8 års erfaring. Spesialist på kurdiske brylluper, Newroz-feiring og familiepottretter. Redigerer i en varm, filmisk stil. Pakker fra 3 timer. Snakker kurdisk, norsk og arabisk.",
    price: "Fra 3 500 kr",
    priceNote: "per dag",
    images: [
      "https://images.unsplash.com/photo-1606216794074-735e91aa2c92?w=800&h=600&fit=crop",
      "https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=800&h=600&fit=crop",
      "https://images.unsplash.com/photo-1532712938310-34cb3982ef74?w=800&h=600&fit=crop",
    ],
    city: "Stockholm",
    country: "Sverige",
    delivery: false,
    pickup: false,
    sellerId: "3",
    sellerName: "Rezan Khalid",
    sellerAvatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face",
    sellerVerified: false,
    sellerRating: 4.8,
    sellerReviews: 22,
    postedAt: "1d",
    tags: ["fotograf", "bryllup", "Newroz", "portrett"],
    isFeatured: false,
    views: 198,
    savedCount: 17,
  },
  {
    id: "l4",
    type: "product",
    category: "smykker",
    title: "Kurdisk sølvhalsband – tradisjonelt mønster",
    titleKu: "Gerdanê zîv – şêweya kevneşopî",
    description:
      "Håndlaget sølvhalsband inspirert av kurdisk gullsmedtradisjon fra Duhok. Sterling sølv 925, justerbar lengde 45–55 cm. Leveres i dekorativ eske, passer som gave.",
    price: "650 kr",
    images: [
      "https://images.unsplash.com/photo-1515562141207-7a88fb7ce338?w=800&h=600&fit=crop",
      "https://images.unsplash.com/photo-1573408301185-9519f94b1bdf?w=800&h=600&fit=crop",
    ],
    city: "Berlin",
    country: "Tyskland",
    delivery: true,
    pickup: false,
    condition: "ny",
    sellerId: "5",
    sellerName: "Naz Barzani",
    sellerAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face",
    sellerVerified: true,
    sellerRating: 4.7,
    sellerReviews: 14,
    postedAt: "3d",
    tags: ["smykker", "sølv", "tradisjonell", "gave"],
    isFeatured: false,
    views: 89,
    savedCount: 12,
  },
  {
    id: "l5",
    type: "service",
    category: "oversetter",
    title: "Kurdisk–norsk oversetter og tolk",
    titleKu: "Wergêr û şiroveger kurmanc–norwêcî",
    description:
      "Sertifisert oversetter med 10+ år erfaring. Spesialisert på juridiske, medisinske og offentlige dokumenter. Tilbyr tolketjenester (telefon, video, oppmøte). Dialekter: Kurmanji og Sorani. Konfidensialitet garantert.",
    price: "Fra 600 kr",
    priceNote: "per time",
    images: [
      "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=800&h=600&fit=crop",
    ],
    city: "Oslo",
    country: "Norge",
    delivery: false,
    pickup: false,
    sellerId: "1",
    sellerName: "Dara Hawrami",
    sellerAvatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop&crop=face",
    sellerVerified: true,
    sellerRating: 5.0,
    sellerReviews: 91,
    postedAt: "6t",
    tags: ["oversetter", "tolk", "juridisk", "kurdisk"],
    isFeatured: true,
    views: 720,
    savedCount: 55,
  },
  {
    id: "l6",
    type: "service",
    category: "musikk_dj",
    title: "Kurdisk DJ til fest og bryllup",
    titleKu: "DJ kurd bo şahî û dawetan",
    description:
      "Profesjonell DJ med stor samling av kurdisk musikk — Dilan, Govend, moderne pop og diaspora-hits. Tilbyr lydanlegg og lys. Erfaring fra 200+ arrangementer. Spiller alle dialekter og regioner.",
    price: "Fra 5 000 kr",
    priceNote: "per kveld",
    images: [
      "https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?w=800&h=600&fit=crop",
      "https://images.unsplash.com/photo-1571266028243-e4733b0f0bb0?w=800&h=600&fit=crop",
    ],
    city: "Göteborg",
    country: "Sverige",
    delivery: false,
    pickup: false,
    sellerId: "2",
    sellerName: "Lana Barwari",
    sellerAvatar: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=200&h=200&fit=crop&crop=face",
    sellerVerified: true,
    sellerRating: 4.9,
    sellerReviews: 48,
    postedAt: "1u",
    tags: ["DJ", "bryllup", "govend", "musikk"],
    isFeatured: false,
    views: 430,
    savedCount: 39,
  },
  {
    id: "l7",
    type: "product",
    category: "klær",
    title: "Kurdisk festdrakt – dame (Sorani stil)",
    titleKu: "Kincê şahî yê jinê – şêweya soranî",
    description:
      "Tradisjonell kurdisk festdrakt i soran-stil. Laget av silkeaktig chiffon i dyp grønn med gullbroderier. Inkluderer kjole, bukse og sjal. Str. S–XL tilgjengelig. Sydd av erfaren skredder.",
    price: "2 800 kr",
    images: [
      "https://images.unsplash.com/photo-1594938298603-c8148c4dae35?w=800&h=600&fit=crop",
      "https://images.unsplash.com/photo-1585386959984-a4155224a1ad?w=800&h=600&fit=crop",
    ],
    city: "Köln",
    country: "Tyskland",
    delivery: true,
    pickup: false,
    condition: "ny",
    sellerId: "5",
    sellerName: "Naz Barzani",
    sellerAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=200&fit=crop&crop=face",
    sellerVerified: true,
    sellerRating: 4.7,
    sellerReviews: 14,
    postedAt: "4d",
    tags: ["klær", "festdrakt", "sorani", "tradisjonell"],
    isFeatured: false,
    views: 167,
    savedCount: 21,
  },
  {
    id: "l8",
    type: "service",
    category: "event",
    title: "Newroz & kurdiske arrangementer – planlegging",
    titleKu: "Rêxistina Newroz û çalakiyên kurd",
    description:
      "Full event-planlegging for Newroz-feiring, bryllupskaféer, kulturkvelder og familiemøter. Inkluderer venue-valg, dekor, catering-koordinering, underholdning og kulturelle elementer. Betjener hele Skandinavia.",
    price: "Fra 8 000 kr",
    priceNote: "per arrangement",
    images: [
      "https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?w=800&h=600&fit=crop",
      "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=800&h=600&fit=crop",
    ],
    city: "Oslo",
    country: "Norge",
    delivery: false,
    pickup: false,
    sellerId: "4",
    sellerName: "Karwan Soran",
    sellerAvatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face",
    sellerVerified: true,
    sellerRating: 5.0,
    sellerReviews: 67,
    postedAt: "2d",
    tags: ["event", "Newroz", "bryllup", "planlegging"],
    isFeatured: true,
    views: 891,
    savedCount: 74,
  },
];

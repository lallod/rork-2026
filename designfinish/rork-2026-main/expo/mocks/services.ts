import { LucideIcon, BadgeCheck, Brush, Camera, CalendarHeart, Headphones, HeartHandshake, Scissors, Sparkles, Dumbbell, Home, Footprints, Smile, WandSparkles, HandHeart } from "lucide-react-native";

export type ServiceCategoryId =
  | "all"
  | "date_ideas"
  | "beauty_selfcare"
  | "photographers"
  | "wedding"
  | "events"
  | "online"
  | "coaching"
  | "hair"
  | "brows"
  | "lashes"
  | "nails"
  | "barber"
  | "feet"
  | "face"
  | "wellness"
  | "makeup"
  | "hair_removal"
  | "massage"
  | "aesthetic";

export type ProviderAudience = "all" | "men" | "women";

export interface ServiceCategory {
  id: ServiceCategoryId;
  label: string;
  icon: LucideIcon;
  subcategories: string[];
  audience: ProviderAudience;
}

export interface ServiceProvider {
  id: string;
  ownerId?: string;
  businessName: string;
  category: ServiceCategoryId;
  subcategories: string[];
  location: string;
  bio: string;
  profileImage: string;
  coverImage: string;
  gallery: string[];
  servicesOffered: { name: string; price: string; duration?: string }[];
  reviewHighlights?: { id: string; author: string; rating: number; body: string; date: string }[];
  priceIndication: string;
  listingPeriod?: "day" | "week" | "month" | "year";
  listingStatus?: "active_preview" | "pending_payment";
  rating: number;
  reviews: number;
  verified: boolean;
  featured?: boolean;
  trending?: boolean;
  adminReviewed?: boolean;
  tags: string[];
  audience: ProviderAudience;
}

export const serviceCategories: ServiceCategory[] = [
  { id: "all", label: "All", icon: Sparkles, audience: "all", subcategories: [] },
  { id: "date_ideas", label: "Date Places", icon: HeartHandshake, audience: "men", subcategories: ["Romantic cafes", "Dinner spots", "Activity dates", "Weekend ideas"] },
  { id: "beauty_selfcare", label: "Beauty / Self-care", icon: Brush, audience: "women", subcategories: ["Hair", "Brows", "Lashes", "Nails", "Feet", "Face", "Wellness", "Makeup", "Hair Removal", "Massage", "Aesthetic Beauty"] },
  { id: "photographers", label: "Photographers", icon: Camera, audience: "all", subcategories: ["Portraits", "Couples", "Engagement", "Events"] },
  { id: "wedding", label: "Wedding Services", icon: CalendarHeart, audience: "all", subcategories: ["Hair", "Makeup", "Photography", "Decoration"] },
  { id: "events", label: "Event Services", icon: BadgeCheck, audience: "all", subcategories: ["Decor", "DJ", "Catering", "Planning"] },
  { id: "online", label: "Online Services", icon: Headphones, audience: "all", subcategories: ["Coaching", "Design", "Consulting", "Lessons"] },
  { id: "hair", label: "Hair", icon: Scissors, audience: "women", subcategories: ["Haircut", "Coloring", "Styling", "Extensions", "Keratin"] },
  { id: "brows", label: "Brows", icon: Smile, audience: "women", subcategories: ["Brow lift", "Microblading", "Henna brows", "Threading"] },
  { id: "lashes", label: "Lashes", icon: WandSparkles, audience: "women", subcategories: ["Lash extensions", "Lash refill", "Lash lift"] },
  { id: "nails", label: "Nails", icon: Sparkles, audience: "women", subcategories: ["Gel nails", "Acrylic nails", "Manicure", "Pedicure"] },
  { id: "barber", label: "Barber", icon: Scissors, audience: "men", subcategories: ["Haircut", "Beard trim", "Fade", "Grooming"] },
  { id: "feet", label: "Feet", icon: Footprints, audience: "women", subcategories: ["Pedicure", "Foot care", "Spa treatment"] },
  { id: "face", label: "Face", icon: Smile, audience: "women", subcategories: ["Facial", "Skin care", "Cleanse", "Glow treatment"] },
  { id: "wellness", label: "Wellness", icon: HandHeart, audience: "all", subcategories: ["Facial cleanse", "Self-care", "Relaxation", "Skin care"] },
  { id: "makeup", label: "Makeup", icon: Brush, audience: "women", subcategories: ["Daily glam", "Wedding makeup", "Event makeup"] },
  { id: "hair_removal", label: "Hair Removal", icon: Sparkles, audience: "women", subcategories: ["Waxing", "Threading", "Laser"] },
  { id: "massage", label: "Massage", icon: HandHeart, audience: "all", subcategories: ["Sports massage", "Deep tissue", "Hot stone", "Couples massage"] },
  { id: "aesthetic", label: "Aesthetic Beauty", icon: WandSparkles, audience: "women", subcategories: ["Fillers", "Botox", "Teeth whitening", "Permanent makeup"] },
  { id: "coaching", label: "Coaching", icon: Dumbbell, audience: "men", subcategories: ["Dating coaching", "Fitness coaching", "Confidence"] },
];

export const serviceProviders: ServiceProvider[] = [
  {
    id: "p1",
    ownerId: "3",
    businessName: "Narin Glow Studio",
    category: "wellness",
    subcategories: ["Facial cleanse", "Skin glow", "Self-care", "Self-care packages", "Relaxation", "Skin care"],
    location: "Oslo",
    bio: "Soft luxury facial treatments, deep cleanse and calm self-care rituals for people who want to feel fresh before dates, events or everyday life.",
    profileImage: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Deep facial cleanse", price: "From 650 NOK", duration: "60 min" },
      { name: "Glow care package", price: "From 950 NOK", duration: "90 min" },
      { name: "Relaxation skin care", price: "From 850 NOK", duration: "75 min" },
      { name: "Date night skin prep", price: "From 1200 NOK", duration: "105 min" },
    ],
    reviewHighlights: [
      { id: "r-p1-1", author: "Lana", rating: 5, body: "Very calm studio and the cleanse made my skin feel fresh for days.", date: "2 weeks ago" },
      { id: "r-p1-2", author: "Sara", rating: 5, body: "Professional, soft and easy to message before visiting.", date: "1 month ago" },
    ],
    priceIndication: "650 - 1200 NOK",
    listingPeriod: "month",
    rating: 4.9,
    reviews: 86,
    verified: true,
    featured: true,
    trending: true,
    tags: ["#facial", "#cleanse", "#wellness", "#oslo"],
    audience: "women",
  },
  {
    id: "p2",
    businessName: "Azad Barber Lounge",
    category: "barber",
    subcategories: ["Haircut", "Beard trim", "Fade", "Grooming"],
    location: "Oslo",
    bio: "Premium barbering for clean fades, beard work and date-ready grooming.",
    profileImage: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1621605815971-fbc98d665033?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1599351431202-1e0f0137899a?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Haircut and fade", price: "From 450 NOK", duration: "45 min" },
      { name: "Haircut and beard", price: "From 650 NOK", duration: "60 min" },
      { name: "Grooming package", price: "From 800 NOK", duration: "75 min" },
    ],
    reviewHighlights: [
      { id: "r-p2-1", author: "Dara", rating: 5, body: "Clean fade, on time, and easy to book through chat.", date: "1 week ago" },
      { id: "r-p2-2", author: "Hemin", rating: 4, body: "Good beard work and nice Kurdish atmosphere.", date: "3 weeks ago" },
    ],
    priceIndication: "450 - 800 NOK",
    listingPeriod: "week",
    rating: 4.8,
    reviews: 64,
    verified: true,
    featured: true,
    tags: ["#barber", "#fade", "#grooming"],
    audience: "men",
  },
  {
    id: "p3",
    businessName: "Lana Hair & Lashes",
    category: "hair",
    subcategories: ["Haircut", "Coloring", "Styling", "Extensions", "Keratin", "Lash extensions", "Lash refill"],
    location: "Berlin",
    bio: "Hair styling, lashes and soft glam for weddings, dinners and special nights.",
    profileImage: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Women's haircut", price: "From 700 NOK", duration: "60 min" },
      { name: "Color refresh", price: "From 1200 NOK", duration: "120 min" },
      { name: "Event hair styling", price: "From 900 NOK", duration: "75 min" },
      { name: "Keratin smoothing", price: "From 1600 NOK", duration: "150 min" },
      { name: "Lash extensions", price: "From 1100 NOK", duration: "120 min" },
      { name: "Hair and lashes package", price: "From 1800 NOK", duration: "150 min" },
    ],
    reviewHighlights: [
      { id: "r-p3-1", author: "Avin", rating: 5, body: "The styling lasted all evening and lashes looked natural.", date: "4 days ago" },
    ],
    priceIndication: "900 - 1800 NOK",
    listingPeriod: "month",
    rating: 4.8,
    reviews: 42,
    verified: true,
    trending: true,
    tags: ["#hair", "#lashes", "#beauty"],
    audience: "women",
  },
  {
    id: "p4",
    ownerId: "1",
    businessName: "Rezan Photo Stories",
    category: "photographers",
    subcategories: ["Portraits", "Couples", "Engagement", "Events"],
    location: "Stockholm",
    bio: "Portrait, couple and engagement photography with warm editorial feeling.",
    profileImage: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1519741497674-611481863552?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1519741497674-611481863552?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1529634806980-85c3dd6d34ac?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Couple shoot", price: "From 1800 NOK", duration: "90 min" },
      { name: "Engagement photos", price: "From 3500 NOK" },
    ],
    priceIndication: "1800 - 6000 NOK",
    listingPeriod: "year",
    rating: 4.9,
    reviews: 51,
    verified: true,
    featured: true,
    tags: ["#photographer", "#couples", "#wedding"],
    audience: "all",
  },
  {
    id: "p5",
    businessName: "Nordic Date Ideas",
    category: "date_ideas",
    subcategories: ["Romantic cafes", "Dinner spots", "Activity dates", "Weekend ideas"],
    location: "Oslo",
    bio: "Curated date ideas and local experiences to share with your match.",
    profileImage: "https://images.unsplash.com/photo-1520975954732-35dd22299614?w=240&h=240&fit=crop",
    coverImage: "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1528605248644-14dd04022da1?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1514933651103-005eec06c04b?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Custom date plan", price: "From 250 NOK" },
      { name: "Dinner spot shortlist", price: "From 300 NOK" },
      { name: "Weekend date guide", price: "From 450 NOK" },
    ],
    priceIndication: "250 - 600 NOK",
    listingPeriod: "day",
    rating: 4.7,
    reviews: 33,
    verified: false,
    tags: ["#dateideas", "#oslo", "#romantic"],
    audience: "men",
  },
  {
    id: "p6",
    businessName: "Zagros Coaching",
    category: "coaching",
    subcategories: ["Dating coaching", "Confidence", "Fitness coaching"],
    location: "Online",
    bio: "Online coaching for confidence, profile presentation and lifestyle habits.",
    profileImage: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1552664730-d307ca884978?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1552664730-d307ca884978?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1543269865-cbf427effbad?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Profile coaching", price: "From 500 NOK", duration: "45 min" },
      { name: "Confidence session", price: "From 800 NOK", duration: "60 min" },
    ],
    priceIndication: "500 - 1200 NOK",
    listingPeriod: "month",
    rating: 4.6,
    reviews: 27,
    verified: true,
    tags: ["#coaching", "#online", "#dating"],
    audience: "men",
  },
  {
    id: "p7",
    businessName: "Sora Nail Atelier",
    category: "nails",
    subcategories: ["Gel nails", "Acrylic nails", "Manicure", "Pedicure"],
    location: "Oslo",
    bio: "Clean gel sets, soft glam nails and detailed manicures for everyday style and date nights.",
    profileImage: "https://images.unsplash.com/photo-1491349174775-aaafddd81942?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1604654894610-df63bc536371?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1604654894610-df63bc536371?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1610992015732-2449b76344bc?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1607779097040-26e80aa78e66?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Gel nails", price: "From 700 NOK", duration: "75 min" },
      { name: "Classic manicure", price: "From 450 NOK", duration: "45 min" },
    ],
    priceIndication: "450 - 1100 NOK",
    listingPeriod: "week",
    rating: 4.8,
    reviews: 39,
    verified: true,
    trending: true,
    tags: ["#nails", "#gelnails", "#manicure"],
    audience: "women",
  },
  {
    id: "p8",
    ownerId: "3",
    businessName: "Roya Brow Bar",
    category: "brows",
    subcategories: ["Brow lift", "Microblading", "Henna brows", "Threading"],
    location: "Oslo",
    bio: "Brow shaping, threading and soft brow lift treatments with a natural finish.",
    profileImage: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Brow lift", price: "From 600 NOK", duration: "50 min" },
      { name: "Threading", price: "From 250 NOK", duration: "20 min" },
    ],
    priceIndication: "250 - 1200 NOK",
    listingPeriod: "month",
    rating: 4.7,
    reviews: 58,
    verified: true,
    tags: ["#brows", "#threading", "#browlift"],
    audience: "women",
  },
  {
    id: "p9",
    ownerId: "3",
    businessName: "Mira Lash Room",
    category: "lashes",
    subcategories: ["Lash extensions", "Lash refill", "Lash lift"],
    location: "Berlin",
    bio: "Soft lash extensions, refills and lash lifts for a fresh but natural look.",
    profileImage: "https://images.unsplash.com/photo-1548142813-c348350df52b?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Lash extensions", price: "From 1100 NOK", duration: "120 min" },
      { name: "Lash refill", price: "From 650 NOK", duration: "60 min" },
    ],
    priceIndication: "650 - 1500 NOK",
    listingPeriod: "week",
    rating: 4.9,
    reviews: 44,
    verified: true,
    trending: true,
    tags: ["#lashes", "#lashlift", "#beauty"],
    audience: "women",
  },
  {
    id: "p10",
    businessName: "Calm Hands Massage",
    category: "massage",
    subcategories: ["Sports massage", "Deep tissue", "Hot stone", "Couples massage"],
    location: "Oslo",
    bio: "Relaxing and therapeutic massage services for stress relief, recovery and couples.",
    profileImage: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1519823551278-64ac92734fb1?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1600334129128-685c5582fd35?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Deep tissue", price: "From 850 NOK", duration: "60 min" },
      { name: "Couples massage", price: "From 1700 NOK", duration: "75 min" },
    ],
    priceIndication: "850 - 1900 NOK",
    listingPeriod: "month",
    rating: 4.8,
    reviews: 71,
    verified: true,
    featured: true,
    tags: ["#massage", "#wellness", "#couples"],
    audience: "all",
  },
  {
    id: "p11",
    ownerId: "1",
    businessName: "Avin Wedding Studio",
    category: "wedding",
    subcategories: ["Hair", "Makeup", "Photography", "Decoration"],
    location: "Stockholm",
    bio: "Wedding styling, makeup, photography and decoration packages for intimate celebrations.",
    profileImage: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1519741497674-611481863552?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1520854221256-17451cc331bf?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Wedding makeup", price: "From 1800 NOK" },
      { name: "Photo and decoration package", price: "From 8500 NOK" },
    ],
    priceIndication: "1800 - 12000 NOK",
    listingPeriod: "year",
    rating: 4.9,
    reviews: 36,
    verified: true,
    featured: true,
    tags: ["#wedding", "#makeup", "#photography"],
    audience: "all",
  },
  {
    id: "p12",
    businessName: "Roj Event Collective",
    category: "events",
    subcategories: ["Decor", "DJ", "Catering", "Planning"],
    location: "Oslo",
    bio: "Decor, planning and music support for birthdays, engagement parties and cultural events.",
    profileImage: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1505236858219-8359eb29e329?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Event decor", price: "From 2500 NOK" },
      { name: "Planning support", price: "From 4000 NOK" },
    ],
    priceIndication: "2500 - 15000 NOK",
    listingPeriod: "month",
    rating: 4.6,
    reviews: 29,
    verified: false,
    tags: ["#events", "#decor", "#planning"],
    audience: "all",
  },
  {
    id: "p13",
    ownerId: "3",
    businessName: "Dilan Makeup House",
    category: "makeup",
    subcategories: ["Daily glam", "Wedding makeup", "Event makeup"],
    location: "Oslo",
    bio: "Soft glam, wedding makeup and event looks with warm skin-focused styling.",
    profileImage: "https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1487412947147-5cebf100ffc2?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1516975080664-ed2fc6a32937?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Daily glam", price: "From 750 NOK", duration: "60 min" },
      { name: "Event makeup", price: "From 1200 NOK", duration: "90 min" },
    ],
    priceIndication: "750 - 1800 NOK",
    listingPeriod: "week",
    rating: 4.8,
    reviews: 62,
    verified: true,
    tags: ["#makeup", "#glam", "#eventmakeup"],
    audience: "women",
  },
  {
    id: "p14",
    ownerId: "3",
    businessName: "Ava Aesthetic Clinic",
    category: "aesthetic",
    subcategories: ["Fillers", "Botox", "Teeth whitening", "Permanent makeup"],
    location: "Berlin",
    bio: "Aesthetic beauty treatments with clean consultation-first presentation and verified care.",
    profileImage: "https://images.unsplash.com/photo-1551836022-deb4988cc6c0?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1598300188904-6287d52746ad?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1598300188904-6287d52746ad?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Teeth whitening", price: "From 1400 NOK", duration: "60 min" },
      { name: "Consultation", price: "From 550 NOK", duration: "30 min" },
    ],
    priceIndication: "550 - 3200 NOK",
    listingPeriod: "month",
    rating: 4.7,
    reviews: 48,
    verified: true,
    tags: ["#aesthetic", "#beauty", "#clinic"],
    audience: "women",
  },
  {
    id: "p15",
    businessName: "Silk Hair Removal",
    category: "hair_removal",
    subcategories: ["Waxing", "Threading", "Laser"],
    location: "Oslo",
    bio: "Waxing, threading and laser consultations for smooth skin care routines.",
    profileImage: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1522337660859-02fbefca4702?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Waxing", price: "From 350 NOK", duration: "30 min" },
      { name: "Threading", price: "From 250 NOK", duration: "20 min" },
      { name: "Laser consultation", price: "From 650 NOK", duration: "30 min" },
    ],
    priceIndication: "250 - 1800 NOK",
    listingPeriod: "month",
    rating: 4.7,
    reviews: 34,
    verified: true,
    tags: ["#waxing", "#threading", "#hairremoval"],
    audience: "women",
  },
  {
    id: "p16",
    businessName: "Sipan Foot Care",
    category: "feet",
    subcategories: ["Pedicure", "Foot care", "Spa treatment"],
    location: "Oslo",
    bio: "Pedicure, foot care and spa treatments for simple everyday wellbeing.",
    profileImage: "https://images.unsplash.com/photo-1491349174775-aaafddd81942?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1519014816548-bf5fe059798b?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1519014816548-bf5fe059798b?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1604654894610-df63bc536371?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1610992015732-2449b76344bc?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Pedicure", price: "From 550 NOK", duration: "50 min" },
      { name: "Foot care", price: "From 450 NOK", duration: "40 min" },
      { name: "Spa treatment", price: "From 950 NOK", duration: "75 min" },
    ],
    priceIndication: "450 - 1200 NOK",
    listingPeriod: "week",
    rating: 4.6,
    reviews: 28,
    verified: false,
    tags: ["#feet", "#pedicure", "#footcare"],
    audience: "women",
  },
  {
    id: "p17",
    ownerId: "3",
    businessName: "Zerin Face Studio",
    category: "face",
    subcategories: ["Facial", "Skin care", "Cleanse", "Glow treatment"],
    location: "Oslo",
    bio: "Face-focused skin care, cleanse and glow treatments for everyday confidence.",
    profileImage: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1515377905703-c4788e51af15?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Face cleanse", price: "From 550 NOK", duration: "45 min" },
      { name: "Skin care consultation", price: "From 650 NOK", duration: "45 min" },
      { name: "Glow treatment", price: "From 950 NOK", duration: "75 min" },
    ],
    priceIndication: "550 - 1400 NOK",
    listingPeriod: "month",
    rating: 4.8,
    reviews: 31,
    verified: true,
    tags: ["#face", "#skincare", "#glow"],
    audience: "women",
  },
  {
    id: "p18",
    businessName: "Kurdish-Norwegian Translation",
    category: "online",
    subcategories: ["Design", "Consulting", "Lessons"],
    location: "Online",
    bio: "Certified translation, profile design review and remote consulting for documents, forms and service providers.",
    profileImage: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&h=240&fit=crop&crop=face",
    coverImage: "https://images.unsplash.com/photo-1552664730-d307ca884978?w=900&h=540&fit=crop",
    gallery: [
      "https://images.unsplash.com/photo-1552664730-d307ca884978?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=500&h=500&fit=crop",
      "https://images.unsplash.com/photo-1543269865-cbf427effbad?w=500&h=500&fit=crop",
    ],
    servicesOffered: [
      { name: "Document translation", price: "From 450 NOK", duration: "48h" },
      { name: "Profile design review", price: "From 500 NOK", duration: "45 min" },
      { name: "Certified form review", price: "From 800 NOK", duration: "24h" },
    ],
    priceIndication: "450 - 1200 NOK",
    listingPeriod: "month",
    rating: 4.7,
    reviews: 22,
    verified: true,
    tags: ["#design", "#consulting", "#online"],
    audience: "all",
  },
];

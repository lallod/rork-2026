import {
  BadgeCheck,
  Brush,
  Camera,
  CalendarHeart,
  Dumbbell,
  Footprints,
  HandHeart,
  Headphones,
  HeartHandshake,
  Scissors,
  Smile,
  Sparkles,
  WandSparkles,
  type LucideIcon,
} from "lucide-react-native";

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

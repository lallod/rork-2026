import { serviceCategories } from "@/constants/serviceCategories";

const labels = new Map<string, string>();
for (const category of serviceCategories) {
  for (const label of [category.label, ...category.subcategories]) {
    labels.set(`#${label.toLowerCase().replace(/[^a-z0-9]+/g, "")}`, label);
  }
}

/** Creation stores category hashtags as search keys. Only their known labels are localized. */
export function serviceTagLabel(tag: string, t: (text: string) => string): string {
  const label = labels.get(tag);
  return label ? `#${t(label)}` : tag;
}

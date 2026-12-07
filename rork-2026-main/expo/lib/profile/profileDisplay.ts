export const LOOKING_FOR_LABELS: Record<string, string> = {
  serious: 'Serious Relationship',
  casual: 'Something Casual',
  friendship: 'Friendship',
  marriage: 'Marriage',
  open: 'Open to Anything',
};

export const RELIGIOUS_LABELS: Record<string, string> = {
  very_religious: 'Very Religious',
  moderate: 'Moderately Religious',
  cultural: 'Culturally Religious',
  secular: 'Secular',
};

export const CHILDREN_LABELS: Record<string, string> = {
  yes: 'Want children',
  no: 'Don\'t want children',
  maybe: 'Open to children',
  have_and_want_more: 'Have kids, want more',
  have_and_done: 'Have kids, no more',
};

export const TONGUE_LABELS: Record<string, string> = {
  native: 'Native Speaker',
  fluent: 'Fluent',
  conversational: 'Conversational',
  basic: 'Basic',
  learning: 'Learning',
};

// Profile multi-selects are stored as source labels joined with commas.
// Translate the choices, never the persisted value or arbitrary profile prose.
export function formatProfileChoiceList(value: string, translate: (source: string) => string) {
  const choices = value.split(',').map((item) => item.trim()).filter(Boolean);
  const labels = choices.map((item) => translate(item));
  return labels.some((label, index) => label !== choices[index]) ? labels.join(', ') : value;
}

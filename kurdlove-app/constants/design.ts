/** Shared KurdLove design tokens. Colors live in constants/colors.ts. */
export const Type = {
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "500" },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: "500" },
  body: { fontSize: 16, lineHeight: 24, fontWeight: "400" },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: "700" },
  title: { fontSize: 22, lineHeight: 28, fontWeight: "700" },
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: "800" },
} as const;

export const Space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const Radius = { chip: 8, control: 12, field: 16, card: 20, sheet: 24, pill: 999 } as const;

export const MIN_TOUCH = 44;

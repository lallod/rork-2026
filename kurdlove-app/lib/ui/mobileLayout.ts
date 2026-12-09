export const BOTTOM_NAV_CONTENT_HEIGHT = 74;

export function bottomNavigationHeight(bottomInset: number, keyboardVisible = false, fontScale = 1) {
  const labelScale = Number.isFinite(fontScale) ? Math.min(2, Math.max(1, fontScale)) : 1;
  return keyboardVisible ? 0 : BOTTOM_NAV_CONTENT_HEIGHT + Math.ceil(32 * (labelScale - 1)) + Math.max(0, bottomInset);
}

export function swipeCardHeight(stageHeight: number, noticeHeight = 0) {
  return Math.max(0, Math.min(680, stageHeight - noticeHeight - 8));
}

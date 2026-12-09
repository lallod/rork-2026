import { Platform } from "react-native";

export const LONG_LIST_PERFORMANCE_PROPS = {
  initialNumToRender: 6,
  maxToRenderPerBatch: 8,
  updateCellsBatchingPeriod: 50,
  windowSize: 7,
  removeClippedSubviews: Platform.OS !== "web",
} as const;

export const COMPACT_LIST_PERFORMANCE_PROPS = {
  initialNumToRender: 8,
  maxToRenderPerBatch: 10,
  updateCellsBatchingPeriod: 40,
  windowSize: 5,
  removeClippedSubviews: Platform.OS !== "web",
} as const;

import React, { useEffect, useRef, useState } from "react";
import { Platform, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import PostImage from "@/components/PostImage";
import { ChevronLeft, ChevronRight, ImageIcon } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useReducedMotion } from "@/contexts/MotionPreferenceContext";

interface PostMediaGalleryProps {
  postId: string;
  mediaUrls: string[];
  accessibilityLabel: string;
  onOpen: () => void;
}

function GalleryPhoto({ uri }: { uri: string }) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);
  return failed ? (
    <View style={[styles.fallback, { backgroundColor: colors.secondary }]}>
      <ImageIcon size={22} color={colors.info} />
      <Text style={[styles.fallbackText, { color: colors.textSecondary }]}>Media preview unavailable</Text>
    </View>
  ) : <PostImage uri={uri} style={styles.image} contentFit="cover" onError={() => setFailed(true)} />;
}

export default function PostMediaGallery({ postId, mediaUrls, accessibilityLabel, onOpen }: PostMediaGalleryProps) {
  const { colors } = useTheme();
  const { t, isRTL } = useLanguage();
  const reducedMotion = useReducedMotion();
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const currentRef = useRef(0);
  const [current, setCurrent] = useState(0);
  const [width, setWidth] = useState(0);
  const count = mediaUrls.length;
  const pages = isRTL ? [...mediaUrls].reverse() : mediaUrls;
  const photoLabel = t("Photo {{current}} of {{total}}", { current: current + 1, total: count });

  // Keep logical photo order independent of the OS direction and viewport width.
  useEffect(() => {
    const page = isRTL ? count - 1 - currentRef.current : currentRef.current;
    scrollRef.current?.scrollTo({ x: page * width, animated: false });
  }, [width, isRTL, count]);

  function move(delta: number) {
    const next = Math.max(0, Math.min(count - 1, currentRef.current + delta));
    currentRef.current = next;
    setCurrent(next);
    scrollRef.current?.scrollTo({ x: (isRTL ? count - 1 - next : next) * width, animated: !reducedMotion });
  }
  const leftDelta = isRTL ? 1 : -1;
  const rightDelta = -leftDelta;
  const leftDisabled = current + leftDelta < 0 || current + leftDelta >= count;
  const rightDisabled = current + rightDelta < 0 || current + rightDelta >= count;

  return (
    <View style={[styles.frame, { backgroundColor: colors.secondary }]} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      {width > 0 && (
        <ScrollView ref={scrollRef} horizontal pagingEnabled bounces={false} directionalLockEnabled
          showsHorizontalScrollIndicator={false} scrollEnabled={count > 1} scrollEventThrottle={16}
          style={styles.scroll} contentContainerStyle={styles.pages}
          contentOffset={{ x: (isRTL ? count - 1 : 0) * width, y: 0 }}
          onScroll={event => {
            const page = Math.max(0, Math.min(count - 1, Math.round(event.nativeEvent.contentOffset.x / width)));
            const next = isRTL ? count - 1 - page : page;
            currentRef.current = next;
            setCurrent(next);
          }}>
          {pages.map((uri, page) => {
            const logicalIndex = isRTL ? count - 1 - page : page;
            const active = logicalIndex === current;
            return (
              <TouchableOpacity key={`${logicalIndex}:${uri}`} style={[styles.page, { width }]} activeOpacity={0.9}
                onPress={onOpen} accessibilityRole="button" accessible={active}
                accessibilityElementsHidden={!active} importantForAccessibility={active ? "auto" : "no-hide-descendants"}
                accessibilityLabel={count > 1 ? `${t(accessibilityLabel)}. ${t("Photo {{current}} of {{total}}", { current: logicalIndex + 1, total: count })}` : accessibilityLabel}
                testID={active ? `post-media-open-${postId}` : undefined}>
                <GalleryPhoto uri={uri} />
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
      {count > 1 && (
        <>
          <View style={[styles.counter, isRTL ? styles.counterLeft : styles.counterRight]} pointerEvents="none">
            <Text translate={false} style={styles.counterText} accessibilityLabel={photoLabel} testID={`post-media-count-${postId}`}>{current + 1} / {count}</Text>
          </View>
          <TouchableOpacity style={[styles.arrow, styles.left, leftDisabled && styles.disabled]} disabled={leftDisabled}
            onPress={() => move(leftDelta)} accessibilityRole="button" accessibilityState={{ disabled: leftDisabled }}
            accessibilityLabel={isRTL ? "Next post photo" : "Previous post photo"} testID={`post-media-${isRTL ? "next" : "previous"}-${postId}`}>
            <ChevronLeft size={20} color="#ffffff" />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.arrow, styles.right, rightDisabled && styles.disabled]} disabled={rightDisabled}
            onPress={() => move(rightDelta)} accessibilityRole="button" accessibilityState={{ disabled: rightDisabled }}
            accessibilityLabel={isRTL ? "Previous post photo" : "Next post photo"} testID={`post-media-${isRTL ? "previous" : "next"}-${postId}`}>
            <ChevronRight size={20} color="#ffffff" />
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: "100%", height: 210, overflow: "hidden" },
  scroll: { flex: 1, ...(Platform.OS === "web" ? { writingDirection: "ltr" as const } : { direction: "ltr" as const }) },
  pages: { flexDirection: "row", ...(Platform.OS === "web" ? { writingDirection: "ltr" as const } : { direction: "ltr" as const }) },
  page: { height: 210 },
  image: { width: "100%", height: "100%" },
  fallback: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 52 },
  fallbackText: { fontSize: 12, fontWeight: "600", textAlign: "center" },
  counter: { position: "absolute", top: 8, backgroundColor: "rgba(0,0,0,0.68)", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  counterLeft: { left: 8 },
  counterRight: { right: 8 },
  counterText: { color: "#ffffff", fontSize: 12, fontWeight: "600", writingDirection: "ltr" },
  arrow: { position: "absolute", top: 83, width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.58)", alignItems: "center", justifyContent: "center" },
  left: { left: 4 },
  right: { right: 4 },
  disabled: { opacity: 0.35 },
});

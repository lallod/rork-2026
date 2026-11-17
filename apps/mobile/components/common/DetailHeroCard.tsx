import type { ReactNode } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { radius } from "@/constants/theme";

type DetailHeroCardProps = {
  backgroundColor: string;
  borderColor: string;
  eyebrow?: string;
  eyebrowColor?: string;
  title: string;
  titleColor: string;
  body?: string;
  bodyColor?: string;
  meta?: string;
  metaColor?: string;
  footer?: string;
  footerColor?: string;
  imageUri?: string;
  imageHeight?: number;
  imageOverlay?: ReactNode;
  centered?: boolean;
  children?: ReactNode;
};

export function DetailHeroCard({
  backgroundColor,
  borderColor,
  eyebrow,
  eyebrowColor,
  title,
  titleColor,
  body,
  bodyColor,
  meta,
  metaColor,
  footer,
  footerColor,
  imageUri,
  imageHeight = 260,
  imageOverlay,
  centered = false,
  children
}: DetailHeroCardProps) {
  return (
    <View style={[styles.card, { backgroundColor, borderColor }]}>
      {imageUri ? (
        <View style={styles.imageWrap}>
          <Image source={{ uri: imageUri }} style={[styles.image, { height: imageHeight }]} />
          {imageOverlay}
        </View>
      ) : null}
      <View style={[styles.copy, centered ? styles.copyCentered : null]}>
        {eyebrow ? <Text style={[styles.eyebrow, { color: eyebrowColor ?? titleColor }]}>{eyebrow}</Text> : null}
        <Text style={[styles.title, { color: titleColor }, centered ? styles.textCentered : null]}>{title}</Text>
        {meta ? <Text style={[styles.meta, { color: metaColor ?? titleColor }, centered ? styles.textCentered : null]}>{meta}</Text> : null}
        {body ? <Text style={[styles.body, { color: bodyColor ?? metaColor ?? titleColor }, centered ? styles.textCentered : null]}>{body}</Text> : null}
        {footer ? <Text style={[styles.footer, { color: footerColor ?? eyebrowColor ?? titleColor }, centered ? styles.textCentered : null]}>{footer}</Text> : null}
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.xl,
    overflow: "hidden"
  },
  imageWrap: {
    position: "relative"
  },
  image: {
    width: "100%"
  },
  copy: {
    padding: 18,
    gap: 8
  },
  copyCentered: {
    alignItems: "center"
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 1
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: "700"
  },
  meta: {
    fontSize: 14,
    fontWeight: "700"
  },
  body: {
    fontSize: 15,
    lineHeight: 22
  },
  footer: {
    fontSize: 13,
    fontWeight: "800"
  },
  textCentered: {
    textAlign: "center"
  }
});

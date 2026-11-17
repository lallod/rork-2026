import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { radius } from "@/constants/theme";

type DetailSectionCardProps = {
  backgroundColor: string;
  borderColor: string;
  title?: string;
  titleColor?: string;
  description?: string;
  descriptionColor?: string;
  centered?: boolean;
  children?: ReactNode;
};

export function DetailSectionCard({
  backgroundColor,
  borderColor,
  title,
  titleColor,
  description,
  descriptionColor,
  centered = false,
  children
}: DetailSectionCardProps) {
  return (
    <View style={[styles.card, { backgroundColor, borderColor }, centered ? styles.centered : null]}>
      {title ? <Text style={[styles.title, { color: titleColor }, centered ? styles.textCentered : null]}>{title}</Text> : null}
      {description ? (
        <Text style={[styles.description, { color: descriptionColor ?? titleColor }, centered ? styles.textCentered : null]}>
          {description}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: 18,
    gap: 8
  },
  centered: {
    alignItems: "center"
  },
  title: {
    fontSize: 18,
    fontWeight: "700"
  },
  description: {
    fontSize: 15,
    lineHeight: 22
  },
  textCentered: {
    textAlign: "center"
  }
});

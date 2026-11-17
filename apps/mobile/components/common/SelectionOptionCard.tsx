import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { radius } from "@/constants/theme";

type SelectionOptionCardProps = {
  title: string;
  description?: string;
  selected?: boolean;
  onPress: () => void;
  backgroundColor?: string;
  borderColor?: string;
  selectedBackgroundColor: string;
  selectedBorderColor: string;
  textColor: string;
  selectedTextColor: string;
  descriptionColor?: string;
  selectedDescriptionColor?: string;
  children?: ReactNode;
};

export function SelectionOptionCard({
  title,
  description,
  selected = false,
  onPress,
  backgroundColor = "#FFFFFF",
  borderColor = "#ECE7E1",
  selectedBackgroundColor,
  selectedBorderColor,
  textColor,
  selectedTextColor,
  descriptionColor = "#6F6F73",
  selectedDescriptionColor = "#FFF4E8",
  children
}: SelectionOptionCardProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected }}
      style={[
        styles.card,
        {
          backgroundColor: selected ? selectedBackgroundColor : backgroundColor,
          borderColor: selected ? selectedBorderColor : borderColor
        }
      ]}
      onPress={onPress}
    >
      <Text style={[styles.title, { color: selected ? selectedTextColor : textColor }]}>{title}</Text>
      {description ? (
        <Text style={[styles.description, { color: selected ? selectedDescriptionColor : descriptionColor }]}>
          {description}
        </Text>
      ) : null}
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    padding: 18,
    gap: 6,
    borderWidth: 1
  },
  title: {
    fontSize: 18,
    fontWeight: "700"
  },
  description: {
    lineHeight: 20
  }
});

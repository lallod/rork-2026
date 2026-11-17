import { StyleSheet, Text } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";

type SuccessStateCardProps = {
  title: string;
  description: string;
  backgroundColor?: string;
  borderColor?: string;
  titleColor?: string;
  descriptionColor?: string;
};

export function SuccessStateCard({
  title,
  description,
  backgroundColor = "#EEF8F2",
  borderColor = "#A9D6B8",
  titleColor = "#2E7D5B",
  descriptionColor = "#46685A"
}: SuccessStateCardProps) {
  return (
    <DetailSectionCard backgroundColor={backgroundColor} borderColor={borderColor}>
      <Text style={[styles.title, { color: titleColor }]}>{title}</Text>
      <Text style={[styles.description, { color: descriptionColor }]}>{description}</Text>
    </DetailSectionCard>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 16,
    fontWeight: "800"
  },
  description: {
    fontSize: 14,
    lineHeight: 20
  }
});

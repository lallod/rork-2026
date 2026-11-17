import { StyleSheet, View } from "react-native";
import { radius } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { Skeleton } from "@/components/common/Skeleton";

type LoadingCardProps = {
  variant?: "feed" | "question" | "service" | "event" | "person" | "notification" | "saved";
};

export function LoadingCard({ variant = "feed" }: LoadingCardProps) {
  const { colors } = useTheme();

  if (variant === "event") {
    return (
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Skeleton height={180} radiusValue={radius.lg} />
        <Skeleton width="30%" />
        <Skeleton height={28} width="80%" />
        <Skeleton width="55%" />
      </View>
    );
  }

  if (variant === "person") {
    return (
      <View style={[styles.personCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Skeleton width={74} height={74} radiusValue={24} />
        <View style={styles.personCopy}>
          <Skeleton width="58%" height={22} />
          <Skeleton width="42%" />
          <Skeleton width="100%" />
          <Skeleton width="84%" />
          <View style={styles.row}>
            <Skeleton width={110} height={38} radiusValue={999} />
            <Skeleton width={110} height={38} radiusValue={999} />
          </View>
        </View>
      </View>
    );
  }

  if (variant === "notification") {
    return (
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.row}>
          <Skeleton width={32} height={32} radiusValue={12} />
          <View style={styles.copy}>
            <Skeleton width="52%" height={20} />
            <Skeleton width="34%" height={13} />
          </View>
        </View>
        <View style={styles.row}>
          <Skeleton width={72} height={24} radiusValue={999} />
          <Skeleton width={56} height={24} radiusValue={999} />
        </View>
        <Skeleton width="68%" height={15} />
        <Skeleton width="100%" />
        <Skeleton width="84%" />
        <Skeleton width="58%" height={12} />
        <View style={styles.row}>
          <Skeleton width={110} height={38} radiusValue={999} />
          <Skeleton width={92} height={38} radiusValue={999} />
        </View>
      </View>
    );
  }

  if (variant === "saved") {
    return (
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.row}>
          <Skeleton width={32} height={32} radiusValue={12} />
          <View style={styles.row}>
            <Skeleton width={84} height={24} radiusValue={999} />
            <Skeleton width={64} height={24} radiusValue={999} />
          </View>
        </View>
        <Skeleton width="72%" height={20} />
        <Skeleton width="42%" height={13} />
        <View style={styles.row}>
          <Skeleton width={120} height={38} radiusValue={999} />
          <Skeleton width={92} height={38} radiusValue={999} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.row}>
        <Skeleton width={44} height={44} radiusValue={22} />
        <View style={styles.copy}>
          <Skeleton width="50%" />
          <Skeleton width="30%" height={13} />
        </View>
      </View>
      <Skeleton width="32%" />
      <Skeleton height={variant === "question" ? 26 : 20} width="88%" />
      <Skeleton width="100%" />
      <Skeleton width="74%" />
      {variant === "feed" ? <Skeleton height={220} radiusValue={radius.lg} /> : null}
      <Skeleton width="40%" />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: 18,
    gap: 12
  },
  personCard: {
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: 18,
    flexDirection: "row",
    gap: 14
  },
  row: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center"
  },
  copy: {
    flex: 1,
    gap: 8
  },
  personCopy: {
    flex: 1,
    gap: 8
  }
});

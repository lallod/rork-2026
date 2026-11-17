import { ActionPillButton } from "@/components/common/ActionPillButton";
import { StyleSheet, Text, View } from "react-native";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";

type ChecklistItem = {
  id: string;
  label: string;
  complete: boolean;
};

type PresentationChecklistProps = {
  items: readonly ChecklistItem[];
  footnote: string;
  onOpenQa?: () => void;
  onOpenSupport?: () => void;
  onOpenFeedback?: () => void;
  onShareStatus?: () => void;
};

export function PresentationChecklist({ items, footnote, onOpenQa, onOpenSupport, onOpenFeedback, onShareStatus }: PresentationChecklistProps) {
  const completedCount = items.filter((item) => item.complete).length;

  return (
    <CardSurface backgroundColor="#FFFFFF" borderColor="#ECE7E1" padding={16} gap={10} style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>Readiness checklist</Text>
        <BadgeLabel label={`${completedCount}/${items.length} ready`} textColor="#6F6F73" backgroundColor="#F8F6F3" borderColor="#ECE7E1" />
      </View>
      <View style={styles.list}>
        {items.map((item) => (
          <View key={item.id} style={styles.item}>
            <View style={[styles.dot, item.complete ? styles.dotComplete : styles.dotPending]} />
            <Text style={[styles.label, item.complete ? styles.labelComplete : styles.labelPending]}>{item.label}</Text>
          </View>
        ))}
      </View>
      {onOpenQa || onOpenSupport || onOpenFeedback || onShareStatus ? (
        <View style={styles.actionRow}>
          {onOpenQa ? (
            <ActionPillButton
              label="Open QA Signoff"
              onPress={() => onOpenQa()}
              backgroundColor="#F8F6F3"
              textColor="#171717"
              borderColor="#ECE7E1"
              fullWidth={false}
              minHeight={36}
              fontSize={12}
            />
          ) : null}
          {onOpenSupport ? (
            <ActionPillButton
              label="Open Support"
              onPress={() => onOpenSupport()}
              backgroundColor="#F8F6F3"
              textColor="#171717"
              borderColor="#ECE7E1"
              fullWidth={false}
              minHeight={36}
              fontSize={12}
            />
          ) : null}
          {onOpenFeedback ? (
            <ActionPillButton
              label="Open Feedback"
              onPress={() => onOpenFeedback()}
              backgroundColor="#F8F6F3"
              textColor="#171717"
              borderColor="#ECE7E1"
              fullWidth={false}
              minHeight={36}
              fontSize={12}
            />
          ) : null}
          {onShareStatus ? (
            <ActionPillButton
              label="Share Status"
              onPress={() => onShareStatus()}
              backgroundColor="#F8F6F3"
              textColor="#171717"
              borderColor="#ECE7E1"
              fullWidth={false}
              minHeight={36}
              fontSize={12}
            />
          ) : null}
        </View>
      ) : null}
      <Text style={styles.footnote}>{footnote}</Text>
    </CardSurface>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 22
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  eyebrow: {
    color: "#E97800",
    textTransform: "uppercase",
    letterSpacing: 1,
    fontWeight: "800",
    fontSize: 11
  },
  list: {
    gap: 8
  },
  actionRow: {
    flexDirection: "row"
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 999
  },
  dotComplete: {
    backgroundColor: "#2E7D5B"
  },
  dotPending: {
    backgroundColor: "#C84A2A"
  },
  label: {
    fontSize: 13,
    fontWeight: "700"
  },
  labelComplete: {
    color: "#171717"
  },
  labelPending: {
    color: "#6F6F73"
  },
  footnote: {
    color: "#6F6F73",
    fontSize: 11,
    lineHeight: 16
  }
});

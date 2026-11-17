import { StyleSheet, Text, View } from "react-native";
import { DemoLauncherCard } from "@/components/auth/DemoLauncherCard";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import type { LauncherCardKey } from "@/components/auth/auth-launcher-config";

type LauncherCard = {
  key: LauncherCardKey;
  title: string;
  body: string;
  accentTitle: string;
  previewCity: string;
  previewMeta: string;
  previewStats: readonly string[];
  background: string;
  border: string;
  badge: string;
};

type DemoLauncherSectionProps = {
  label: string;
  cards: readonly LauncherCard[];
  presenter?: boolean;
  dataModeLabel: string;
  dataModeLive: boolean;
  footnote: string;
  getBody?: (card: LauncherCard) => string;
  onPressCard: (cardKey: LauncherCardKey) => void;
};

export function DemoLauncherSection({
  label,
  cards,
  presenter = false,
  dataModeLabel,
  dataModeLive,
  footnote,
  getBody,
  onPressCard
}: DemoLauncherSectionProps) {
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.label}>{label}</Text>
        <BadgeLabel
          label={presenter ? "Presenter flow" : "Standard flow"}
          textColor={presenter ? "#C84A2A" : "#E97800"}
          backgroundColor={presenter ? "#FFF1E2" : "#FFF8F0"}
          borderColor="#FFD9AE"
        />
      </View>
      {cards.map((card) => (
        <DemoLauncherCard
          key={presenter ? `presenter-${card.key}` : card.key}
          title={card.title}
          body={getBody ? getBody(card) : card.body}
          accentTitle={card.accentTitle}
          badgeColor={card.badge}
          backgroundColor={card.background}
          borderColor={card.border}
          previewCity={card.previewCity}
          previewMeta={card.previewMeta}
          previewStats={card.previewStats}
          dataModeLabel={dataModeLabel}
          dataModeLive={dataModeLive}
          footnote={footnote}
          presenter={presenter}
          onPress={() => {
            onPressCard(card.key);
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
    marginTop: 4
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap"
  },
  label: {
    color: "#E97800",
    textTransform: "uppercase",
    letterSpacing: 1,
    fontWeight: "700",
    fontSize: 12
  }
});

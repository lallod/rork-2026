import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { EmptyState } from "@/components/common/EmptyState";
import { DemoGuideBanner } from "@/components/common/DemoGuideBanner";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { SectionHeader } from "@/components/common/SectionHeader";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { ServiceCard } from "@/components/services/ServiceCard";
import { serviceCategories } from "@/constants/mock-data";
import { useServices } from "@/hooks/use-services";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { getServiceStatusBadges } from "@/lib/status-badges";
import { handleToggleSavedEntry } from "@/services/actions";
import { useAppStore } from "@/store/app-store";

export default function ServicesScreen() {
  const { data, isLoading, isFetching } = useServices();
  const { colors, palette, typography } = useThemeV2();
  const activeDemoGuide = useAppStore((state) => state.activeDemoGuide);
  const dismissDemoGuide = useAppStore((state) => state.dismissDemoGuide);
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const savedEntries = useAppStore((state) => state.savedEntries);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const localCount = data?.filter((item) => item.city === city).length ?? 0;
  const savedServices = savedEntries.filter((item) => item.entityType === "service").length;
  const savedServiceIds = savedEntries.filter((item) => item.entityType === "service").map((item) => item.entityId);
  const draftedServiceIds = draftedServices.map((item) => item.id);
  const featured = data?.[0];

  return (
    <Screen title="Services" subtitle="Trusted Kurdish help, now styled like discovery instead of a plain directory.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {activeDemoGuide === "services" ? (
          <DemoGuideBanner
            title="Start with trusted listings"
            body="Open a strong verified service first, then scan the category language and nearby picks to show everyday value."
            onDismiss={dismissDemoGuide}
          />
        ) : null}

        <RevealBlock delay={30}>
          <GlassPanel glow="forum">
            <View style={styles.heroHeader}>
              <View style={styles.heroCopy}>
                <Text style={[styles.heroKicker, { color: palette.mint }]}>Hevra Services</Text>
                <Text style={[styles.heroTitle, { color: colors.text, fontSize: typography.display.lg }]}>Useful help should feel premium to browse.</Text>
                <Text style={[styles.heroBody, { color: colors.muted }]}>
                  Translators, lawyers, barbers, organizers, and trusted local support around {city}.
                </Text>
              </View>
              <AIInsightChip label={isFetching ? "Refreshing trusted help" : `${data?.length ?? 0} listings live`} tone={isFetching ? "accent" : "mint"} />
            </View>

            <View style={styles.heroMetrics}>
              <MetricBubble value={String(data?.length ?? 0)} label="visible" />
              <MetricBubble value={String(localCount)} label="in city" />
              <MetricBubble value={String(savedServices)} label="saved" />
            </View>
          </GlassPanel>
        </RevealBlock>

        <RevealBlock delay={80}>
          <GlassPanel glow="default">
            <View style={styles.createHeader}>
              <Text style={[styles.createTitle, { color: colors.text }]}>Add a trusted service</Text>
              <Text style={[styles.createBody, { color: colors.muted }]}>List a business, translator, advisor, or everyday service that genuinely helps the community.</Text>
            </View>
            <View style={styles.actionRow}>
              <ActionChip label="Add service" onPress={() => router.push("/create/service")} />
              <ActionChip label="Open Feed" onPress={() => router.push("/(tabs)")} />
            </View>
          </GlassPanel>
        </RevealBlock>

        <RevealBlock delay={130}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
            {serviceCategories.map((category) => (
              <GlassPanel key={category.id} glow="default" style={styles.categoryCard}>
                <View style={[styles.categoryIcon, { backgroundColor: category.tint }]}>
                  <Ionicons name={category.icon as keyof typeof Ionicons.glyphMap} size={20} color={category.iconColor} />
                </View>
                <Text style={[styles.categoryLabel, { color: colors.text }]}>{category.label}</Text>
              </GlassPanel>
            ))}
          </ScrollView>
        </RevealBlock>

        {featured ? (
          <RevealBlock delay={180}>
            <View style={styles.sectionBlock}>
              <SectionHeader eyebrow="Featured pick" title="One trusted listing to open first" detail="A stronger discovery moment, not just another result row." size="compact" />
              <ServiceCard
                service={featured}
                isSaved={savedServiceIds.includes(featured.id)}
                statusBadges={getServiceStatusBadges(featured, {
                  city,
                  country,
                  savedServiceIds,
                  draftedServiceIds
                })}
                onSave={() => {
                  void handleToggleSavedEntry({ userId: "self", entityType: "service", entityId: featured.id });
                }}
                onPress={() => router.push({ pathname: "/service/[id]", params: { id: featured.id } })}
              />
            </View>
          </RevealBlock>
        ) : null}

        <RevealBlock delay={230}>
          <SectionHeader eyebrow="All listings" title="Trusted Kurdish services nearby" detail="A practical but premium local help layer." size="compact" />
        </RevealBlock>

        {isLoading && !data?.length ? (
          <View style={styles.serviceList}>
            <LoadingCard variant="service" />
            <LoadingCard variant="service" />
          </View>
        ) : null}

        {data?.length ? (
          <RevealBlock delay={270}>
            <View style={styles.serviceList}>
              {data.slice(featured ? 1 : 0).map((service) => (
                <ServiceCard
                  key={service.id}
                  service={service}
                  isSaved={savedServiceIds.includes(service.id)}
                  statusBadges={getServiceStatusBadges(service, {
                    city,
                    country,
                    savedServiceIds,
                    draftedServiceIds
                  })}
                  onSave={() => {
                    void handleToggleSavedEntry({ userId: "self", entityType: "service", entityId: service.id });
                  }}
                  onPress={() => router.push({ pathname: "/service/[id]", params: { id: service.id } })}
                />
              ))}
            </View>
          </RevealBlock>
        ) : (
          <EmptyState
            title="No services found"
            description="Add the first trusted listing for this area and turn it into a useful local layer."
            actionLabel="Add service"
            onAction={() => router.push("/create/service")}
          />
        )}
      </ScrollView>
    </Screen>
  );
}

function MetricBubble({ value, label }: { value: string; label: string }) {
  const { colors } = useThemeV2();

  return (
    <View style={styles.metricBubble}>
      <Text style={[styles.metricValue, { color: colors.text }]}>{value}</Text>
      <Text style={[styles.metricLabel, { color: colors.muted }]}>{label}</Text>
    </View>
  );
}

function ActionChip({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useThemeV2();

  return (
    <Text onPress={onPress} style={[styles.actionChip, { color: colors.text, borderColor: colors.border }]}>
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 140,
    gap: 20
  },
  heroHeader: {
    gap: 14
  },
  heroCopy: {
    gap: 8
  },
  heroKicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  heroTitle: {
    fontWeight: "800",
    lineHeight: 40
  },
  heroBody: {
    fontSize: 14,
    lineHeight: 20
  },
  heroMetrics: {
    flexDirection: "row",
    gap: 12
  },
  metricBubble: {
    minWidth: 74,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)"
  },
  metricValue: {
    fontSize: 22,
    fontWeight: "800"
  },
  metricLabel: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase"
  },
  createHeader: {
    gap: 6
  },
  createTitle: {
    fontSize: 18,
    fontWeight: "800"
  },
  createBody: {
    fontSize: 13,
    lineHeight: 19
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  actionChip: {
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    textAlignVertical: "center",
    includeFontPadding: false,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 12,
    fontWeight: "700",
    overflow: "hidden"
  },
  categoryRow: {
    gap: 12,
    paddingRight: 20
  },
  categoryCard: {
    width: 126
  },
  categoryIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center"
  },
  categoryLabel: {
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center"
  },
  sectionBlock: {
    gap: 12
  },
  serviceList: {
    gap: 14
  }
});

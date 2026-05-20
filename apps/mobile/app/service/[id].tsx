import { router } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { DetailActionBar } from "@/components/common/DetailActionBar";
import { DetailHeroCard } from "@/components/common/DetailHeroCard";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { useServiceDetail } from "@/hooks/use-service-detail";
import { useTheme } from "@/hooks/use-theme";

export default function ServiceDetailScreen() {
  const { colors } = useTheme();
  const { contactService, isSaved, reportService, service, serviceBadges, serviceQuery, toggleSaveService } = useServiceDetail();

  if (!service && serviceQuery.isLoading) {
    return (
      <Screen title="Service" subtitle="Local business">
        <View style={styles.content}>
          <LoadingCard variant="service" />
        </View>
      </Screen>
    );
  }

  if (!service) {
    return (
      <Screen title="Service" subtitle="Local business">
        <View style={styles.emptyWrap}>
          <EmptyState
            title="Service not found"
            description="This listing may have moved or been removed."
            actionLabel="Go to Services"
            onAction={() => {
              router.replace("/(tabs)/services");
            }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen title={service.name} subtitle={`${service.city}, ${service.country}`}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={40}>
          <DetailHeroCard
            backgroundColor={colors.card}
            borderColor={colors.border}
            eyebrow={service.category}
            eyebrowColor={colors.accent}
            title={service.name}
            titleColor={colors.text}
            body={service.description}
            bodyColor={colors.muted}
            meta={`${service.rating.toFixed(1)} rating - ${service.reviews} reviews`}
            metaColor={colors.text}
            footer={service.verified ? "Verified business" : undefined}
            footerColor={colors.accent}
          />
        </RevealBlock>

        <RevealBlock delay={110}>
          <DetailSectionCard
            backgroundColor={colors.card}
            borderColor={colors.border}
            title="Local trust signals"
            titleColor={colors.text}
            description="This detail page now loads through the KurdLove data layer, so it is ready for real contact info, reviews, and opening hours next."
            descriptionColor={colors.muted}
          >
            <View style={styles.badgeRow}>
              {serviceBadges.map((badge) => (
                <BadgeLabel
                  key={`${service.id}-${badge.label}`}
                  label={badge.label}
                  textColor={badge.tone === "success" ? colors.accentAlt : badge.tone === "neutral" ? colors.text : colors.accent}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                />
              ))}
              {service.verified ? <BadgeLabel label="Verified" textColor={colors.accent} backgroundColor={colors.background} borderColor={colors.border} /> : null}
            </View>
          </DetailSectionCard>
        </RevealBlock>

        <RevealBlock delay={180}>
          <DetailActionBar
            items={[
              {
                id: "contact-service",
                label: "Contact Provider",
                onPress: contactService,
                tone: "primary"
              },
              {
                id: "save-service",
                label: isSaved ? "Unsave" : "Save Service",
                onPress: toggleSaveService
              },
              {
                id: "report-service",
                label: "Report",
                onPress: reportService
              }
            ]}
          />
        </RevealBlock>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 16
  },
  emptyWrap: {
    padding: 20
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  }
});

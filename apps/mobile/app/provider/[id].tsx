import { router, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { DetailActionBar } from "@/components/common/DetailActionBar";
import { DetailHeroCard } from "@/components/common/DetailHeroCard";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { ServiceCard } from "@/components/services/ServiceCard";
import { useSavedItems } from "@/hooks/use-saved-items";
import { useServices } from "@/hooks/use-services";
import { openMapsForServiceLocation } from "@/lib/maps";
import { useTheme } from "@/hooks/use-theme";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { getServiceStatusBadges } from "@/lib/status-badges";
import { handleToggleSavedEntry } from "@/services/actions";
import { fetchServiceDetail } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

export default function ProviderProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const { data: services, isLoading } = useServices();
  const directServiceQuery = useQuery({
    queryKey: ["provider-direct-service", id],
    queryFn: () => fetchServiceDetail(id!),
    enabled: !!id
  });
  const { data: visibleSavedItems } = useSavedItems();
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const savedServiceIds = visibleSavedItems?.filter((item) => item.entityType === "service").map((item) => item.entityId) ?? [];
  const draftedServiceIds = ALLOW_LOCAL_DATA_FALLBACK ? draftedServices.map((item) => item.id) : [];

  const providerServices = useMemo(() => {
    const allServices = services ?? [];
    const matches = allServices.filter((service) => service.ownerId === id || service.id === id);
    if (!matches.length && directServiceQuery.data) {
      return [directServiceQuery.data];
    }
    return matches;
  }, [directServiceQuery.data, id, services]);

  const provider = providerServices[0];
  const averageRating = providerServices.length
    ? providerServices.reduce((sum, service) => sum + service.rating, 0) / providerServices.length
    : 0;
  const reviewCount = providerServices.reduce((sum, service) => sum + service.reviews, 0);
  const offeringsCount = providerServices.reduce((sum, service) => sum + (service.servicesOffered?.length || 1), 0);

  if ((isLoading || directServiceQuery.isLoading) && !provider) {
    return (
      <Screen title="Provider" subtitle="Service profile">
        <View style={styles.content}>
          <LoadingCard variant="service" />
        </View>
      </Screen>
    );
  }

  if (!provider) {
    return (
      <Screen title="Provider" subtitle="Service profile">
        <View style={styles.emptyWrap}>
          <EmptyState
            title="Provider not found"
            description="This business profile may have moved or no longer has visible services."
            actionLabel="Go to Services"
            onAction={() => router.replace("/services")}
          />
        </View>
      </Screen>
    );
  }

  const primaryServiceId = providerServices[0]?.id ?? provider.id;

  return (
    <Screen title={provider.name} subtitle={`${provider.city}, ${provider.country}`}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={40}>
          <DetailHeroCard
            backgroundColor={colors.card}
            borderColor={colors.border}
            eyebrow="Provider profile"
            eyebrowColor={colors.accent}
            title={provider.name}
            titleColor={colors.text}
            body={provider.description}
            bodyColor={colors.muted}
            meta={`${providerServices.length} listings - ${offeringsCount} services - ${averageRating.toFixed(1)} rating from ${reviewCount} reviews`}
            metaColor={colors.text}
            footer={`${provider.verified ? "Verified provider - " : ""}${provider.city}, ${provider.country}`}
            footerColor={colors.accent}
            imageUri={provider.coverImage}
            imageHeight={220}
          />
        </RevealBlock>

        <RevealBlock delay={110}>
          <DetailSectionCard
            backgroundColor={colors.card}
            borderColor={colors.border}
            title="Provider profile"
            titleColor={colors.text}
            description="All visible services from this provider are collected here so users can compare offers, read feedback, and contact the business from one place."
            descriptionColor={colors.muted}
          >
            <View style={styles.metricsRow}>
              <Metric label="Listings" value={String(providerServices.length)} />
              <Metric label="Services" value={String(offeringsCount)} />
              <Metric label="Reviews" value={String(reviewCount)} />
            </View>
          </DetailSectionCard>
        </RevealBlock>

        <RevealBlock delay={170}>
          <DetailActionBar
            items={[
              {
                id: "message-provider",
                label: "Message Provider",
                tone: "primary",
                onPress: () => router.push({ pathname: "/messages/service-contact", params: { serviceId: primaryServiceId } })
              },
              {
                id: "open-first-service",
                label: "Open Service",
                onPress: () => router.push({ pathname: "/service/[id]", params: { id: primaryServiceId } })
              },
              {
                id: "open-provider-map",
                label: "Open Map",
                onPress: () => {
                  void openMapsForServiceLocation(provider.name, provider.city, provider.country);
                }
              }
            ]}
          />
        </RevealBlock>

        <RevealBlock delay={220}>
          <View style={styles.serviceList}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Services from this provider</Text>
            {providerServices.map((service) => (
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
      </ScrollView>
    </Screen>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();

  return (
    <View style={[styles.metric, { borderColor: colors.border, backgroundColor: colors.background }]}>
      <Text style={[styles.metricValue, { color: colors.text }]}>{value}</Text>
      <Text style={[styles.metricLabel, { color: colors.muted }]}>{label}</Text>
    </View>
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
  metricsRow: {
    flexDirection: "row",
    gap: 10
  },
  metric: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 4
  },
  metricValue: {
    fontSize: 20,
    fontWeight: "800"
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase"
  },
  serviceList: {
    gap: 12
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "800"
  }
});

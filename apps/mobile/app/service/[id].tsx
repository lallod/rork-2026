import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { DetailActionBar } from "@/components/common/DetailActionBar";
import { DetailHeroCard } from "@/components/common/DetailHeroCard";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { useServiceDetail } from "@/hooks/use-service-detail";
import { openMapsForServiceLocation } from "@/lib/maps";
import { useTheme } from "@/hooks/use-theme";
import type { ServiceItem } from "@/types";

function formatListingStatus(status?: ServiceItem["listingStatus"]) {
  if (status === "pending_payment") return "payment pending";
  if (status === "active_preview") return "preview listing";
  return undefined;
}

export default function ServiceDetailScreen() {
  const { colors } = useTheme();
  const {
    canSubmitReview,
    contactService,
    isSaved,
    reportService,
    reviewBody,
    reviewMutation,
    reviewRating,
    reviews,
    reviewsQuery,
    service,
    serviceBadges,
    serviceQuery,
    setReviewBody,
    setReviewRating,
    submitReview,
    toggleSaveService
  } = useServiceDetail();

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
              router.replace("/services");
            }}
          />
        </View>
      </Screen>
    );
  }

  const listingStatusLabel = formatListingStatus(service.listingStatus);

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
            meta={`${service.priceIndication ? `${service.priceIndication} - ` : ""}${service.listingPeriod ? `listing period: ${service.listingPeriod === "day" ? "daily" : service.listingPeriod === "week" ? "weekly" : service.listingPeriod === "month" ? "monthly" : "yearly"} - ` : ""}${listingStatusLabel ? `${listingStatusLabel} - ` : ""}${service.rating.toFixed(1)} rating - ${service.reviews} reviews`}
            metaColor={colors.text}
            footer={service.verified ? "Verified business" : undefined}
            footerColor={colors.accent}
            imageUri={service.coverImage}
            imageHeight={210}
          />
        </RevealBlock>

        <RevealBlock delay={110}>
          <DetailSectionCard
            backgroundColor={colors.card}
            borderColor={colors.border}
            title="Local trust signals"
            titleColor={colors.text}
            description={
              service.servicesOffered?.length
                ? service.servicesOffered
                  .slice(0, 3)
                  .map((item) => `${item.name}${item.price ? ` (${item.price})` : ""}`)
                  .join(" - ")
                : service.subcategories?.length
                  ? service.subcategories.slice(0, 4).join(" - ")
                  : "This provider profile is connected to the KurdLove data layer and ready for in-app contact, saved shortlists, and community reviews."
            }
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
          <DetailSectionCard
            backgroundColor={colors.card}
            borderColor={colors.border}
            title="Reviews and feedback"
            titleColor={colors.text}
            description="Read real feedback from the community or leave a short rating after contacting the provider."
            descriptionColor={colors.muted}
          >
            <View style={styles.ratingRow}>
              {[1, 2, 3, 4, 5].map((rating) => {
                const selected = rating === reviewRating;
                return (
                  <Pressable
                    key={rating}
                    testID={`service-review-rating-${rating}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Rate ${rating} stars`}
                    accessibilityState={{ selected, disabled: reviewMutation.isPending }}
                    disabled={reviewMutation.isPending}
                    onPress={() => setReviewRating(rating)}
                    style={[styles.ratingChip, { borderColor: colors.border, backgroundColor: selected ? colors.accent : colors.background }, reviewMutation.isPending && { opacity: 0.62 }]}
                  >
                    <Text style={[styles.ratingChipText, { color: selected ? "#FFFFFF" : colors.text }]}>{rating}</Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              testID="service-review-body"
              value={reviewBody}
              onChangeText={reviewMutation.isPending ? () => {} : setReviewBody}
              placeholder="Share a short review or useful feedback..."
              placeholderTextColor={colors.muted}
              multiline
              maxLength={1000}
              editable={!reviewMutation.isPending}
              accessibilityState={{ disabled: reviewMutation.isPending }}
              style={[styles.reviewInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
            />
            <Pressable
              testID="service-review-submit"
              accessibilityRole="button"
              accessibilityLabel="Submit service review"
              accessibilityState={{ disabled: !canSubmitReview || reviewMutation.isPending, busy: reviewMutation.isPending }}
              disabled={!canSubmitReview || reviewMutation.isPending}
              onPress={submitReview}
              style={[styles.reviewButton, { backgroundColor: canSubmitReview && !reviewMutation.isPending ? colors.accent : colors.border }]}
            >
              <Text style={styles.reviewButtonText}>{reviewMutation.isPending ? "Sending..." : "Submit Review"}</Text>
            </Pressable>

            <View style={styles.reviewList}>
              {reviewsQuery.isLoading ? (
                <Text style={[styles.reviewMeta, { color: colors.muted }]}>Loading reviews...</Text>
              ) : reviews.length ? (
                reviews.slice(0, 4).map((review) => (
                  <View key={review.id} style={[styles.reviewItem, { borderColor: colors.border }]}>
                    <Text style={[styles.reviewAuthor, { color: colors.text }]}>
                      {review.author?.name ?? "Community member"} - {review.rating}/5
                    </Text>
                    <Text style={[styles.reviewBody, { color: colors.muted }]}>{review.body}</Text>
                  </View>
                ))
              ) : (
                <Text style={[styles.reviewMeta, { color: colors.muted }]}>No reviews yet. Be the first to leave useful feedback.</Text>
              )}
            </View>
          </DetailSectionCard>
        </RevealBlock>

        <RevealBlock delay={240}>
          <DetailActionBar
            items={[
              {
                id: "contact-service",
                label: "Contact Provider",
                onPress: contactService,
                tone: "primary"
              },
              {
                id: "open-provider",
                label: "Provider Profile",
                onPress: () => router.push({ pathname: "/provider/[id]" as never, params: { id: service.ownerId ?? service.id } })
              },
              {
                id: "open-map",
                label: "Open Map",
                onPress: () => {
                  void openMapsForServiceLocation(service.name, service.city, service.country);
                }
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
  },
  ratingRow: {
    flexDirection: "row",
    gap: 8
  },
  ratingChip: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  ratingChipText: {
    fontSize: 14,
    fontWeight: "800"
  },
  reviewInput: {
    minHeight: 84,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: "top"
  },
  reviewButton: {
    minHeight: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16
  },
  reviewButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800"
  },
  reviewList: {
    gap: 10
  },
  reviewItem: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    gap: 4
  },
  reviewAuthor: {
    fontSize: 13,
    fontWeight: "800"
  },
  reviewBody: {
    fontSize: 13,
    lineHeight: 18
  },
  reviewMeta: {
    fontSize: 13,
    lineHeight: 18
  }
});

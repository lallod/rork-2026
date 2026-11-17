import { router } from "expo-router";
import { Image, ScrollView, StyleSheet, View } from "react-native";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { DetailActionBar } from "@/components/common/DetailActionBar";
import { DetailHeroCard } from "@/components/common/DetailHeroCard";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { usePersonDetail } from "@/hooks/use-person-detail";
import { useTheme } from "@/hooks/use-theme";

export default function PersonDetailScreen() {
  const { colors } = useTheme();
  const {
    blockPerson,
    connectPerson,
    followPerson,
    isBlocked,
    isConnected,
    isFollowed,
    isSaved,
    person,
    personBadges,
    personQuery,
    reportPerson,
    toggleSavePerson
  } = usePersonDetail();

  if (!person && personQuery.isLoading) {
    return (
      <Screen title="Person" subtitle="Community member">
        <View style={styles.content}>
          <LoadingCard variant="person" />
        </View>
      </Screen>
    );
  }

  if (!person) {
    return (
      <Screen title="Person" subtitle="Community member">
        <View style={styles.emptyWrap}>
          <EmptyState
            title={isBlocked ? "Profile blocked" : "Profile not found"}
            description={
              isBlocked
                ? "This person has been removed from your KurdLove experience. You can restore them from blocked users in Settings."
                : "This profile may be private or unavailable."
            }
            actionLabel={isBlocked ? "Open blocked users" : "Go to Home"}
            onAction={() => {
              router.push(isBlocked ? "/settings/blocked" : "/");
            }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Profile" subtitle={`${person.profile.name} - ${person.profile.city}, ${person.profile.country}`}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={40}>
          <DetailHeroCard
            backgroundColor={colors.card}
            borderColor={colors.border}
            title={person.profile.name}
            titleColor={colors.text}
            meta={`${person.profile.languages.join(", ")} - ${person.distanceLabel}`}
            metaColor={colors.muted}
            body={person.profile.bio}
            bodyColor={colors.text}
            footer={person.sharedReason}
            footerColor={colors.accent}
            centered
          >
            <Image source={{ uri: person.profile.avatar }} style={styles.avatar} />
          </DetailHeroCard>
        </RevealBlock>

        <RevealBlock delay={110}>
          <DetailSectionCard
            backgroundColor={colors.card}
            borderColor={colors.border}
            title="Why you are seeing this profile"
            titleColor={colors.text}
            description="KurdLove highlights shared language, city, and interests first so people discovery feels social and relevant, not random."
            descriptionColor={colors.muted}
          >
            <View style={styles.badgeRow}>
              {personBadges.map((badge) => (
                <BadgeLabel
                  key={`${person.id}-${badge.label}`}
                  label={badge.label}
                  textColor={badge.tone === "success" ? colors.accentAlt : badge.tone === "neutral" ? colors.text : colors.accent}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                />
              ))}
            </View>
          </DetailSectionCard>
        </RevealBlock>

        <RevealBlock delay={170}>
          <DetailActionBar
            items={[
              {
                id: "connect-person",
                label: isConnected ? "Connected" : "Connect",
                tone: "primary",
                onPress: connectPerson
              },
              {
                id: "follow-person",
                label: isFollowed ? "Following" : "Follow",
                onPress: followPerson
              }
            ]}
          />
        </RevealBlock>

        <RevealBlock delay={230}>
          <DetailActionBar
            items={[
              {
                id: "save-person",
                label: isSaved ? "Unsave" : "Save",
                onPress: toggleSavePerson
              },
              {
                id: "report-person",
                label: "Report",
                onPress: reportPerson
              },
              {
                id: "block-person",
                label: "Block",
                tone: "danger",
                onPress: blockPerson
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
  avatar: {
    width: 120,
    height: 120,
    borderRadius: 34
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  }
});

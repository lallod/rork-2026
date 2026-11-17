import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { SectionHeader } from "@/components/common/SectionHeader";
import { SegmentedTabs } from "@/components/common/SegmentedTabs";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { ProfileActivityCard } from "@/components/profile/ProfileActivityCard";
import { ProfileHeader } from "@/components/profile/ProfileHeader";
import { SavedItemCard } from "@/components/saved/SavedItemCard";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { profileTabs, useProfileOverview } from "@/hooks/use-profile-overview";
import { handleToggleSavedEntry } from "@/services/actions";
import { useAuthStore } from "@/store/auth-store";

export default function ProfileScreen() {
  const router = useRouter();
  const signOut = useAuthStore((state) => state.signOut);
  const { activityCards, isSavedLoading, profile, recentActivity, recentSignals, resolvedSavedItems } = useProfileOverview();
  const { colors, palette, typography } = useThemeV2();
  const [activeTab, setActiveTab] = useState<(typeof profileTabs)[number]["id"]>("activity");

  return (
    <Screen title="Profile" subtitle="Your Kurdish identity, social signals, saved picks, and settings in one premium view.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={30}>
          <ProfileHeader profile={profile} />
        </RevealBlock>

        <RevealBlock delay={80}>
          <GlassPanel glow="default">
            <View style={styles.heroActionsHeader}>
              <Text style={[styles.heroActionsTitle, { color: colors.text }]}>Quick profile actions</Text>
              <AIInsightChip label="Built for social identity first" tone="mint" />
            </View>

            <View style={styles.quickActionGrid}>
              <ActionTile label="Edit profile" body="Update your bio and vibe" onPress={() => router.push("/profile/edit")} />
              <ActionTile label="Saved" body="Open your shortlist" onPress={() => router.push("/saved")} />
              <ActionTile label="Inbox" body="Check your signals" onPress={() => router.push("/notifications")} />
              <ActionTile label="Settings" body="Tune your experience" onPress={() => router.push("/settings")} />
            </View>
          </GlassPanel>
        </RevealBlock>

        <RevealBlock delay={130}>
          <SegmentedTabs
            items={profileTabs as unknown as { id: string; label: string }[]}
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as typeof activeTab)}
          />
        </RevealBlock>

        {activeTab === "activity" ? (
          <>
            <RevealBlock delay={180}>
              <GlassPanel glow="default">
                <View style={styles.summaryHeader}>
                  <Text style={[styles.summaryKicker, { color: palette.ice }]}>Your energy</Text>
                  <Text style={[styles.summaryTitle, { color: colors.text, fontSize: typography.title.lg }]}>A compact read on your social footprint</Text>
                </View>
                <View style={styles.statsGrid}>
                  {activityCards.map((item) => (
                    <View key={item.id} style={[styles.statCard, { backgroundColor: "rgba(255,255,255,0.05)", borderColor: colors.border }]}>
                      <Text style={[styles.statValue, { color: colors.text }]}>{item.value}</Text>
                      <Text style={[styles.statLabel, { color: colors.muted }]}>{item.label}</Text>
                    </View>
                  ))}
                </View>
              </GlassPanel>
            </RevealBlock>

            <RevealBlock delay={240}>
              <SectionHeader eyebrow="Recent activity" title="What you created recently" size="compact" />
            </RevealBlock>
            {recentActivity.length ? (
              <RevealBlock delay={280}>
                <View style={styles.activityList}>
                  {recentActivity.map((item) => (
                    <ProfileActivityCard
                      key={item.id}
                      badgeLabel={item.meta}
                      title={item.title}
                      actionLabel="Open"
                      onPress={item.onPress}
                    />
                  ))}
                </View>
              </RevealBlock>
            ) : (
              <EmptyState
                title="No activity yet"
                description="Create a post, start a thread, or publish an event to build your profile presence."
                actionLabel="Create post"
                onAction={() => router.push("/create/post")}
              />
            )}

            <RevealBlock delay={320}>
              <SectionHeader eyebrow="Signals" title="Recent social movement" detail="Your latest likes, replies, follows, connections, and saves." size="compact" />
            </RevealBlock>
            {recentSignals.length ? (
              <RevealBlock delay={360}>
                <View style={styles.activityList}>
                  {recentSignals.map((item) => (
                    <ProfileActivityCard
                      key={item.id}
                      badgeLabel={item.type.toUpperCase()}
                      title={item.title}
                      body={item.body}
                      actionLabel="Open"
                      onPress={item.entityId ? item.onPress : undefined}
                    />
                  ))}
                </View>
              </RevealBlock>
            ) : (
              <EmptyState
                title="No signals yet"
                description="As you post, connect, save, and answer, your social movement appears here."
                actionLabel="Open Feed"
                onAction={() => router.push("/")}
              />
            )}
          </>
        ) : null}

        {activeTab === "saved" ? (
          <>
            <RevealBlock delay={180}>
              <SectionHeader eyebrow="Saved picks" title="Things you want to return to" size="compact" />
            </RevealBlock>
            {isSavedLoading && !resolvedSavedItems.length ? (
              <View style={styles.activityList}>
                <LoadingCard variant="saved" />
                <LoadingCard variant="saved" />
              </View>
            ) : null}
            {resolvedSavedItems.length ? (
              <RevealBlock delay={240}>
                <View style={styles.activityList}>
                  {resolvedSavedItems.map((item) => (
                    <SavedItemCard
                      key={item.id}
                      item={item}
                      onOpen={item.route && item.entityId ? item.onPress : undefined}
                      onRemove={() => {
                        void handleToggleSavedEntry({
                          userId: item.userId,
                          entityType: item.entityType,
                          entityId: item.entityId
                        });
                      }}
                    />
                  ))}
                </View>
              </RevealBlock>
            ) : (
              <EmptyState
                title="Nothing saved yet"
                description="Save people, services, events, and threads to keep your shortlist close."
                actionLabel="Explore Feed"
                onAction={() => router.push("/")}
              />
            )}
          </>
        ) : null}

        {activeTab === "preferences" ? (
          <>
            <RevealBlock delay={180}>
              <SectionHeader eyebrow="Experience" title="Tune your space" detail="Language, privacy, notifications, and account tools live here." size="compact" />
            </RevealBlock>

            <RevealBlock delay={220}>
              <GlassPanel glow="default">
                <PreferenceRow title="Language and appearance" body="Choose language and theme for the way you want KurdLove to feel." actions={[{ label: "Language", route: "/settings/language" }, { label: "Appearance", route: "/settings/appearance" }]} />
              </GlassPanel>
            </RevealBlock>

            <RevealBlock delay={260}>
              <GlassPanel glow="default">
                <PreferenceRow title="Privacy and notifications" body="Control profile visibility and which signals should reach your inbox." actions={[{ label: "Privacy", route: "/settings/privacy" }, { label: "Notifications", route: "/settings/notifications" }]} />
              </GlassPanel>
            </RevealBlock>

            <RevealBlock delay={300}>
              <GlassPanel glow="default">
                <PreferenceRow title="Account and setup" body="Change location, update purpose, restart onboarding, or manage account behavior." actions={[{ label: "Location", route: "/settings/location" }, { label: "Purpose", route: "/settings/purpose" }, { label: "Account", route: "/settings/account" }]} />
              </GlassPanel>
            </RevealBlock>

            <RevealBlock delay={340}>
              <GlassPanel glow="default">
                <PreferenceRow title="Safety and help" body="Keep your space warm, safe, and easy to manage." actions={[{ label: "Blocked users", route: "/settings/blocked" }, { label: "Support", route: "/settings/support" }]} />
              </GlassPanel>
            </RevealBlock>
          </>
        ) : null}

        <RevealBlock delay={420}>
          <GlassPanel glow="default">
            <View style={styles.signOutRow}>
              <View style={styles.signOutCopy}>
                <Text style={[styles.signOutTitle, { color: colors.text }]}>Leave this account</Text>
                <Text style={[styles.signOutBody, { color: colors.muted }]}>Sign out and return to the launcher whenever you want a fresh start.</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sign out"
                onPress={async () => {
                  await signOut();
                  router.replace("/(auth)");
                }}
                style={[styles.signOutButton, { backgroundColor: palette.coral }]}
              >
                <Text style={styles.signOutButtonLabel}>Sign out</Text>
              </Pressable>
            </View>
          </GlassPanel>
        </RevealBlock>
      </ScrollView>
    </Screen>
  );
}

function ActionTile({ label, body, onPress }: { label: string; body: string; onPress: () => void }) {
  const { colors } = useThemeV2();

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.actionTile, { backgroundColor: "rgba(255,255,255,0.05)", borderColor: colors.border }]}>
      <Text style={[styles.actionTileTitle, { color: colors.text }]}>{label}</Text>
      <Text style={[styles.actionTileBody, { color: colors.muted }]}>{body}</Text>
    </Pressable>
  );
}

function PreferenceRow({
  title,
  body,
  actions
}: {
  title: string;
  body: string;
  actions: Array<{ label: string; route: "/settings/language" | "/settings/appearance" | "/settings/privacy" | "/settings/notifications" | "/settings/location" | "/settings/purpose" | "/settings/account" | "/settings/blocked" | "/settings/support" }>;
}) {
  const router = useRouter();
  const { colors } = useThemeV2();

  return (
    <View style={styles.preferenceBlock}>
      <View style={styles.preferenceCopy}>
        <Text style={[styles.preferenceTitle, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.preferenceBody, { color: colors.muted }]}>{body}</Text>
      </View>
      <View style={styles.preferenceActions}>
        {actions.map((action) => (
          <Pressable key={action.label} accessibilityRole="button" accessibilityLabel={action.label} style={[styles.preferenceChip, { backgroundColor: "rgba(255,255,255,0.06)", borderColor: colors.border }]} onPress={() => router.push(action.route)}>
            <Text style={[styles.preferenceChipLabel, { color: colors.text }]}>{action.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 140,
    gap: 18
  },
  heroActionsHeader: {
    gap: 8
  },
  heroActionsTitle: {
    fontSize: 16,
    fontWeight: "800"
  },
  quickActionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12
  },
  actionTile: {
    width: "48%",
    borderWidth: 1,
    borderRadius: 20,
    padding: 14,
    gap: 6
  },
  actionTileTitle: {
    fontSize: 15,
    fontWeight: "800"
  },
  actionTileBody: {
    fontSize: 12,
    lineHeight: 17
  },
  summaryHeader: {
    gap: 6
  },
  summaryKicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  summaryTitle: {
    fontWeight: "800"
  },
  statsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12
  },
  statCard: {
    width: "47%",
    minWidth: "47%",
    borderWidth: 1,
    borderRadius: 22,
    padding: 16,
    gap: 6
  },
  statValue: {
    fontSize: 28,
    fontWeight: "800"
  },
  statLabel: {
    fontSize: 13,
    fontWeight: "700"
  },
  activityList: {
    gap: 12
  },
  preferenceBlock: {
    gap: 12
  },
  preferenceCopy: {
    gap: 6
  },
  preferenceTitle: {
    fontSize: 17,
    fontWeight: "800"
  },
  preferenceBody: {
    fontSize: 13,
    lineHeight: 19
  },
  preferenceActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  preferenceChip: {
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 999,
    justifyContent: "center",
    paddingHorizontal: 14
  },
  preferenceChipLabel: {
    fontSize: 12,
    fontWeight: "700"
  },
  signOutRow: {
    gap: 14
  },
  signOutCopy: {
    gap: 6
  },
  signOutTitle: {
    fontSize: 16,
    fontWeight: "800"
  },
  signOutBody: {
    fontSize: 13,
    lineHeight: 19
  },
  signOutButton: {
    minHeight: 46,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
    alignSelf: "flex-start"
  },
  signOutButtonLabel: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800"
  }
});

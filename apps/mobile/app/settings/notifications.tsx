import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { Screen } from "@/components/common/Screen";
import { SelectionChip } from "@/components/common/SelectionChip";
import { useTheme } from "@/hooks/use-theme";
import { refreshDemoQueries } from "@/lib/demo-tools";
import { hasConfiguredApi, listPushDevicesInApi, removePushDeviceInApi, updateNotificationPreferenceInApi } from "@/services/api";
import { clearStoredPushRegistration, fetchStoredPushRegistration, getPushTokenPreview, registerForPushNotifications, type PushRegistrationState } from "@/services/push-notifications";
import { useAppStore } from "@/store/app-store";
import type { NotificationPreferences } from "@/types";

const preferenceCopy: Array<{
  key: keyof NotificationPreferences;
  title: string;
  body: string;
}> = [
  {
    key: "answers",
    title: "Answers",
    body: "Get notified when people reply to your questions and community prompts."
  },
  {
    key: "follows",
    title: "Follows",
    body: "Stay updated when new people follow your profile."
  },
  {
    key: "connections",
    title: "Connections",
    body: "See new connection activity and closer community introductions."
  },
  {
    key: "social",
    title: "Social",
    body: "Control likes, comments, saved post signals, and community feed updates."
  },
  {
    key: "events",
    title: "Events",
    body: "Receive nudges when local events and gatherings become more relevant."
  },
  {
    key: "services",
    title: "Services",
    body: "Get practical alerts around trusted services and saved help flows."
  }
];

export default function NotificationSettingsScreen() {
  const { colors } = useTheme();
  const preferences = useAppStore((state) => state.notificationPreferences);
  const profile = useAppStore((state) => state.profile);
  const setNotificationPreference = useAppStore((state) => state.setNotificationPreference);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const [isRegisteringPush, setIsRegisteringPush] = useState(false);
  const [isDisablingPush, setIsDisablingPush] = useState(false);
  const enabledCount = preferenceCopy.filter((item) => preferences[item.key] !== false).length;
  const apiEnabled = hasConfiguredApi();
  const pushDevicesQuery = useQuery({
    queryKey: ["push-devices"],
    queryFn: listPushDevicesInApi,
    enabled: apiEnabled,
    retry: false
  });
  const storedPushQuery = useQuery<PushRegistrationState | null>({
    queryKey: ["push-registration", profile.id],
    queryFn: () => fetchStoredPushRegistration(profile.id)
  });

  async function updatePreference(key: keyof NotificationPreferences, value: boolean) {
    setNotificationPreference(key, value);
    void refreshDemoQueries();

    if (!apiEnabled) {
      setSyncMessage("Saved on this device. Connect API to sync across sessions.");
      return;
    }

    setSyncMessage("Syncing notification preference...");
    try {
      await updateNotificationPreferenceInApi(key, value);
      setSyncMessage("Notification preference synced.");
    } catch (error) {
      setSyncMessage(error instanceof Error ? `Local change saved. Sync failed: ${error.message}` : "Local change saved. Sync failed.");
    }
  }

  async function enablePushNotifications() {
    setIsRegisteringPush(true);
    setPushMessage("Registering this device...");
    try {
      const registration = await registerForPushNotifications(profile.id);
      setPushMessage(registration.token ? `${registration.message} ${getPushTokenPreview(registration.token)}` : registration.message);
      await pushDevicesQuery.refetch();
      await storedPushQuery.refetch();
    } finally {
      setIsRegisteringPush(false);
    }
  }

  async function disablePushNotifications() {
    if (isDisablingPush) {
      return;
    }

    setIsDisablingPush(true);
    setPushMessage("Removing this device...");
    const token = storedPushQuery.data?.token;
    try {
      if (apiEnabled && token) {
        await removePushDeviceInApi(token);
        await pushDevicesQuery.refetch();
      }
      await clearStoredPushRegistration(profile.id);
      await storedPushQuery.refetch();
      setPushMessage(apiEnabled ? "This device was removed from push delivery." : "Local push registration was cleared on this device.");
    } catch (error) {
      setPushMessage(error instanceof Error ? `Could not remove device: ${error.message}` : "Could not remove this device right now.");
    } finally {
      setIsDisablingPush(false);
    }
  }

  return (
    <Screen title="Notification Settings" subtitle="Choose which KurdLove signals should reach you first.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accentAlt }]}>Inbox focus</Text>
          <Text style={[styles.summary, { color: colors.text }]}>{enabledCount}/{preferenceCopy.length} notification channels enabled</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            These preferences shape which community, people, event, and service updates feel important in your daily KurdLove flow.
          </Text>
          {syncMessage ? (
            <Text style={[styles.syncText, { color: colors.muted }]}>{syncMessage}</Text>
          ) : null}
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accentAlt }]}>Push delivery</Text>
          <Text style={[styles.summary, { color: colors.text }]}>{getPushDeviceSummary(apiEnabled, pushDevicesQuery.data?.length)}</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            {storedPushQuery.data?.token
              ? `This device is registered as ${getPushTokenPreview(storedPushQuery.data.token)}.`
              : "Register this installed app for native push. Web keeps in-app notifications only."}
          </Text>
          {pushMessage ? (
            <Text style={[styles.syncText, { color: colors.muted }]}>{pushMessage}</Text>
          ) : null}
          {pushDevicesQuery.isError ? (
            <Text style={[styles.syncText, { color: colors.muted }]}>Sign in with an API session to load registered push devices.</Text>
          ) : null}
          <ActionPillButton
            label={isRegisteringPush ? "Registering..." : "Enable Push"}
            onPress={() => void enablePushNotifications()}
            disabled={isRegisteringPush || isDisablingPush}
            busy={isRegisteringPush}
            backgroundColor={colors.accent}
            borderColor={colors.accent}
            textColor="#FFFFFF"
          />
          {storedPushQuery.data?.token ? (
            <ActionPillButton
              label={isDisablingPush ? "Removing..." : "Disable Push"}
              onPress={() => void disablePushNotifications()}
              disabled={isRegisteringPush || isDisablingPush}
              busy={isDisablingPush}
              backgroundColor={colors.background}
              borderColor={colors.border}
              textColor={colors.text}
            />
          ) : null}
        </DetailSectionCard>

        {preferenceCopy.map((item) => {
          const isEnabled = preferences[item.key] !== false;

          return (
            <DetailSectionCard key={item.key} backgroundColor={colors.card} borderColor={colors.border}>
              <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
              <Text style={[styles.body, { color: colors.muted }]}>{item.body}</Text>
              <View style={styles.chipRow}>
                <SelectionChip
                  label="Off"
                  selected={!isEnabled}
                  onPress={() => void updatePreference(item.key, false)}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                  selectedBackgroundColor={colors.background}
                  selectedBorderColor={colors.border}
                  textColor={colors.muted}
                  selectedTextColor={colors.text}
                />
                <SelectionChip
                  label="On"
                  selected={isEnabled}
                  onPress={() => void updatePreference(item.key, true)}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                  selectedBackgroundColor={colors.accent}
                  selectedBorderColor={colors.accent}
                  textColor={colors.muted}
                  selectedTextColor="#FFFFFF"
                />
              </View>
            </DetailSectionCard>
          );
        })}
      </ScrollView>
    </Screen>
  );
}

function getPushDeviceSummary(apiEnabled: boolean, deviceCount?: number) {
  if (!apiEnabled) {
    return "API sync not configured";
  }

  if (typeof deviceCount !== "number") {
    return "Checking registered devices";
  }

  return `${deviceCount} registered push ${deviceCount === 1 ? "device" : "devices"}`;
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 14
  },
  kicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  summary: {
    fontSize: 18,
    fontWeight: "700"
  },
  title: {
    fontSize: 16,
    fontWeight: "700"
  },
  body: {
    fontSize: 14,
    lineHeight: 20
  },
  syncText: {
    fontSize: 12,
    lineHeight: 18,
    fontWeight: "700"
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  }
});

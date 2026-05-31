import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { DetailActionBar } from "@/components/common/DetailActionBar";
import { DetailHeroCard } from "@/components/common/DetailHeroCard";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { EmptyState } from "@/components/common/EmptyState";
import { InlineComposerCard } from "@/components/common/InlineComposerCard";
import { LoadingCard } from "@/components/common/LoadingCard";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { fetchServiceDetail } from "@/services/mock-api";
import { useTheme } from "@/hooks/use-theme";

export default function ServiceContactScreen() {
  const { colors } = useTheme();
  const { serviceId } = useLocalSearchParams<{ serviceId?: string }>();
  const [message, setMessage] = useState("");
  const [didSend, setDidSend] = useState(false);
  const serviceQuery = useQuery({
    queryKey: ["service-contact", serviceId],
    queryFn: () => fetchServiceDetail(serviceId!),
    enabled: Boolean(serviceId)
  });
  const service = serviceQuery.data;
  const canSend = message.trim().length >= 3;

  if (!service && serviceQuery.isLoading) {
    return (
      <Screen title="Message Provider" subtitle="Service contact">
        <View style={styles.content}>
          <LoadingCard variant="service" />
        </View>
      </Screen>
    );
  }

  if (!service) {
    return (
      <Screen title="Message Provider" subtitle="Service contact">
        <View style={styles.content}>
          <EmptyState
            title="Service not found"
            description="This conversation could not be started because the service is unavailable."
            actionLabel="Go to Services"
            onAction={() => {
              router.replace("/services");
            }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen title="Message Provider" subtitle={service.name}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailHeroCard
          backgroundColor={colors.card}
          borderColor={colors.border}
          eyebrow={service.category}
          eyebrowColor={colors.accent}
          title={service.name}
          titleColor={colors.text}
          body={service.description}
          bodyColor={colors.muted}
          meta={`${service.city}, ${service.country} - ${service.rating.toFixed(1)} rating`}
          metaColor={colors.text}
          footer={service.verified ? "Verified provider" : undefined}
          footerColor={colors.accent}
        />

        <DetailSectionCard
          backgroundColor={colors.card}
          borderColor={colors.border}
          title="Conversation preview"
          titleColor={colors.text}
          description="Booking and payment are not active yet. Use this message flow to contact the provider inside KurdLove."
          descriptionColor={colors.muted}
        >
          <Text style={[styles.messageBubble, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}>
            Hi, I found your service on KurdLove and would like more information.
          </Text>
        </DetailSectionCard>

        {didSend ? (
          <SuccessStateCard
            title="Message ready"
            description={`Your message to ${service.name} is saved in this conversation flow.`}
          />
        ) : null}

        <InlineComposerCard
          title="Send a message"
          value={message}
          onChangeText={setMessage}
          placeholder="Ask about availability, price, or service details..."
          submitLabel={didSend ? "Message sent" : "Send Message"}
          onSubmit={() => {
            setDidSend(true);
          }}
          disabled={!canSend || didSend}
          backgroundColor={colors.card}
          borderColor={colors.border}
          textColor={colors.text}
          mutedColor={colors.muted}
          accentColor={colors.accent}
        />

        <DetailActionBar
          items={[
            {
              id: "back-to-service",
              label: "Back to Service",
              onPress: () => {
                router.push({ pathname: "/service/[id]", params: { id: service.id } });
              }
            }
          ]}
        />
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
  messageBubble: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 18,
    maxWidth: "92%",
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    lineHeight: 20
  }
});

import { ScrollView, StyleSheet, Text } from "react-native";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { FormField } from "@/components/common/FormField";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { useCreateEvent } from "@/hooks/use-create-event";
import { useTheme } from "@/hooks/use-theme";

export default function CreateEventScreen() {
  const { colors } = useTheme();
  const { canSubmit, city, country, description, didSucceed, isSubmitting, setDescription, setTitle, submitEvent, title } =
    useCreateEvent();

  return (
    <Screen title="Create Event" subtitle="Add a community event for your local Kurdish network.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <FormField
            label="Event title"
            value={title}
            onChangeText={setTitle}
            placeholder="Newroz Festival 2027"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
          />
          <FormField
            label="Description"
            value={description}
            onChangeText={setDescription}
            placeholder="Describe the event, atmosphere, and who it is for."
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            multiline
          />
          <Text style={[styles.meta, { color: colors.muted }]}>This event will appear in {city}, {country} and be prioritized for local discovery.</Text>
        </DetailSectionCard>

        {didSucceed ? (
          <SuccessStateCard
            title="Event published"
            description={`Your event is now being added to the local events flow for ${city}, ${country}.`}
          />
        ) : null}

        <CreateSubmitBar
          label={isSubmitting ? "Publishing..." : "Publish Event"}
          disabled={!canSubmit}
          accentColor={colors.accent}
          borderColor={colors.border}
          onPress={() => {
            void submitEvent();
          }}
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
  meta: {
    fontSize: 13,
    lineHeight: 18
  }
});

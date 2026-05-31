import { ScrollView, StyleSheet, Text } from "react-native";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { FormField } from "@/components/common/FormField";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { useCreateService } from "@/hooks/use-create-service";
import { useTheme } from "@/hooks/use-theme";

export default function CreateServiceScreen() {
  const { colors } = useTheme();
  const { canSubmit, category, city, country, description, didSucceed, isSubmitting, name, setCategory, setDescription, setName, submitService } =
    useCreateService();

  return (
    <Screen title="Create Service" subtitle="Add a trusted service for your local Kurdish community.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <FormField
            label="Business name"
            value={name}
            onChangeText={setName}
            placeholder="Amed Barber Studio"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
          />
          <FormField
            label="Category"
            value={category}
            onChangeText={setCategory}
            placeholder="Barber"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
          />
          <FormField
            label="Description"
            value={description}
            onChangeText={setDescription}
            placeholder="What makes this service useful for the community?"
            textColor={colors.text}
            mutedColor={colors.muted}
            borderColor={colors.border}
            multiline
          />
          <Text style={[styles.meta, { color: colors.muted }]}>This service will show up in {city}, {country} and start as a new local listing.</Text>
        </DetailSectionCard>

        {didSucceed ? (
          <SuccessStateCard
            title="Service published"
            description={`Your service is now being added to local discovery in ${city}, ${country}.`}
          />
        ) : null}

        <CreateSubmitBar
          label={isSubmitting ? "Publishing..." : "Publish Service"}
          disabled={!canSubmit}
          accentColor={colors.accent}
          borderColor={colors.border}
          onPress={() => {
            void submitService();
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

import React, { useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, Platform, Alert, KeyboardAvoidingView,
} from "react-native";
import { router } from "expo-router";
import { ArrowLeft, Camera, ChevronDown, CheckCircle } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";
import { CATEGORIES, ListingCategory } from "@/mocks/marketplace";

type ListingType = "product" | "service";

const CONDITIONS = [
  { key: "ny", label: "Ny" },
  { key: "som_ny", label: "Som ny" },
  { key: "god", label: "God stand" },
  { key: "brukt", label: "Brukt" },
];

function SectionLabel({ label }: { label: string }) {
  const { colors } = useTheme();
  return <Text style={[styles.sectionLabel, { color: colors.foreground }]}>{label}</Text>;
}

function FieldInput({
  label, value, onChangeText, placeholder, multiline, keyboardType,
}: {
  label: string; value: string; onChangeText: (t: string) => void;
  placeholder: string; multiline?: boolean; keyboardType?: "default" | "numeric";
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.fieldWrap}>
      <Text style={[styles.fieldLabel, { color: colors.foreground }]}>{label}</Text>
      <TextInput
        style={[
          styles.input,
          { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border },
          multiline && styles.textarea,
        ]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        multiline={multiline}
        keyboardType={keyboardType ?? "default"}
        textAlignVertical={multiline ? "top" : "center"}
      />
    </View>
  );
}

export default function PostListingScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const [type, setType] = useState<ListingType>("product");
  const [title, setTitle] = useState("");
  const [titleKu, setTitleKu] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [priceNote, setPriceNote] = useState("");
  const [category, setCategory] = useState<ListingCategory | "">("");
  const [condition, setCondition] = useState<string>("");
  const [city, setCity] = useState("");
  const [delivery, setDelivery] = useState(false);
  const [pickup, setPickup] = useState(false);
  const [showCategories, setShowCategories] = useState(false);
  const [showConditions, setShowConditions] = useState(false);

  const paddingTop = Platform.OS === "ios" ? insets.top : insets.top + 8;

  const handleSubmit = () => {
    if (!title.trim()) return Alert.alert("Mangler tittel", "Legg til en tittel for annonsen.");
    if (!price.trim()) return Alert.alert("Mangler pris", "Oppgi en pris.");
    if (!city.trim()) return Alert.alert("Mangler sted", "Oppgi hvilken by du er i.");
    if (!category) return Alert.alert("Mangler kategori", "Velg en kategori.");
    Alert.alert(
      "Annonse publisert! 🎉",
      "Din annonse er nå synlig på KurdMarket.",
      [{ text: "Tilbake til markedet", onPress: () => router.back() }]
    );
  };

  const selectedCategory = CATEGORIES.find((c) => c.key === category);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        {/* Header */}
        <View style={[styles.header, { paddingTop: paddingTop - 24, backgroundColor: colors.background, borderBottomColor: colors.border }]}>
          <TouchableOpacity onPress={() => router.back()} activeOpacity={0.7} style={styles.backBtn}>
            <ArrowLeft size={22} color={colors.foreground} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Legg ut annonse</Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.content, { paddingBottom: 100 }]}>
          {/* Type selector */}
          <SectionLabel label="Type annonse" />
          <View style={[styles.typeRow, { backgroundColor: colors.secondary }]}>
            {(["product", "service"] as ListingType[]).map((t) => (
              <TouchableOpacity
                key={t}
                style={[styles.typeBtn, type === t && { backgroundColor: colors.primary }]}
                onPress={() => setType(t)}
                activeOpacity={0.8}
              >
                <Text style={[styles.typeBtnText, { color: type === t ? "#fff" : colors.mutedForeground }]}>
                  {t === "product" ? "🛍  Produkt" : "🤝  Tjeneste"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Photos */}
          <SectionLabel label="Bilder" />
          <TouchableOpacity style={[styles.photoPlaceholder, { backgroundColor: colors.secondary, borderColor: colors.border }]} activeOpacity={0.8}>
            <Camera size={28} color={colors.mutedForeground} />
            <Text style={[styles.photoLabel, { color: colors.mutedForeground }]}>Trykk for å legge til bilder</Text>
            <Text style={[styles.photoSub, { color: colors.mutedForeground }]}>Maks 5 bilder</Text>
          </TouchableOpacity>

          {/* Tittel */}
          <FieldInput
            label="Tittel"
            value={title}
            onChangeText={setTitle}
            placeholder={type === "product" ? "F.eks. Håndvevd kurdisk teppe" : "F.eks. Bryllupsfotograf – Newroz-spesialist"}
          />
          <FieldInput
            label="Tittel på kurdisk (valgfritt)"
            value={titleKu}
            onChangeText={setTitleKu}
            placeholder="F.eks. Gilim destçêkirî"
          />

          {/* Kategori */}
          <View style={styles.fieldWrap}>
            <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Kategori</Text>
            <TouchableOpacity
              style={[styles.input, styles.selectBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
              onPress={() => setShowCategories((v) => !v)}
              activeOpacity={0.8}
            >
              <Text style={[styles.selectBtnText, { color: selectedCategory ? colors.foreground : colors.mutedForeground }]}>
                {selectedCategory ? `${selectedCategory.emoji} ${selectedCategory.label}` : "Velg kategori"}
              </Text>
              <ChevronDown size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            {showCategories && (
              <View style={[styles.dropdown, { backgroundColor: colors.card, borderColor: colors.border }]}>
                {CATEGORIES.map((cat) => (
                  <TouchableOpacity
                    key={cat.key}
                    style={[styles.dropdownItem, category === cat.key && { backgroundColor: colors.accent + "18" }]}
                    onPress={() => { setCategory(cat.key); setShowCategories(false); }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.dropdownEmoji}>{cat.emoji}</Text>
                    <Text style={[styles.dropdownLabel, { color: colors.foreground }]}>{cat.label}</Text>
                    {category === cat.key && <CheckCircle size={15} color={colors.accent} />}
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>

          {/* Condition – only for products */}
          {type === "product" && (
            <View style={styles.fieldWrap}>
              <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Stand</Text>
              <View style={styles.conditionRow}>
                {CONDITIONS.map((c) => (
                  <TouchableOpacity
                    key={c.key}
                    style={[styles.condChip, { borderColor: colors.border, backgroundColor: condition === c.key ? colors.primary : colors.secondary }]}
                    onPress={() => setCondition(c.key)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.condText, { color: condition === c.key ? "#fff" : colors.foreground }]}>{c.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* Pris */}
          <FieldInput label="Pris" value={price} onChangeText={setPrice} placeholder="F.eks. 1200 kr" keyboardType="default" />
          <FieldInput
            label="Prisnotat (valgfritt)"
            value={priceNote}
            onChangeText={setPriceNote}
            placeholder={type === "service" ? "F.eks. per time" : "F.eks. inkl. frakt"}
          />

          {/* Beskrivelse */}
          <FieldInput
            label="Beskrivelse"
            value={description}
            onChangeText={setDescription}
            placeholder={
              type === "product"
                ? "Beskriv produktet: materiale, størrelse, tilstand, detaljer..."
                : "Beskriv tjenesten: erfaring, hva er inkludert, tilgjengelighet..."
            }
            multiline
          />

          {/* Sted */}
          <FieldInput label="By" value={city} onChangeText={setCity} placeholder="F.eks. Oslo, Berlin, Stockholm" />

          {/* Levering/henting */}
          <SectionLabel label="Frakt og levering" />
          <View style={styles.toggleRow}>
            <TouchableOpacity
              style={[styles.toggleChip, { borderColor: colors.border, backgroundColor: delivery ? colors.success + "20" : colors.secondary }]}
              onPress={() => setDelivery((v) => !v)}
              activeOpacity={0.8}
            >
              <Text style={{ fontSize: 16 }}>🚚</Text>
              <Text style={[styles.toggleLabel, { color: delivery ? colors.success : colors.foreground }]}>Sender med post</Text>
              {delivery && <CheckCircle size={15} color={colors.success} />}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toggleChip, { borderColor: colors.border, backgroundColor: pickup ? colors.info + "20" : colors.secondary }]}
              onPress={() => setPickup((v) => !v)}
              activeOpacity={0.8}
            >
              <Text style={{ fontSize: 16 }}>🏠</Text>
              <Text style={[styles.toggleLabel, { color: pickup ? colors.info : colors.foreground }]}>Hentes hos meg</Text>
              {pickup && <CheckCircle size={15} color={colors.info} />}
            </TouchableOpacity>
          </View>

          {/* Safety notice */}
          <View style={[styles.notice, { backgroundColor: colors.accent + "14", borderColor: colors.accent + "30" }]}>
            <Text style={[styles.noticeText, { color: colors.textSecondary }]}>
              🛡  Aldri del personlig informasjon som bankdetaljer eller passord. KurdLove er ansvarlig for en trygg markedsplass.
            </Text>
          </View>
        </ScrollView>

        {/* Submit button */}
        <View style={[styles.footer, { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: insets.bottom + 8 }]}>
          <TouchableOpacity style={[styles.submitBtn, { backgroundColor: colors.primary }]} onPress={handleSubmit} activeOpacity={0.88}>
            <Text style={styles.submitText}>Publiser annonse</Text>
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  backBtn: { width: 40, height: 40, justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700" as const },
  content: { paddingHorizontal: 16, paddingTop: 16, gap: 0 },
  sectionLabel: { fontSize: 15, fontWeight: "700" as const, marginBottom: 10, marginTop: 14 },
  typeRow: { flexDirection: "row", borderRadius: 14, padding: 3, marginBottom: 4 },
  typeBtn: { flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: "center" },
  typeBtnText: { fontSize: 14, fontWeight: "600" as const },
  photoPlaceholder: { borderRadius: 14, borderWidth: 1.5, borderStyle: "dashed" as const, height: 120, alignItems: "center", justifyContent: "center", gap: 6, marginBottom: 4 },
  photoLabel: { fontSize: 14, fontWeight: "600" as const },
  photoSub: { fontSize: 12 },
  fieldWrap: { marginBottom: 12 },
  fieldLabel: { fontSize: 13, fontWeight: "600" as const, marginBottom: 7 },
  input: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 14, borderWidth: 1 },
  textarea: { minHeight: 100 },
  selectBtn: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  selectBtnText: { fontSize: 14 },
  dropdown: { borderRadius: 12, borderWidth: 1, marginTop: 4, overflow: "hidden" },
  dropdownItem: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 11, gap: 10 },
  dropdownEmoji: { fontSize: 16 },
  dropdownLabel: { flex: 1, fontSize: 14 },
  conditionRow: { flexDirection: "row", flexWrap: "wrap" as const, gap: 8 },
  condChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
  condText: { fontSize: 13, fontWeight: "600" as const },
  toggleRow: { flexDirection: "row", gap: 10, marginBottom: 4 },
  toggleChip: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 12, borderWidth: 1 },
  toggleLabel: { flex: 1, fontSize: 13, fontWeight: "600" as const },
  notice: { borderRadius: 12, borderWidth: 1, padding: 12, marginTop: 10 },
  noticeText: { fontSize: 13, lineHeight: 19 },
  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  submitBtn: { paddingVertical: 15, borderRadius: 22, alignItems: "center" },
  submitText: { color: "#fff", fontSize: 16, fontWeight: "700" as const },
});

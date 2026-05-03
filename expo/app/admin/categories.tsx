import React, { useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, Alert, Modal,
} from "react-native";
import { Stack, router } from "expo-router";
import {
  ArrowLeft, Plus, Trash2, Edit3, ChevronRight, ChevronDown,
  Languages, CheckCircle, X,
} from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { ALL_OPTION_CATEGORIES, OptionCategory, ProfileOption } from "@/constants/profileOptions";

export default function CategoryManagerScreen() {
  const { colors } = useTheme();
  const { isSuperAdmin } = useAppAccess();
  const [categories, setCategories] = useState<OptionCategory[]>(ALL_OPTION_CATEGORIES);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editModal, setEditModal] = useState<{
    visible: boolean;
    categoryId: string;
    option: ProfileOption | null;
    isNew: boolean;
  }>({ visible: false, categoryId: "", option: null, isNew: false });
  const [editValue, setEditValue] = useState("");
  const [editLabel, setEditLabel] = useState("");
  const [editEmoji, setEditEmoji] = useState("");

  if (!isSuperAdmin) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background, justifyContent: "center", alignItems: "center" }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Text style={[styles.lockedTitle, { color: colors.foreground }]}>Super admin only</Text>
        <Text style={[styles.lockedSub, { color: colors.mutedForeground }]}>You need super_admin role to manage categories.</Text>
        <TouchableOpacity onPress={() => router.back()} style={[styles.backLinkBtn, { backgroundColor: colors.primary }]}>
          <Text style={[styles.backLinkText]}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const openAdd = (categoryId: string) => {
    setEditValue("");
    setEditLabel("");
    setEditEmoji("");
    setEditModal({ visible: true, categoryId, option: null, isNew: true });
  };

  const openEdit = (categoryId: string, option: ProfileOption) => {
    setEditValue(option.value);
    setEditLabel(option.label);
    setEditEmoji(option.emoji ?? "");
    setEditModal({ visible: true, categoryId, option, isNew: false });
  };

  const handleDelete = (categoryId: string, optionValue: string) => {
    Alert.alert("Remove option", "Are you sure you want to remove this option?", [
      {
        text: "Remove", style: "destructive", onPress: () => {
          setCategories((prev) =>
            prev.map((cat) =>
              cat.id === categoryId
                ? { ...cat, options: cat.options.filter((o) => o.value !== optionValue) }
                : cat
            )
          );
        },
      },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const handleSave = () => {
    if (!editLabel.trim()) {
      Alert.alert("Missing label", "Please enter a label for this option.");
      return;
    }
    const value = editValue.trim() || editLabel.trim().toLowerCase().replace(/\s+/g, "_");
    const newOption: ProfileOption = { value, label: editLabel.trim(), emoji: editEmoji.trim() || undefined };

    setCategories((prev) =>
      prev.map((cat) => {
        if (cat.id !== editModal.categoryId) return cat;
        if (editModal.isNew) {
          return { ...cat, options: [...cat.options, newOption] };
        }
        return {
          ...cat,
          options: cat.options.map((o) =>
            o.value === editModal.option?.value ? newOption : o
          ),
        };
      })
    );
    setEditModal({ visible: false, categoryId: "", option: null, isNew: false });
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={[styles.header, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} activeOpacity={0.7}>
          <ArrowLeft size={22} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>Category Manager</Text>
          <Text style={[styles.headerSub, { color: colors.mutedForeground }]}>Super Admin</Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <View style={[styles.infoBanner, { backgroundColor: colors.primary + "18", borderColor: colors.primary + "33" }]}>
          <Languages size={16} color={colors.primary} />
          <Text style={[styles.infoText, { color: colors.primary }]}>
            Changes apply to all users' profile options. Multi-language support coming soon.
          </Text>
        </View>

        {categories.map((cat) => {
          const isExpanded = expandedId === cat.id;
          return (
            <View key={cat.id} style={[styles.categoryCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <TouchableOpacity
                style={styles.categoryHeader}
                onPress={() => setExpandedId(isExpanded ? null : cat.id)}
                activeOpacity={0.8}
              >
                <View style={styles.categoryInfo}>
                  <Text style={[styles.categoryName, { color: colors.foreground }]}>{cat.name}</Text>
                  <Text style={[styles.categoryDesc, { color: colors.mutedForeground }]}>
                    {cat.options.length} options · {cat.multiSelect ? "Multi-select" : "Single-select"}
                  </Text>
                </View>
                {isExpanded ? (
                  <ChevronDown size={18} color={colors.mutedForeground} />
                ) : (
                  <ChevronRight size={18} color={colors.mutedForeground} />
                )}
              </TouchableOpacity>

              {isExpanded && (
                <View style={styles.optionsList}>
                  <View style={[styles.optionsDivider, { backgroundColor: colors.border }]} />
                  {cat.options.map((opt) => (
                    <View key={opt.value} style={[styles.optionRow, { borderBottomColor: colors.border }]}>
                      <Text style={styles.optionEmoji}>{opt.emoji ?? "•"}</Text>
                      <View style={styles.optionInfo}>
                        <Text style={[styles.optionLabel, { color: colors.foreground }]}>{opt.label}</Text>
                        <Text style={[styles.optionValue, { color: colors.mutedForeground }]}>key: {opt.value}</Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.iconBtn, { backgroundColor: colors.secondary }]}
                        onPress={() => openEdit(cat.id, opt)}
                        activeOpacity={0.7}
                      >
                        <Edit3 size={14} color={colors.foreground} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.iconBtn, { backgroundColor: colors.destructive + "18" }]}
                        onPress={() => handleDelete(cat.id, opt.value)}
                        activeOpacity={0.7}
                      >
                        <Trash2 size={14} color={colors.destructive} />
                      </TouchableOpacity>
                    </View>
                  ))}

                  <TouchableOpacity
                    style={[styles.addOptionBtn, { borderColor: colors.primary }]}
                    onPress={() => openAdd(cat.id)}
                    activeOpacity={0.8}
                  >
                    <Plus size={14} color={colors.primary} />
                    <Text style={[styles.addOptionText, { color: colors.primary }]}>Add option</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        })}

        <View style={[styles.footerNote, { backgroundColor: colors.secondary }]}>
          <Text style={[styles.footerNoteText, { color: colors.mutedForeground }]}>
            🌐 Multi-language option labels (Kurdish, Arabic, Norwegian, etc.) will be manageable here in a future update.
          </Text>
        </View>
      </ScrollView>

      {/* Edit / Add Modal */}
      <Modal
        visible={editModal.visible}
        transparent
        animationType="fade"
        onRequestClose={() => setEditModal((m) => ({ ...m, visible: false }))}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                {editModal.isNew ? "Add option" : "Edit option"}
              </Text>
              <TouchableOpacity onPress={() => setEditModal((m) => ({ ...m, visible: false }))} activeOpacity={0.7}>
                <X size={20} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalLabel, { color: colors.mutedForeground }]}>Emoji (optional)</Text>
            <TextInput
              style={[styles.modalInput, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
              value={editEmoji}
              onChangeText={setEditEmoji}
              placeholder="e.g. 💼"
              placeholderTextColor={colors.mutedForeground}
            />

            <Text style={[styles.modalLabel, { color: colors.mutedForeground }]}>Label (English)</Text>
            <TextInput
              style={[styles.modalInput, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
              value={editLabel}
              onChangeText={setEditLabel}
              placeholder="e.g. Software Developer"
              placeholderTextColor={colors.mutedForeground}
            />

            <Text style={[styles.modalLabel, { color: colors.mutedForeground }]}>Value key (auto-generated if empty)</Text>
            <TextInput
              style={[styles.modalInput, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
              value={editValue}
              onChangeText={setEditValue}
              placeholder="e.g. software_developer"
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
            />

            <TouchableOpacity
              style={[styles.modalSaveBtn, { backgroundColor: colors.primary }]}
              onPress={handleSave}
              activeOpacity={0.88}
            >
              <CheckCircle size={16} color="#fff" />
              <Text style={styles.modalSaveText}>{editModal.isNew ? "Add option" : "Save changes"}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row", alignItems: "center", paddingHorizontal: 14,
    paddingTop: 56, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 40, height: 40, justifyContent: "center" },
  headerCenter: { flex: 1, alignItems: "center" },
  headerTitle: { fontSize: 17, fontWeight: "700" as const },
  headerSub: { fontSize: 11, marginTop: 1 },
  content: { padding: 16, gap: 10, paddingBottom: 40 },
  infoBanner: {
    flexDirection: "row", alignItems: "flex-start", gap: 10,
    borderRadius: 14, borderWidth: 1, padding: 12, marginBottom: 6,
  },
  infoText: { flex: 1, fontSize: 13, lineHeight: 19 },
  categoryCard: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  categoryHeader: { flexDirection: "row", alignItems: "center", padding: 14, gap: 12 },
  categoryInfo: { flex: 1 },
  categoryName: { fontSize: 15, fontWeight: "700" as const, marginBottom: 2 },
  categoryDesc: { fontSize: 12 },
  optionsList: { paddingHorizontal: 14, paddingBottom: 12 },
  optionsDivider: { height: StyleSheet.hairlineWidth, marginBottom: 10 },
  optionRow: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  optionEmoji: { fontSize: 18, width: 26, textAlign: "center" },
  optionInfo: { flex: 1 },
  optionLabel: { fontSize: 14, fontWeight: "600" as const },
  optionValue: { fontSize: 11, marginTop: 1 },
  iconBtn: { width: 30, height: 30, borderRadius: 8, justifyContent: "center", alignItems: "center" },
  addOptionBtn: {
    flexDirection: "row", alignItems: "center", gap: 6,
    marginTop: 10, paddingVertical: 9, paddingHorizontal: 14,
    borderRadius: 12, borderWidth: 1, borderStyle: "dashed" as const,
    alignSelf: "flex-start",
  },
  addOptionText: { fontSize: 13, fontWeight: "600" as const },
  footerNote: { borderRadius: 14, padding: 14, marginTop: 6 },
  footerNoteText: { fontSize: 13, lineHeight: 20 },
  lockedTitle: { fontSize: 20, fontWeight: "700" as const, marginBottom: 8 },
  lockedSub: { fontSize: 14, textAlign: "center", marginHorizontal: 32, marginBottom: 20 },
  backLinkBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 20 },
  backLinkText: { color: "#fff", fontSize: 15, fontWeight: "700" as const },
  modalBackdrop: {
    flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", alignItems: "center", padding: 24,
  },
  modalCard: { width: "100%", borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, padding: 20 },
  modalHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
  modalTitle: { fontSize: 17, fontWeight: "700" as const },
  modalLabel: { fontSize: 12, fontWeight: "600" as const, marginBottom: 6, textTransform: "uppercase" as const, letterSpacing: 0.5 },
  modalInput: {
    borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11,
    fontSize: 14, borderWidth: 1, marginBottom: 14,
  },
  modalSaveBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 8, paddingVertical: 14, borderRadius: 16, marginTop: 4,
  },
  modalSaveText: { color: "#fff", fontSize: 15, fontWeight: "700" as const },
});

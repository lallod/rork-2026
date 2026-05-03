import { router } from "expo-router";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { Image } from "expo-image";

const items = [
  { id: "m1", title: "Handmade Kurdish rug", price: "$120", image: "https://images.unsplash.com/photo-1541123356219-284ebe98ae3b?w=800&h=600&fit=crop" },
  { id: "m2", title: "Ceramic tea set", price: "$38", image: "https://images.unsplash.com/photo-1517705008128-361805f42e86?w=800&h=600&fit=crop" },
  { id: "m3", title: "Vintage camera bag", price: "$55", image: "https://images.unsplash.com/photo-1512436991641-6745cdb1723f?w=800&h=600&fit=crop" },
];

export default function MarketplaceScreen() {
  const { colors } = useTheme();
  return (
    <ScrollView style={[styles.screen, { backgroundColor: colors.background }]} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {items.map((item) => (
        <TouchableOpacity key={item.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.8} onPress={() => router.push({ pathname: "/user-profile", params: { userId: "2", source: "feed" } })}>
          <Image source={{ uri: item.image }} style={styles.image} contentFit="cover" />
          <View style={styles.body}>
            <Text style={[styles.title, { color: colors.foreground }]}>{item.title}</Text>
            <Text style={[styles.price, { color: colors.mutedForeground }]}>{item.price}</Text>
          </View>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 12 },
  card: { borderRadius: 18, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth },
  image: { width: "100%", height: 180 },
  body: { padding: 14 },
  title: { fontSize: 15, fontWeight: "700" as const },
  price: { fontSize: 13, marginTop: 4 },
});
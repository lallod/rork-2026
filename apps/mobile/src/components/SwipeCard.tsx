import { View, Text, Pressable, StyleSheet } from "react-native";

type SwipeCardProps = {
  name: string;
  age: number;
  city: string;
  origin: string;
  bio: string;
  badges: string[];
  onPass?: () => void;
  onLike?: () => void;
};

export function SwipeCard({ name, age, city, origin, bio, badges, onPass, onLike }: SwipeCardProps) {
  return (
    <View style={styles.card}>
      <Text style={styles.name}>{name}, {age}</Text>
      <Text style={styles.location}>{city} - {origin}</Text>
      <Text style={styles.bio}>{bio}</Text>
      <View style={styles.badges}>
        {badges.map((badge) => (
          <View key={badge} style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ))}
      </View>
      <View style={styles.actions}>
        <Pressable
          accessibilityLabel={`Pass on ${name}`}
          accessibilityRole="button"
          accessibilityState={{ disabled: !onPass }}
          disabled={!onPass}
          onPress={onPass}
          style={[styles.secondaryButton, !onPass && styles.disabledButton]}
          testID="swipe-card-pass"
        >
          <Text style={styles.secondaryLabel}>Pass</Text>
        </Pressable>
        <Pressable
          accessibilityLabel={`Like ${name}`}
          accessibilityRole="button"
          accessibilityState={{ disabled: !onLike }}
          disabled={!onLike}
          onPress={onLike}
          style={[styles.primaryButton, !onLike && styles.disabledButton]}
          testID="swipe-card-like"
        >
          <Text style={styles.primaryLabel}>Like</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "rgba(255,248,240,0.8)",
    borderRadius: 28,
    padding: 20,
    gap: 10
  },
  name: {
    fontSize: 26,
    fontWeight: "700",
    color: "#13212E"
  },
  location: {
    color: "#4D5B67"
  },
  bio: {
    fontSize: 15,
    lineHeight: 22,
    color: "#20313D"
  },
  badges: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  badge: {
    backgroundColor: "#F0E0CC",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6
  },
  badgeText: {
    color: "#7B452F",
    fontWeight: "600"
  },
  actions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 8
  },
  secondaryButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#DCCCB8"
  },
  primaryButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#B95B3C"
  },
  disabledButton: {
    opacity: 0.45
  },
  secondaryLabel: {
    color: "#20313D",
    fontWeight: "700"
  },
  primaryLabel: {
    color: "#FFF8F0",
    fontWeight: "700"
  }
});

import { Image, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useThemeV2 } from "@/hooks/use-theme-v2";

type StoryRingAvatarProps = {
  image: string;
  label: string;
  active?: boolean;
};

export function StoryRingAvatar({ image, label, active = true }: StoryRingAvatarProps) {
  const { colors, gradients } = useThemeV2();

  return (
    <View style={styles.wrap}>
      <LinearGradient
        colors={active ? gradients.matchGlow : ["rgba(255,255,255,0.14)", "rgba(255,255,255,0.04)"]}
        style={styles.ring}
      >
        <View style={[styles.innerRing, { backgroundColor: colors.background }]}>
          <Image source={{ uri: image }} style={styles.avatar} />
        </View>
      </LinearGradient>
      <Text style={[styles.label, { color: colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: 76,
    alignItems: "center",
    gap: 8
  },
  ring: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    padding: 2
  },
  innerRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center"
  },
  avatar: {
    width: 62,
    height: 62,
    borderRadius: 31
  },
  label: {
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center"
  }
});

import { View, Text, StyleSheet } from "react-native";

type FeedCardProps = {
  author: string;
  role: string;
  body: string;
  stats: string;
};

export function FeedCard({ author, role, body, stats }: FeedCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.author}>{author}</Text>
        <Text style={styles.role}>{role}</Text>
      </View>
      <Text style={styles.body}>{body}</Text>
      <Text style={styles.stats}>{stats}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 18,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.52)",
    gap: 10
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12
  },
  author: {
    fontWeight: "700",
    color: "#14202B"
  },
  role: {
    color: "#60707E"
  },
  body: {
    color: "#22323E",
    lineHeight: 21
  },
  stats: {
    color: "#60707E"
  }
});

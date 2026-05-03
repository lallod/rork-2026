import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Dimensions,
} from "react-native";
import { X, Send, Heart, MessageCircle, ChevronDown } from "lucide-react-native";
import { Image } from "expo-image";
import { useTheme } from "@/contexts/ThemeContext";
import { mockModerationQueue } from "@/mocks/moderation";

type CommentReply = {
  id: string;
  userName: string;
  userAvatar: string;
  text: string;
  timeAgo: string;
  likes: number;
};

type Comment = {
  id: string;
  postId: string;
  userId: string;
  userName: string;
  userAvatar: string;
  text: string;
  timeAgo: string;
  likes: number;
  replies: CommentReply[];
};

const SCREEN_HEIGHT = Dimensions.get("window").height;

const mockComments: Comment[] = mockModerationQueue.map((item, index) => ({
  id: item.id,
  postId: `post-${(index % 4) + 1}`,
  userId: `user-${index + 1}`,
  userName: item.reportedBy,
  userAvatar: `https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop&sig=${index + 1}`,
  text: item.reason,
  timeAgo: item.reportedAt,
  likes: index + 1,
  replies: [],
}));

interface CommentsSheetProps {
  visible: boolean;
  onClose: () => void;
  postId: string;
}

export default React.memo(function CommentsSheet({ visible, onClose, postId }: CommentsSheetProps) {
  const { colors } = useTheme();
  const [inputText, setInputText] = useState("");
  const [comments, setComments] = useState<Comment[]>(mockComments);
  const [showRepliesFor, setShowRepliesFor] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) setInputText("");
  }, [visible]);

  const postComments = useMemo(() => comments.filter((comment) => comment.postId === postId), [comments, postId]);

  const handleSend = () => {
    const text = inputText.trim();
    if (!text) return;
    setComments((current) => [
      {
        id: `new-${Date.now()}`,
        postId,
        userId: "me",
        userName: "You",
        userAvatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&h=200&fit=crop",
        text,
        timeAgo: "now",
        likes: 0,
        replies: [],
      },
      ...current,
    ]);
    setInputText("");
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, { backgroundColor: "rgba(0,0,0,0.45)" }]}>
        <TouchableOpacity style={styles.overlayBg} activeOpacity={1} onPress={onClose} />
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={[styles.sheet, { backgroundColor: colors.background }]}>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
            <Text style={[styles.sheetTitle, { color: colors.foreground }]}>Comments</Text>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.7}>
              <X size={18} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          <FlatList
            data={postComments}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.commentsList}
            renderItem={({ item }) => (
              <View>
                <View style={styles.commentItem}>
                  <Image source={{ uri: item.userAvatar }} style={styles.commentAvatar} contentFit="cover" />
                  <View style={styles.commentContent}>
                    <View style={[styles.commentBubble, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}> 
                      <Text style={[styles.commentUser, { color: colors.foreground }]}>{item.userName}</Text>
                      <Text style={[styles.commentText, { color: colors.foreground }]}>{item.text}</Text>
                    </View>
                    <View style={styles.commentActions}>
                      <Text style={[styles.commentTime, { color: colors.mutedForeground }]}>{item.timeAgo}</Text>
                      <View style={styles.commentLikeRow}>
                        <Heart size={12} color={colors.mutedForeground} />
                        <Text style={[styles.commentLikeCount, { color: colors.mutedForeground }]}>{item.likes}</Text>
                      </View>
                      <TouchableOpacity activeOpacity={0.7}>
                        <Text style={[styles.commentReplyBtn, { color: colors.primary }]}>Reply</Text>
                      </TouchableOpacity>
                    </View>
                    {item.replies.length > 0 && (
                      <TouchableOpacity style={styles.viewRepliesBtn} activeOpacity={0.7} onPress={() => setShowRepliesFor((current) => (current === item.id ? null : item.id))}>
                        <ChevronDown size={12} color={colors.primary} />
                        <Text style={[styles.viewRepliesText, { color: colors.primary }]}>{showRepliesFor === item.id ? "Hide replies" : `View ${item.replies.length} replies`}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>
            )}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <MessageCircle size={34} color={colors.mutedForeground} />
                <Text style={[styles.emptyText, { color: colors.foreground }]}>No comments yet</Text>
                <Text style={[styles.emptySubtext, { color: colors.mutedForeground }]}>Be the first to say something kind.</Text>
              </View>
            }
          />

          <View style={[styles.inputSection, { borderTopColor: colors.border }]}> 
            <View style={styles.inputRow}>
              <TextInput
                value={inputText}
                onChangeText={setInputText}
                placeholder="Write a comment..."
                placeholderTextColor={colors.mutedForeground}
                style={[styles.textInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.cardBorder }]}
                multiline
                maxLength={500}
              />
              <TouchableOpacity
                style={[styles.sendBtn, { backgroundColor: inputText.trim() ? colors.primary : colors.card }]}
                onPress={handleSend}
                activeOpacity={0.7}
                disabled={!inputText.trim()}
              >
                <Send size={16} color={inputText.trim() ? colors.primaryButtonText : colors.mutedForeground} />
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  overlayBg: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: SCREEN_HEIGHT * 0.75, minHeight: SCREEN_HEIGHT * 0.5 },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: "center", marginTop: 10, marginBottom: 8 },
  sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  sheetTitle: { fontSize: 17, fontWeight: "700" as const },
  closeBtn: { width: 32, height: 32, borderRadius: 16, justifyContent: "center", alignItems: "center" },
  commentsList: { paddingHorizontal: 16, paddingVertical: 12 },
  commentItem: { flexDirection: "row", marginBottom: 16 },
  commentAvatar: { width: 36, height: 36, borderRadius: 18, marginRight: 10 },
  commentContent: { flex: 1 },
  commentBubble: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, borderWidth: StyleSheet.hairlineWidth },
  commentUser: { fontSize: 13, fontWeight: "700" as const, marginBottom: 3 },
  commentText: { fontSize: 13, lineHeight: 19 },
  commentActions: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 6, paddingLeft: 4 },
  commentTime: { fontSize: 11 },
  commentLikeRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  commentLikeCount: { fontSize: 11, fontWeight: "600" as const },
  commentReplyBtn: { fontSize: 11, fontWeight: "600" as const },
  viewRepliesBtn: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 8, paddingLeft: 4 },
  viewRepliesText: { fontSize: 12, fontWeight: "600" as const },
  emptyState: { alignItems: "center", paddingTop: 40 },
  emptyText: { fontSize: 16, fontWeight: "600" as const },
  emptySubtext: { fontSize: 13, marginTop: 4 },
  inputSection: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 10, paddingBottom: 30 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  textInput: { flex: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, maxHeight: 80, borderWidth: StyleSheet.hairlineWidth },
  sendBtn: { width: 38, height: 38, borderRadius: 19, justifyContent: "center", alignItems: "center" },
});
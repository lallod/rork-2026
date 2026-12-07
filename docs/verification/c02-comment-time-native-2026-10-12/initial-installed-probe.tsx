import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C02CommentItem, c02FormatCommentTime } from '@/components/CommentsSheet';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTheme } from '@/contexts/ThemeContext';

const groups = [[1, 2, 59], [60, 119, 120], [1439, 1440, 2880]];
const noop = () => {};
const createComments = (group: number) => groups[group].map(minutes => ({
  id: `c02-${minutes}`, userId: 'c02-fictional', userName: `Case ${minutes}`,
  userAvatar: '', text: 'Fictional comment',
  timeAgo: c02FormatCommentTime(new Date(Date.now() - (minutes * 60000 + 15000)).toISOString()),
  likes: 0, liked: false, replies: [],
}));

export default function C02CommentTimeProbe() {
  const { language, setLanguage, isRTL } = useLanguage();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [group, setGroup] = useState(0);
  const [comments, setComments] = useState(() => createComments(0));
  const advance = () => {
    const next = (group + 1) % groups.length;
    setGroup(next);
    setComments(createComments(next));
  };
  return <View testID="c02-comment-time-probe" style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }}>
    <Stack.Screen options={{ headerShown: false }} />
    <Text testID="c02-probe-state" style={{ color: colors.foreground, margin: 12 }}>{`C02 | ${language} | ${isRTL ? 'RTL' : 'LTR'} | group ${group}`}</Text>
    <Text style={{ color: colors.foreground, marginHorizontal: 12 }}>Local diagnostic only. Fictional comments. No account required.</Text>
    <View style={{ flexDirection: 'row', gap: 8, padding: 12 }}>
      <Pressable testID="c02-language" onPress={() => void setLanguage(language === 'en' ? 'ckb' : 'en')} style={{ padding: 12, backgroundColor: colors.secondary }}>
        <Text style={{ color: colors.foreground }}>EN / CKB</Text>
      </Pressable>
      <Pressable testID="c02-group" onPress={advance} style={{ padding: 12, backgroundColor: colors.secondary }}>
        <Text style={{ color: colors.foreground }}>Next cases</Text>
      </Pressable>
    </View>
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      {comments.map(comment => <View key={comment.id} testID={comment.id} style={{ marginBottom: 16 }}>
        <C02CommentItem comment={comment} postId="local-post-c02-probe" usesLiveDeletion={false} isReadOnly isReplyDisabled isLikeReadBlocked onReply={noop} onOpenActions={noop} />
      </View>)}
    </ScrollView>
  </View>;
}

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '@/contexts/ThemeContext';
import { useAuth } from '@/contexts/AuthContext';
import { Lock } from 'lucide-react-native';

interface AuthGateProps {
  children: React.ReactNode;
  message?: string;
}

export default function AuthGate({ children, message = 'Sign in to continue' }: AuthGateProps) {
  const { sessionStatus } = useAuth();
  const { colors } = useTheme();

  if (sessionStatus === 'loading') {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]} />
    );
  }

  if (sessionStatus === 'guest') {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={[styles.iconWrap, { backgroundColor: colors.primary + '18' }]}>
            <Lock size={28} color={colors.primary} />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>{message}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            Create a free account or sign in to access this feature.
          </Text>
          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.primary }]}
            activeOpacity={0.8}
            onPress={() => router.push('/signup')}
          >
            <Text style={[styles.buttonText, { color: colors.primaryButtonText }]}>Create account</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.secondaryButton, { borderColor: colors.border }]}
            activeOpacity={0.8}
            onPress={() => router.push('/login')}
          >
            <Text style={[styles.secondaryText, { color: colors.foreground }]}>Sign in</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 24,
    borderWidth: 1,
    padding: 28,
    gap: 12,
    alignItems: 'center',
  },
  iconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: { fontSize: 20, fontWeight: '700' as const, textAlign: 'center' },
  subtitle: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 4 },
  button: {
    width: '100%',
    borderRadius: 16,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4,
  },
  buttonText: { fontSize: 15, fontWeight: '700' as const },
  secondaryButton: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryText: { fontSize: 15, fontWeight: '600' as const },
});

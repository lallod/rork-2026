import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator, Alert,
} from 'react-native';
import { Stack, router } from 'expo-router';
import { useTheme } from '@/contexts/ThemeContext';
import { useAuth } from '@/contexts/AuthContext';
import { ChevronLeft } from 'lucide-react-native';

function GoogleIcon() {
  return (
    <Text style={{ fontSize: 18 }}>G</Text>
  );
}

function MicrosoftIcon() {
  return (
    <Text style={{ fontSize: 16 }}>⊞</Text>
  );
}

function PhoneIcon() {
  return (
    <Text style={{ fontSize: 16 }}>📱</Text>
  );
}

const SOCIAL_OPTIONS = [
  {
    id: 'google',
    label: 'Continue with Google',
    icon: GoogleIcon,
    bg: '#fff',
    border: '#dadce0',
    text: '#3c4043',
    iconBg: 'transparent',
    comingSoon: true,
  },
  {
    id: 'microsoft',
    label: 'Continue with Microsoft',
    icon: MicrosoftIcon,
    bg: '#fff',
    border: '#8c8c8c',
    text: '#3c4043',
    iconBg: 'transparent',
    comingSoon: true,
  },
  {
    id: 'phone',
    label: 'Continue with phone',
    icon: PhoneIcon,
    bg: undefined,
    border: undefined,
    text: undefined,
    iconBg: 'transparent',
    comingSoon: false,
  },
];

export default function LoginScreen() {
  const { colors } = useTheme();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSignIn = useCallback(async () => {
    setError(null);
    setLoading(true);
    const result = await signIn(email, password);
    setLoading(false);
    if (!result.ok) {
      setError(result.error ?? 'Sign in failed.');
      return;
    }
    router.replace('/(tabs)/profile');
  }, [email, password, signIn]);

  const handleSocial = (id: string, comingSoon: boolean) => {
    if (comingSoon) {
      Alert.alert('Coming soon', 'This login method will be available soon. Use email or phone for now.');
      return;
    }
    if (id === 'phone') {
      router.push('/phone-login');
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <TouchableOpacity
          style={styles.back}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}
        >
          <ChevronLeft size={22} color={colors.foreground} />
          <Text style={[styles.backText, { color: colors.foreground }]}>Back</Text>
        </TouchableOpacity>

        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.foreground }]}>Welcome back</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            Sign in to your KurdLove account
          </Text>
        </View>

        {/* Social login options */}
        <View style={styles.socialColumn}>
          {SOCIAL_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const isPhone = opt.id === 'phone';
            return (
              <TouchableOpacity
                key={opt.id}
                style={[
                  styles.socialBtn,
                  {
                    backgroundColor: isPhone ? colors.primary : (opt.bg ?? colors.secondary),
                    borderColor: isPhone ? colors.primary : (opt.border ?? colors.border),
                  },
                ]}
                activeOpacity={0.8}
                onPress={() => handleSocial(opt.id, opt.comingSoon)}
              >
                <View style={styles.socialIconWrap}>
                  <Icon />
                </View>
                <Text style={[styles.socialBtnText, { color: isPhone ? '#fff' : (opt.text ?? colors.foreground) }]}>
                  {opt.label}
                </Text>
                {opt.comingSoon && (
                  <View style={[styles.soonBadge, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                    <Text style={[styles.soonText, { color: colors.mutedForeground }]}>Soon</Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Divider */}
        <View style={styles.dividerRow}>
          <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
          <Text style={[styles.dividerText, { color: colors.mutedForeground }]}>or sign in with email</Text>
          <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>Email</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, borderColor: colors.border, color: colors.foreground }]}
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            returnKeyType="next"
          />

          <Text style={[styles.label, { color: colors.mutedForeground }]}>Password</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, borderColor: colors.border, color: colors.foreground }]}
            value={password}
            onChangeText={setPassword}
            placeholder="••••••"
            placeholderTextColor={colors.mutedForeground}
            secureTextEntry
            autoComplete="password"
            returnKeyType="done"
            onSubmitEditing={handleSignIn}
          />

          {error ? (
            <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>
          ) : null}

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.primary }, loading && styles.buttonDisabled]}
            activeOpacity={0.8}
            onPress={handleSignIn}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={[styles.buttonText]}>Sign in</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.footer}>
          <Text style={[styles.footerText, { color: colors.mutedForeground }]}>
            Don't have an account?{' '}
          </Text>
          <TouchableOpacity onPress={() => router.replace('/signup')}>
            <Text style={[styles.link, { color: colors.primary }]}>Create one</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { flexGrow: 1, padding: 24, paddingTop: 56, gap: 16 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  backText: { fontSize: 15, fontWeight: '500' as const },
  header: { gap: 6, marginBottom: 4 },
  title: { fontSize: 28, fontWeight: '800' as const },
  subtitle: { fontSize: 15, lineHeight: 21 },
  socialColumn: { gap: 10 },
  socialBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 14, borderWidth: 1.5,
    paddingHorizontal: 16, paddingVertical: 13,
  },
  socialIconWrap: { width: 24, alignItems: 'center' },
  socialBtnText: { flex: 1, fontSize: 15, fontWeight: '600' as const },
  soonBadge: {
    borderRadius: 8, borderWidth: 1,
    paddingHorizontal: 7, paddingVertical: 2,
  },
  soonText: { fontSize: 11, fontWeight: '600' as const },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dividerLine: { flex: 1, height: 1 },
  dividerText: { fontSize: 12, fontWeight: '500' as const },
  card: { borderRadius: 20, borderWidth: 1, padding: 20, gap: 8 },
  label: { fontSize: 13, fontWeight: '600' as const, marginTop: 4 },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  error: { fontSize: 13, fontWeight: '500' as const, marginTop: 2 },
  button: {
    marginTop: 8,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { fontSize: 15, fontWeight: '700' as const, color: '#fff' },
  footer: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap' },
  footerText: { fontSize: 14 },
  link: { fontSize: 14, fontWeight: '700' as const },
});

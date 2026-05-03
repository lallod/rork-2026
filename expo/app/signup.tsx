import React, { useMemo, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator, Alert,
} from 'react-native';
import { Stack, router } from 'expo-router';
import { useTheme } from '@/contexts/ThemeContext';
import { useAuth } from '@/contexts/AuthContext';
import { ChevronLeft } from 'lucide-react-native';

const SOCIAL_OPTIONS = [
  {
    id: 'google',
    label: 'Sign up with Google',
    icon: 'G',
    bg: '#fff',
    border: '#dadce0',
    text: '#3c4043',
    comingSoon: true,
  },
  {
    id: 'microsoft',
    label: 'Sign up with Microsoft',
    icon: '⊞',
    bg: '#fff',
    border: '#8c8c8c',
    text: '#3c4043',
    comingSoon: true,
  },
  {
    id: 'phone',
    label: 'Sign up with phone',
    icon: '📱',
    bg: undefined,
    border: undefined,
    text: undefined,
    comingSoon: false,
  },
];

const EMAIL_HINTS = [
  { label: 'Gmail', value: '@gmail.com' },
  { label: 'Hotmail', value: '@hotmail.com' },
  { label: 'Outlook', value: '@outlook.com' },
];

export default function SignupScreen() {
  const { colors } = useTheme();
  const { signUp } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const emailSuffix = useMemo(() => {
    const hasAt = email.includes('@');
    return hasAt ? '' : '';
  }, [email]);

  const handleSignUp = useCallback(async () => {
    setError(null);
    setLoading(true);
    const result = await signUp(name, email, password);
    setLoading(false);
    if (!result.ok) {
      setError(result.error ?? 'Sign up failed.');
      return;
    }
    router.replace('/(tabs)/profile');
  }, [name, email, password, signUp]);

  const handleSocial = (id: string, comingSoon: boolean) => {
    if (comingSoon) {
      Alert.alert('Coming soon', 'This sign-up method will be available soon. Use email or phone for now.');
      return;
    }
    if (id === 'phone') {
      router.push('/phone-login');
    }
  };

  const applyEmailHint = (suffix: string) => {
    const prefix = email.split('@')[0] ?? '';
    setEmail(`${prefix}${suffix}`);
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
          <Text style={[styles.title, { color: colors.foreground }]}>Create account</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Join KurdLove — free and always will be.</Text>
        </View>

        <View style={styles.socialColumn}>
          {SOCIAL_OPTIONS.map((opt) => {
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
                  <Text style={[styles.socialIcon, { color: isPhone ? '#fff' : (opt.text ?? colors.foreground) }]}>
                    {opt.icon}
                  </Text>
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

        <View style={styles.dividerRow}>
          <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
          <Text style={[styles.dividerText, { color: colors.mutedForeground }]}>or sign up with email</Text>
          <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}> 
          <Text style={[styles.label, { color: colors.mutedForeground }]}>Your name</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, borderColor: colors.border, color: colors.foreground }]}
            value={name}
            onChangeText={setName}
            placeholder="Sara Ahmed"
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="words"
            autoComplete="name"
            returnKeyType="next"
          />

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

          <View style={styles.emailHintsRow}>
            {EMAIL_HINTS.map((hint) => (
              <TouchableOpacity key={hint.value} style={[styles.emailHintChip, { borderColor: colors.border, backgroundColor: colors.secondary }]} onPress={() => applyEmailHint(hint.value)}>
                <Text style={[styles.emailHintText, { color: colors.mutedForeground }]}>{hint.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {emailSuffix ? <Text style={[styles.emailPreview, { color: colors.mutedForeground }]}>Using {emailSuffix}</Text> : null}

          <Text style={[styles.label, { color: colors.mutedForeground }]}>Password</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, borderColor: colors.border, color: colors.foreground }]}
            value={password}
            onChangeText={setPassword}
            placeholder="At least 6 characters"
            placeholderTextColor={colors.mutedForeground}
            secureTextEntry
            autoComplete="new-password"
            returnKeyType="done"
            onSubmitEditing={handleSignUp}
          />

          {error ? (
            <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>
          ) : null}

          <TouchableOpacity
            style={[styles.button, { backgroundColor: colors.primary }, loading && styles.buttonDisabled]}
            activeOpacity={0.8}
            onPress={handleSignUp}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.buttonText}>Create account</Text>
            )}
          </TouchableOpacity>

          <Text style={[styles.legal, { color: colors.mutedForeground }]}>By continuing you agree to our Terms of Service and Privacy Policy.</Text>
        </View>

        <View style={styles.footer}>
          <Text style={[styles.footerText, { color: colors.mutedForeground }]}>Already have an account?{' '}</Text>
          <TouchableOpacity onPress={() => router.replace('/login')}>
            <Text style={[styles.link, { color: colors.primary }]}>Sign in</Text>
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
  socialBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, borderWidth: 1.5, paddingHorizontal: 16, paddingVertical: 13 },
  socialIconWrap: { width: 24, alignItems: 'center' },
  socialIcon: { fontSize: 17, fontWeight: '700' as const },
  socialBtnText: { flex: 1, fontSize: 15, fontWeight: '600' as const },
  soonBadge: { borderRadius: 8, borderWidth: 1, paddingHorizontal: 7, paddingVertical: 2 },
  soonText: { fontSize: 11, fontWeight: '600' as const },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dividerLine: { flex: 1, height: 1 },
  dividerText: { fontSize: 12, fontWeight: '500' as const },
  card: { borderRadius: 20, borderWidth: 1, padding: 20, gap: 8 },
  label: { fontSize: 13, fontWeight: '600' as const, marginTop: 4 },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  error: { fontSize: 13, fontWeight: '500' as const, marginTop: 2 },
  button: { marginTop: 8, borderRadius: 16, paddingVertical: 14, alignItems: 'center' },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '700' as const },
  legal: { fontSize: 11, textAlign: 'center', lineHeight: 16, marginTop: 4 },
  footer: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap' },
  footerText: { fontSize: 14 },
  link: { fontSize: 14, fontWeight: '700' as const },
  emailHintsRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 2 },
  emailHintChip: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 7 },
  emailHintText: { fontSize: 12, fontWeight: '600' as const },
  emailPreview: { fontSize: 12, marginTop: -2 },
});
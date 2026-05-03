import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator,
} from 'react-native';
import { Stack, router } from 'expo-router';
import { useTheme } from '@/contexts/ThemeContext';
import { useAuth } from '@/contexts/AuthContext';
import { ChevronLeft, Mail, Phone, Chrome } from 'lucide-react-native';

const LOGIN_OPTIONS = [
  { key: 'email', label: 'Email', placeholder: 'you@example.com', icon: Mail, keyboardType: 'email-address' as const, autoComplete: 'email' as const },
  { key: 'phone', label: 'Mobil', placeholder: '+47 999 99 999', icon: Phone, keyboardType: 'phone-pad' as const, autoComplete: 'tel' as const },
  { key: 'google', label: 'Gmail', placeholder: 'your@gmail.com', icon: Chrome, keyboardType: 'email-address' as const, autoComplete: 'email' as const },
];

export default function LoginScreen() {
  const { colors } = useTheme();
  const { signIn } = useAuth();
  const [selected, setSelected] = useState<'email' | 'phone' | 'google'>('email');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSignIn = useCallback(async () => {
    setError(null);
    setLoading(true);
    const result = await signIn(identifier, password, selected === 'google' ? 'google' : selected === 'phone' ? 'phone' : 'email');
    setLoading(false);
    if (!result.ok) {
      setError(result.error ?? 'Sign in failed.');
      return;
    }
    router.replace('/(tabs)/profile');
  }, [identifier, password, selected, signIn]);

  return (
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: colors.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={styles.back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}>
          <ChevronLeft size={22} color={colors.foreground} />
          <Text style={[styles.backText, { color: colors.foreground }]}>Back</Text>
        </TouchableOpacity>

        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.foreground }]}>Welcome back</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Sign in with Gmail, mobil or email</Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Text style={[styles.label, { color: colors.mutedForeground }]}>Choose login method</Text>
          <View style={styles.optionRow}>
            {LOGIN_OPTIONS.map((option) => {
              const Icon = option.icon;
              const active = selected === option.key;
              return (
                <TouchableOpacity key={option.key} onPress={() => setSelected(option.key as any)} style={[styles.optionChip, { borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary + '18' : colors.secondary }]} activeOpacity={0.8}>
                  <Icon size={15} color={active ? colors.primary : colors.foreground} />
                  <Text style={[styles.optionText, { color: active ? colors.primary : colors.foreground }]}>{option.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.label, { color: colors.mutedForeground }]}>{selected === 'phone' ? 'Mobilnummer' : 'Email / Gmail'}</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.secondary, borderColor: colors.border, color: colors.foreground }]}
            value={identifier}
            onChangeText={setIdentifier}
            placeholder={LOGIN_OPTIONS.find((o) => o.key === selected)?.placeholder}
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="none"
            keyboardType={LOGIN_OPTIONS.find((o) => o.key === selected)?.keyboardType}
            autoComplete={LOGIN_OPTIONS.find((o) => o.key === selected)?.autoComplete}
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

          {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}

          <TouchableOpacity style={[styles.button, { backgroundColor: colors.primary }, loading && styles.buttonDisabled]} activeOpacity={0.8} onPress={handleSignIn} disabled={loading}>
            {loading ? <ActivityIndicator color={colors.primaryButtonText} /> : <Text style={[styles.buttonText, { color: colors.primaryButtonText }]}>Sign in</Text>}
          </TouchableOpacity>
        </View>

        <View style={styles.footer}>
          <Text style={[styles.footerText, { color: colors.mutedForeground }]}>Don't have an account?{' '}</Text>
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
  scroll: { flexGrow: 1, padding: 24, paddingTop: 56, gap: 20 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  backText: { fontSize: 15, fontWeight: '500' as const },
  header: { gap: 6 },
  title: { fontSize: 28, fontWeight: '800' as const },
  subtitle: { fontSize: 15, lineHeight: 21 },
  card: { borderRadius: 20, borderWidth: 1, padding: 20, gap: 8 },
  label: { fontSize: 13, fontWeight: '600' as const, marginTop: 4 },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 6 },
  optionChip: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  optionText: { fontSize: 13, fontWeight: '700' as const },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  error: { fontSize: 13, fontWeight: '500' as const, marginTop: 2 },
  button: { marginTop: 8, borderRadius: 16, paddingVertical: 14, alignItems: 'center' },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { fontSize: 15, fontWeight: '700' as const },
  footer: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap' },
  footerText: { fontSize: 14 },
  link: { fontSize: 14, fontWeight: '700' as const },
});
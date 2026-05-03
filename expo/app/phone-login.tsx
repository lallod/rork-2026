import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator,
  Animated,
} from 'react-native';
import { Stack, router } from 'expo-router';
import { useTheme } from '@/contexts/ThemeContext';
import { useAuth } from '@/contexts/AuthContext';
import { ChevronLeft, Phone, Shield } from 'lucide-react-native';

const COUNTRY_CODES = [
  { flag: '🇸🇪', code: '+46', name: 'Sweden' },
  { flag: '🇩🇪', code: '+49', name: 'Germany' },
  { flag: '🇳🇴', code: '+47', name: 'Norway' },
  { flag: '🇬🇧', code: '+44', name: 'UK' },
  { flag: '🇺🇸', code: '+1', name: 'USA' },
  { flag: '🇮🇶', code: '+964', name: 'Iraq' },
  { flag: '🇮🇷', code: '+98', name: 'Iran' },
  { flag: '🇹🇷', code: '+90', name: 'Turkey' },
  { flag: '🇸🇾', code: '+963', name: 'Syria' },
  { flag: '🇳🇱', code: '+31', name: 'Netherlands' },
  { flag: '🇦🇺', code: '+61', name: 'Australia' },
  { flag: '🇨🇦', code: '+1', name: 'Canada' },
];

const MOCK_OTP = '123456';

export default function PhoneLoginScreen() {
  const { colors } = useTheme();
  const { signInWithPhone } = useAuth();

  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [selectedCountry, setSelectedCountry] = useState(COUNTRY_CODES[0]);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const otpRefs = useRef<Array<TextInput | null>>([null, null, null, null, null, null]);
  const slideAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (resendCooldown > 0) {
      const t = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [resendCooldown]);

  const slideToOtp = () => {
    Animated.spring(slideAnim, { toValue: 1, useNativeDriver: true, tension: 80, friction: 12 }).start();
  };

  const handleSendOtp = useCallback(() => {
    setError(null);
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 6) {
      setError('Please enter a valid phone number.');
      return;
    }
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setStep('otp');
      setResendCooldown(30);
      slideToOtp();
      setTimeout(() => otpRefs.current[0]?.focus(), 300);
    }, 900);
  }, [phone]);

  const handleOtpChange = (value: string, index: number) => {
    const digit = value.replace(/\D/g, '').slice(-1);
    const newOtp = [...otp];
    newOtp[index] = digit;
    setOtp(newOtp);
    if (digit && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
    if (newOtp.every(Boolean)) {
      handleVerifyOtp(newOtp.join(''));
    }
  };

  const handleOtpKeyPress = (key: string, index: number) => {
    if (key === 'Backspace' && !otp[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyOtp = useCallback(async (code: string) => {
    setError(null);
    if (code.length < 6) {
      setError('Enter all 6 digits.');
      return;
    }
    if (code !== MOCK_OTP) {
      setError('Incorrect code. Try 123456 for demo.');
      return;
    }
    setLoading(true);
    const fullPhone = `${selectedCountry.code}${phone.replace(/\s/g, '')}`;
    const result = await signInWithPhone(fullPhone);
    setLoading(false);
    if (!result.ok) {
      setError(result.error ?? 'Sign in failed.');
      return;
    }
    router.replace('/(tabs)/profile');
  }, [phone, selectedCountry, signInWithPhone]);

  const handleResend = () => {
    if (resendCooldown > 0) return;
    setOtp(['', '', '', '', '', '']);
    setResendCooldown(30);
    setError(null);
    setTimeout(() => otpRefs.current[0]?.focus(), 100);
  };

  const otpValue = otp.join('');
  const inputStyle = [styles.input, { backgroundColor: colors.secondary, borderColor: colors.border, color: colors.foreground }];

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">

        <TouchableOpacity
          style={styles.back}
          onPress={() => step === 'otp' ? (setStep('phone'), setOtp(['','','','','',''])) : (router.canGoBack() ? router.back() : router.replace('/login'))}
        >
          <ChevronLeft size={22} color={colors.foreground} />
          <Text style={[styles.backText, { color: colors.foreground }]}>Back</Text>
        </TouchableOpacity>

        {step === 'phone' ? (
          <>
            <View style={styles.header}>
              <View style={[styles.iconCircle, { backgroundColor: colors.primary + '18' }]}>
                <Phone size={26} color={colors.primary} />
              </View>
              <Text style={[styles.title, { color: colors.foreground }]}>Phone number</Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                We'll send you a one-time verification code
              </Text>
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <Text style={[styles.label, { color: colors.mutedForeground }]}>Country</Text>
              <TouchableOpacity
                style={[styles.countryBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                onPress={() => setShowCountryPicker(!showCountryPicker)}
                activeOpacity={0.75}
              >
                <Text style={styles.flag}>{selectedCountry.flag}</Text>
                <Text style={[styles.countryCode, { color: colors.foreground }]}>{selectedCountry.code}</Text>
                <Text style={[styles.countryName, { color: colors.mutedForeground }]}>{selectedCountry.name}</Text>
                <Text style={[styles.chevron, { color: colors.mutedForeground }]}>▾</Text>
              </TouchableOpacity>

              {showCountryPicker && (
                <View style={[styles.countryList, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                  {COUNTRY_CODES.map((c) => (
                    <TouchableOpacity
                      key={`${c.code}-${c.name}`}
                      style={[styles.countryListItem, c.code === selectedCountry.code && c.name === selectedCountry.name && { backgroundColor: colors.primary + '14' }]}
                      onPress={() => { setSelectedCountry(c); setShowCountryPicker(false); }}
                    >
                      <Text style={styles.flag}>{c.flag}</Text>
                      <Text style={[styles.countryListName, { color: colors.foreground }]}>{c.name}</Text>
                      <Text style={[styles.countryListCode, { color: colors.mutedForeground }]}>{c.code}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <Text style={[styles.label, { color: colors.mutedForeground }]}>Phone number</Text>
              <TextInput
                style={inputStyle}
                value={phone}
                onChangeText={setPhone}
                placeholder="700 000 000"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="phone-pad"
                autoComplete="tel"
                returnKeyType="done"
                onSubmitEditing={handleSendOtp}
              />

              {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}

              <TouchableOpacity
                style={[styles.button, { backgroundColor: colors.primary }, loading && styles.buttonDisabled]}
                activeOpacity={0.85}
                onPress={handleSendOtp}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.buttonText}>Send verification code</Text>
                )}
              </TouchableOpacity>
            </View>

            <Text style={[styles.hint, { color: colors.mutedForeground }]}>
              Standard SMS rates may apply
            </Text>
          </>
        ) : (
          <>
            <View style={styles.header}>
              <View style={[styles.iconCircle, { backgroundColor: colors.primary + '18' }]}>
                <Shield size={26} color={colors.primary} />
              </View>
              <Text style={[styles.title, { color: colors.foreground }]}>Enter code</Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                We sent a 6-digit code to{'\n'}
                <Text style={{ color: colors.foreground, fontWeight: '700' }}>
                  {selectedCountry.code} {phone}
                </Text>
              </Text>
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
              <View style={styles.otpRow}>
                {otp.map((digit, i) => (
                  <TextInput
                    key={i}
                    ref={(ref) => { otpRefs.current[i] = ref; }}
                    style={[
                      styles.otpBox,
                      {
                        backgroundColor: colors.secondary,
                        borderColor: digit ? colors.primary : colors.border,
                        color: colors.foreground,
                      },
                    ]}
                    value={digit}
                    onChangeText={(v) => handleOtpChange(v, i)}
                    onKeyPress={({ nativeEvent }) => handleOtpKeyPress(nativeEvent.key, i)}
                    keyboardType="number-pad"
                    maxLength={1}
                    selectTextOnFocus
                    textAlign="center"
                  />
                ))}
              </View>

              {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}

              {loading && (
                <View style={styles.verifyingRow}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[styles.verifyingText, { color: colors.mutedForeground }]}>Verifying…</Text>
                </View>
              )}

              <TouchableOpacity
                style={[styles.button, { backgroundColor: colors.primary }, (otpValue.length < 6 || loading) && styles.buttonDisabled]}
                activeOpacity={0.85}
                onPress={() => handleVerifyOtp(otpValue)}
                disabled={otpValue.length < 6 || loading}
              >
                <Text style={styles.buttonText}>Verify & sign in</Text>
              </TouchableOpacity>

              <TouchableOpacity onPress={handleResend} style={styles.resendRow} disabled={resendCooldown > 0}>
                <Text style={[styles.resendText, { color: resendCooldown > 0 ? colors.mutedForeground : colors.primary }]}>
                  {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
                </Text>
              </TouchableOpacity>

              <View style={[styles.demoBanner, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '30' }]}>
                <Text style={[styles.demoText, { color: colors.primary }]}>
                  Demo: use code <Text style={{ fontWeight: '800' }}>123456</Text>
                </Text>
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { flexGrow: 1, padding: 24, paddingTop: 56, gap: 20 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  backText: { fontSize: 15, fontWeight: '500' as const },
  header: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  iconCircle: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  title: { fontSize: 26, fontWeight: '800' as const, textAlign: 'center' },
  subtitle: { fontSize: 14, lineHeight: 21, textAlign: 'center', color: 'gray' },
  card: { borderRadius: 20, borderWidth: 1, padding: 20, gap: 10 },
  label: { fontSize: 13, fontWeight: '600' as const, marginTop: 2 },
  countryBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12,
  },
  flag: { fontSize: 20 },
  countryCode: { fontSize: 15, fontWeight: '600' as const },
  countryName: { flex: 1, fontSize: 14 },
  chevron: { fontSize: 14 },
  countryList: {
    borderRadius: 12, borderWidth: 1, overflow: 'hidden', marginTop: 4,
  },
  countryListItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  countryListName: { flex: 1, fontSize: 14 },
  countryListCode: { fontSize: 14, fontWeight: '600' as const },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  error: { fontSize: 13, fontWeight: '500' as const },
  button: { marginTop: 4, borderRadius: 16, paddingVertical: 14, alignItems: 'center' },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '700' as const },
  hint: { textAlign: 'center', fontSize: 12 },
  otpRow: { flexDirection: 'row', gap: 10, justifyContent: 'center', marginVertical: 6 },
  otpBox: {
    width: 46, height: 54, borderRadius: 12, borderWidth: 2,
    fontSize: 22, fontWeight: '700' as const,
  },
  verifyingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'center' },
  verifyingText: { fontSize: 13 },
  resendRow: { alignItems: 'center', paddingVertical: 4 },
  resendText: { fontSize: 14, fontWeight: '600' as const },
  demoBanner: { borderRadius: 10, borderWidth: 1, paddingVertical: 8, alignItems: 'center' },
  demoText: { fontSize: 13 },
});

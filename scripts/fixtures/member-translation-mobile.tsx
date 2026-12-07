import React from "react";
import { createRoot } from "react-dom/client";
import { View } from "react-native";
import { MemberTranslationConsent, MemberTranslationText } from "../../rork-2026-main/expo/components/translation/MemberTranslationControls";
import { createMemberTranslationSession, TRANSLATION_MODEL, TRANSLATION_PROVIDER } from "../../rork-2026-main/expo/lib/translation/memberTranslationSession";
import { createMemberTranslationText } from "../../rork-2026-main/expo/lib/translation/memberTranslationText";

const params = new URLSearchParams(location.search), locale = params.get('locale') === 'ckb' ? 'ckb' : 'en';
const dark = params.get('theme') === 'dark';
const scope = { project: 'https://synthetic-test.supabase.co', memberId: '00000000-0000-4000-8000-000000000001', sessionKey: 'fixture-session' };
const policy = { version: 'synthetic-ui-v1', provider: TRANSLATION_PROVIDER, model: TRANSLATION_MODEL,
  enabled: true, memberProcessingApproved: true, languageQualityApproved: true };
let receipt: any = null, count = 0, mode = 'translated', current = true, denyWithdrawal = false;
const calls: string[] = [];
const readStatus = async () => ({ policy, member: { id: scope.memberId, status: 'active', adultVerified: true }, consent: receipt });
const session = createMemberTranslationSession({
  isCurrent: () => current,
  readStatus,
  async decide(owner, version, granted) {
    calls.push(granted ? 'grant' : 'revoke');
    if (denyWithdrawal && !granted) throw new Error('Synthetic offline');
    receipt = { id: `00000000-0000-4000-8000-${String(++count + 20).padStart(12, '0')}`, memberId: owner.memberId,
      policyVersion: version, provider: TRANSLATION_PROVIDER, granted, decidedAt: '2026-10-18T10:00:00Z', revokedAt: granted ? null : '2026-10-18T10:00:01Z' };
    return receipt;
  },
}, { enabled: true, freshnessMs: 60000 });
session.setScope(scope);
const original = locale === 'en' ? 'حەز دەکەم کات لەگەڵ خێزانەکەم بەسەر ببەم.' : 'I enjoy spending time with my family.';
const input = { kind: 'post', id: '00000000-0000-4000-8000-000000000010', field: 'body',
  target: locale, original, accessKey: 'fixture-field-v1' } as const;
const text = createMemberTranslationText(session, input, {
  isAccessible: () => current,
  async translate(owner, reference) {
    calls.push('translate');
    return { status: mode, memberDisplayApproved: true, source: locale === 'en' ? 'ckb' : 'en',
      translation: locale === 'en' ? 'I enjoy spending time with my family.' : 'حەز دەکەم کات لەگەڵ خێزانەکەم بەسەر ببەم.',
      binding: { ...reference, project: owner.project, memberId: owner.memberId, policyVersion: policy.version, consentId: receipt.id, original } };
  },
});
const disclosure = { version: policy.version, provider: TRANSLATION_PROVIDER, locale,
  paragraphs: locale === 'en'
    ? ['This is synthetic test copy, not an approved privacy notice.', 'The test sends no member text to a provider. Declining keeps the original text.']
    : ['ئەمە دەقی تاقیکردنەوەیە، نەک ئاگادارکردنەوەی پەسەندکراوی تایبەتمەندی.', 'ئەم تاقیکردنەوەیە دەقی ئەندامان بۆ هیچ دابینکەرێک نانێرێت. دەقی ڕەسەن دەمێنێتەوە.'] } as const;
document.documentElement.lang = locale; document.documentElement.dir = locale === 'ckb' ? 'rtl' : 'ltr';
document.body.style.background = dark ? '#111916' : '#ffffff';
createRoot(document.getElementById('root')!).render(<View style={{ padding: 16, gap: 24, maxWidth: 480, width: '100%', marginHorizontal: 'auto' }}>
  <MemberTranslationConsent session={session} disclosure={disclosure} />
  <View style={{ borderTopWidth: 1, borderTopColor: dark ? '#34443c' : '#d9e2dd', paddingTop: 18 }}>
    <MemberTranslationText controller={text} />
  </View>
</View>);
Object.assign(window, { fixture: {
  session, text, calls, original,
  failTranslation() { mode = 'review-required'; },
  failWithdrawal() { denyWithdrawal = true; },
  restoreWithdrawal() { denyWithdrawal = false; },
  leave() { current = false; session.setScope(null); },
  dispose() { text.dispose(); session.dispose(); },
} });
void session.refresh();

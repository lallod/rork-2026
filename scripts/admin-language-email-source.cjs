const { parseFragment } = require('parse5');
const { createHash } = require('node:crypto');
const sourceFile = 'docs/i18n/provider-email-preview-source.json';
const sourceBasis = 'supabase-dashboard-subject-input-and-preview-iframe-body';
const names = ['NewEmail', 'OldEmail', 'Email', 'OldPhone', 'Phone', 'Provider', 'FactorType', 'Token'];
const templateTitles = {
  'confirm-sign-up': 'CONFIRMATION', 'invite-user': 'INVITE', 'magic-link-or-otp': 'MAGIC_LINK',
  'change-email-address': 'EMAIL_CHANGE', 'reset-password': 'RECOVERY', reauthentication: 'REAUTHENTICATION',
  'password-changed': 'PASSWORD_CHANGED_NOTIFICATION', 'email-address-changed': 'EMAIL_CHANGED_NOTIFICATION',
  'phone-number-changed': 'PHONE_CHANGED_NOTIFICATION', 'sign-in-method-linked': 'IDENTITY_LINKED_NOTIFICATION',
  'sign-in-method-removed': 'IDENTITY_UNLINKED_NOTIFICATION', 'mfa-method-added': 'MFA_FACTOR_ENROLLED_NOTIFICATION',
  'mfa-method-removed': 'MFA_FACTOR_UNENROLLED_NOTIFICATION',
};
const sha = value => createHash('sha256').update(value).digest('hex');
function normalizeText(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 4000 || /[<>\u0000-\u001f\u007f-\u009f]/.test(text)) throw new Error('Invalid provider email text');
  const result = text.replace(/\{\{ \.([A-Za-z]+) \}\}/g, (match, name) => {
    if (!names.includes(name)) throw new Error('Unknown provider email parameter');
    return `{${name}}`;
  });
  if (/[{}]/.test(result.replace(/\{(?:NewEmail|OldEmail|Email|OldPhone|Phone|Provider|FactorType|Token)\}/g, ''))) throw new Error('Unsupported provider email template expression');
  return result;
}
function emailSource(content) {
  const source = JSON.parse(content);
  if (source.format !== 'kurdlove.provider-email-preview-source.v1' || source.sourceBasis !== sourceBasis
    || source.environment !== 'staging' || source.project !== 'jajzwkfwuoxkvisvznet' || source.configurationVerified !== false || source.editingAvailable !== false
    || source.customSmtpConfigured !== false || !Array.isArray(source.templates) || source.templates.length !== 13) throw new Error('Invalid provider email preview capture');
  const seen = new Set(), rows = [];
  const templates = source.templates.map(template => {
    if (!/^[a-z]+(?:-[a-z]+)*$/.test(template.id) || seen.has(template.id) || !/^[A-Z_]+$/.test(template.title)
      || !Object.hasOwn(templateTitles, template.id) || templateTitles[template.id] !== template.title
      || template.subjectField !== `MAILER_SUBJECTS_${template.title}` || typeof template.subject !== 'string'
      || template.noticeEnabled !== (template.title.endsWith('_NOTIFICATION') ? false : null) || typeof template.previewBodyHtml !== 'string'
      || template.previewBodyHtml.length > 16000) throw new Error('Invalid provider email identity');
    seen.add(template.id);
    const append = (field, original) => {
      const key = `email.${template.id}.${field}`, text = normalizeText(original);
      rows.push({ key, source: text, original, template: template.id, field });
      return key;
    };
    const blocks = [];
    const fragment = parseFragment(template.previewBodyHtml, { onParseError: () => { throw new Error('Invalid email preview HTML'); } });
    for (const node of fragment.childNodes) {
      if (node.nodeName === '#text' && !node.value.trim()) continue;
      if (!['h2', 'p'].includes(node.tagName) || node.attrs.length) throw new Error('Unsupported email preview structure');
      let leaf = node, tag = node.tagName;
      if (node.childNodes.length === 1 && node.childNodes[0].tagName === 'a' && tag === 'p') {
        leaf = node.childNodes[0]; tag = 'link';
        if (leaf.attrs.length !== 1 || leaf.attrs[0].name !== 'href' || leaf.attrs[0].value !== '{{ .ConfirmationURL }}') throw new Error('Unsafe email preview link');
      }
      if (leaf.childNodes.length !== 1 || leaf.childNodes[0].nodeName !== '#text') throw new Error('Unsupported email preview content');
      const original = leaf.childNodes[0].value;
      // A bare verification token is protected data, not translator copy.
      blocks.push(original === '{{ .Token }}' && tag === 'p' ? { tag: 'token', key: null }
        : { tag, key: append(`body.${blocks.length}`, original) });
    }
    if (!blocks.length || blocks[0].tag !== 'h2') throw new Error('Email preview heading missing');
    return { id: template.id, title: template.title, subjectField: template.subjectField,
      subjectKey: template.subject ? append('subject', template.subject) : null,
      subjectStatus: template.subject ? 'captured-input-not-sent-proof' : 'empty-input-provider-default-unresolved',
      noticeEnabled: template.noticeEnabled, previewBodyHash: sha(template.previewBodyHtml), blocks };
  });
  return { sourceFile, sourceHash: sha(content.replace(/\r\n?/g, '\n')), sourceBasis, capturedOn: source.capturedOn,
    configurationVerified: false, editingAvailable: false, templates, rows,
    missingSubjects: templates.filter(template => !template.subjectKey).map(template => template.id) };
}
const subjectFile = 'docs/i18n/provider-email-subject-candidates.json';
function emailSubjectCandidates(content, preview) {
  const candidate = JSON.parse(content);
  const members = { 'invite-user': 'Invite', 'change-email-address': 'EmailChange',
    'password-changed': 'PasswordChangedNotification', 'email-address-changed': 'EmailChangedNotification',
    'phone-number-changed': 'PhoneChangedNotification' };
  if (candidate.format !== 'kurdlove.provider-email-subject-candidates.v1'
    || candidate.sourceBasis !== 'upstream-default-candidate-not-effective-config'
    || candidate.sourceUrl !== 'https://github.com/supabase/auth/blob/master/internal/mailer/templatemailer/templatemailer.go'
    || candidate.sourceSymbol !== 'defaultTemplateSubjects' || candidate.upstreamRevision !== null
    || candidate.configurationVerified !== false || candidate.status !== 'human-review-required-not-active'
    || !/^\d{4}-\d{2}-\d{2}$/.test(candidate.checkedOn) || !Array.isArray(candidate.rows)
    || JSON.stringify(candidate.rows.map(row => row.template).sort()) !== JSON.stringify([...preview.missingSubjects].sort())
    || candidate.rows.length !== 5) throw new Error('Invalid email subject candidates');
  const rows = candidate.rows.map(row => {
    const template = preview.templates.find(value => value.id === row.template);
    if (!template || template.subjectKey !== null || !Object.hasOwn(members, row.template)
      || row.member !== members[row.template] || normalizeText(row.source) !== row.source
      || row.source.length > 200 || /[{}]/.test(row.source)) throw new Error('Invalid email subject candidate');
    return { key: `email.${row.template}.subject-candidate`, template: row.template,
      subjectField: template.subjectField, member: row.member, source: row.source };
  });
  return { sourceFile: subjectFile, sourceHash: sha(content.replace(/\r\n?/g, '\n')),
    sourceBasis: candidate.sourceBasis, sourceUrl: candidate.sourceUrl, sourceSymbol: candidate.sourceSymbol,
    checkedOn: candidate.checkedOn, configurationVerified: false, status: candidate.status, rows };
}
module.exports = { emailSource, emailSubjectCandidates, normalizeText, sourceFile, sourceBasis, subjectFile };

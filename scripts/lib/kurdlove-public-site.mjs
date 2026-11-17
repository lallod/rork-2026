const POLICY_VERSION = "2026-08-02";

function escapeHtml(value) {
  return value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;",
  })[character] ?? character);
}

function cleanText(name) {
  return (process.env[name] ?? "").trim();
}

function cleanEmail(name) {
  const value = cleanText(name).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : "";
}

const legalEntity = cleanText("KURDLOVE_LEGAL_ENTITY") || cleanText("NEXT_PUBLIC_KURDLOVE_LEGAL_ENTITY");
const legalCountry = cleanText("KURDLOVE_LEGAL_COUNTRY") || cleanText("NEXT_PUBLIC_KURDLOVE_LEGAL_COUNTRY");
const supportEmail = cleanEmail("KURDLOVE_SUPPORT_EMAIL") || cleanEmail("NEXT_PUBLIC_KURDLOVE_SUPPORT_EMAIL");
const releaseConfigured = Boolean(legalEntity && legalCountry && supportEmail);

function link(basePath, pathname, label) {
  return `<a href="${escapeHtml(`${basePath}${pathname}`)}">${escapeHtml(label)}</a>`;
}

function pages(basePath) {
  const supportLink = link(basePath, "/support", "Support page");
  const deletionLink = link(basePath, "/account-deletion", "Account Deletion page");
  const guidelinesLink = link(basePath, "/community-guidelines", "Community Guidelines");
  const supportContact = supportEmail
    ? `Email <a href="mailto:${escapeHtml(supportEmail)}">${escapeHtml(supportEmail)}</a>.`
    : "The final support mailbox has not been configured. This remains a release blocker.";

  return {
    "/privacy": {
      eyebrow: "Privacy",
      title: "Privacy Policy",
      summary: "How KurdLove processes account, profile, dating, community, messaging, service, event, payment, and safety data.",
      sections: [
        { title: "1. Who is responsible", body: `<p>${escapeHtml(legalEntity || "The KurdLove operator identified before public release")} is responsible for the processing described here${legalCountry ? ` and operates from ${escapeHtml(legalCountry)}` : ""}. Contact details are available on the ${supportLink}.</p>` },
        { title: "2. Information we process", body: "<ul><li>Account and authentication data, including email, display name, identity, consent records, account state, and security events.</li><li>Profile and dating data, including birthday, gender, Kurdish origin, hometown, languages, interests, biography, intent, preferences, and profile completion.</li><li>Photos and media used in profiles, posts, stories, chat, services, events, reviews, verification, and reports.</li><li>Location choices, city, country, and coordinates used for nearby discovery and distance filters. Exact coordinates are not intended for public display.</li><li>User content and activity, including swipes, matches, messages, posts, stories, comments, questions, answers, saved items, events, RSVPs, service listings, contacts, and reviews.</li><li>Trust and safety data, including reports, blocks, moderation actions, verification state, and evidence submitted for review.</li><li>Membership status and transaction references when payments are enabled. KurdLove does not receive raw payment-card details from app stores or payment providers.</li><li>Device push tokens, notification preferences, diagnostics, and privacy-limited crash telemetry when enabled.</li></ul>" },
        { title: "3. Sensitive profile information", body: "<p>Kurdish identity, religion, dating preferences, and related profile information can reveal sensitive personal characteristics. KurdLove asks for explicit consent before processing required sensitive profile fields. Members can change optional profile fields and visibility settings. Withdrawing required consent may make matching or the account unavailable.</p>" },
        { title: "4. Why information is used", body: "<ul><li>To create accounts, authenticate members, and provide matching, chat, community, Q&A, event, service, review, and notification features.</li><li>To personalize discovery using preferences and location choices supplied by the member.</li><li>To prevent fraud, enforce rules, investigate reports, operate blocking, protect users, and secure the service.</li><li>To maintain consent, transaction, operational, and audit records required to run the service or comply with law.</li><li>To improve reliability using aggregated product signals and privacy-limited diagnostics.</li></ul><p>The applicable legal basis depends on the processing: performance of the member agreement, consent, legitimate safety and service interests, or a legal obligation. Sensitive profile information relies on explicit consent where required.</p>" },
        { title: "5. Sharing and processors", body: "<p>Information is shared only as needed with infrastructure, authentication, storage, monitoring, notification, payment, and app-store providers; with moderators who need access for safety work; or with authorities where legally required. Public profile and user content is visible according to the feature and member visibility choices. KurdLove does not sell personal data.</p>" },
        { title: "6. Retention and deletion", body: `<p>Information is kept only while needed for the purposes above. Confirming account deletion immediately hides the profile, revokes active sessions, disables push devices, and starts a 30-day hard-deletion process. Owned storage and the authentication identity are removed when the request becomes due. An anonymized completion record may remain. Limited fraud, payment, safety, dispute, or legal-hold records may be retained only when required.</p><p>See the full ${deletionLink}.</p>` },
        { title: "7. Member choices and rights", body: "<p>Members can edit profile information, control visibility and notifications, block people, report content, download a private JSON copy of account data, and delete the account from Settings. Depending on location, a member may also request access, correction, restriction, objection, portability, or a complaint to a data-protection authority. Identity verification may be required before fulfilling a request.</p>" },
        { title: "8. Security, children, and changes", body: "<p>KurdLove uses access controls, row-level authorization, private account operations, moderation boundaries, and operational monitoring. No system can promise absolute security. KurdLove is for adults aged 18 or older and is not intended for children. Material policy changes require a new version and, where necessary, renewed in-app consent.</p>" },
      ],
    },
    "/terms": {
      eyebrow: "Agreement",
      title: "Terms of Service",
      summary: "Rules for KurdLove accounts, dating, community content, services, events, subscriptions, and enforcement.",
      sections: [
        { title: "1. Eligibility and agreement", body: "<p>You must be at least 18 years old, legally able to enter this agreement, provide accurate account information, and accept the current required policies. Do not use KurdLove if you are suspended, prohibited by law, or unable to follow these terms.</p>" },
        { title: "2. Account responsibility", body: "<p>Keep login credentials private, use one truthful identity, maintain accurate profile information, and notify support about suspected account compromise. You are responsible for activity performed through your account until access is revoked.</p>" },
        { title: "3. Acceptable use", body: `<p>Do not harass, threaten, hate, exploit, scam, spam, impersonate, stalk, scrape, automate abusive activity, bypass access controls, distribute malware, expose private information, or use KurdLove for illegal conduct. The ${guidelinesLink} form part of these terms.</p>` },
        { title: "4. Dating and offline safety", body: "<p>KurdLove helps people discover and communicate with others but does not guarantee identity, compatibility, intent, conduct, or safety. Use in-app reporting and blocking, protect financial and personal information, and take reasonable precautions before meeting or transacting offline.</p>" },
        { title: "5. User content", body: "<p>You retain ownership of content you create. You grant KurdLove a limited, worldwide license to host, process, display, resize, and distribute that content only as needed to operate and improve the selected service. You must have the right to upload the content. KurdLove may restrict or remove content that violates law, these terms, safety requirements, or third-party rights.</p>" },
        { title: "6. Services, events, reviews, and transactions", body: "<p>Providers, organizers, reviewers, buyers, and sellers are responsible for truthful information, lawful offers, required licenses, safe delivery, and their own agreements. Unless explicitly stated otherwise, KurdLove provides discovery and communication tools and is not the provider, organizer, employer, insurer, guarantor, escrow service, or party to an offline transaction.</p>" },
        { title: "7. Memberships, receipts, and refunds", body: "<p>Paid features remain unavailable until KurdLove enables an approved payment provider and app-store products. When enabled, price, renewal, entitlement, cancellation, receipt, restore, and refund handling will follow checkout disclosure and applicable Apple App Store or Google Play terms. KurdLove must not charge through an unapproved payment path.</p>" },
        { title: "8. Moderation and enforcement", body: "<p>KurdLove may investigate reports and hide content, limit visibility, suspend features, revoke access, or terminate accounts to enforce rules, protect people, comply with law, or secure the service. Serious or repeated violations may result in permanent removal. Moderation decisions do not guarantee every user or item has been reviewed.</p>" },
        { title: "9. Ending the agreement", body: `<p>You can delete the account from Settings. The profile is hidden and access is revoked immediately; permanent processing follows the ${deletionLink}. Terms that by nature must survive, including lawful records, disputes, intellectual-property duties, and safety enforcement, may continue.</p>` },
        { title: "10. Availability and liability boundary", body: "<p>The service is provided subject to availability and may change, pause, or experience errors. To the extent allowed by applicable law, KurdLove is not responsible for independent user conduct, offline meetings, third-party offers, or losses outside its reasonable control. Nothing in these terms removes non-waivable consumer or privacy rights.</p>" },
        { title: "11. Changes and contact", body: `<p>Material changes are versioned and may require renewed acceptance. Questions, complaints, and legally required notices can be submitted through the ${supportLink}.</p>` },
      ],
    },
    "/community-guidelines": {
      eyebrow: "Safety",
      title: "Community Guidelines",
      summary: "Every member, provider, organizer, buyer, seller, author, and reviewer must help keep KurdLove respectful, authentic, and safe.",
      sections: [
        { title: "Be respectful", body: "<p>No harassment, bullying, degrading conduct, hate, threats, coercion, unwanted sexual content, or targeting people because of identity, religion, gender, origin, disability, or another protected characteristic.</p>" },
        { title: "Be authentic", body: "<p>No impersonation, stolen photos, deceptive identity, coordinated fake engagement, misleading services, fabricated reviews, romance scams, financial scams, spam, or manipulation. Synthetic or internal test accounts must never mislead real members or create fake public trust signals.</p>" },
        { title: "Protect consent and privacy", body: "<p>Do not publish another person's private information or intimate material without permission. Respect blocks, refusals, dating boundaries, and requests to stop contact. Never attempt to bypass a block through another account.</p>" },
        { title: "Keep content lawful and safe", body: "<p>No exploitation, sexual content involving minors, trafficking, illegal goods, weapons threats, malware, dangerous instructions, or content that facilitates violence. KurdLove is for adults, but adult status does not permit abusive or unlawful content.</p>" },
        { title: "Use each feature honestly", body: "<ul><li>Dating profiles must reflect the real member and current intent.</li><li>Messages, posts, stories, comments, questions, and answers must not be abusive or deceptive.</li><li>Events must describe organizer, location, access, price, and safety conditions accurately.</li><li>Services and marketplace-style offers must be lawful, deliverable, and clear about price and responsibility.</li><li>Reviews must describe a genuine experience and disclose relevant conflicts.</li></ul>" },
        { title: "Report, block, and get help", body: `<p>Use report for unsafe accounts, messages, posts, stories, comments, questions, services, events, reviews, or other supported content. Use block to stop new direct contact. For immediate danger, contact local emergency services first. Support instructions are on the ${supportLink}.</p>` },
        { title: "How KurdLove responds", body: "<p>Moderators may preserve evidence, limit distribution, remove content, warn users, restrict features, suspend accounts, permanently remove accounts, and refer credible threats or legally required matters to authorities. Context, severity, history, and risk affect the response. Reporting does not guarantee a particular outcome.</p>" },
      ],
    },
    "/support": {
      eyebrow: "Help",
      title: "KurdLove Support",
      summary: "Use the in-app Help Center for requests connected to a signed-in account. Public contact details are provided here for access and data-rights issues.",
      sections: [
        { title: "Contact support", body: `<p>${supportContact} Include the account email, device type, app version, a short description, and approximate time of the issue. Do not email passwords, payment-card details, or unnecessary identity documents.</p>` },
        { title: "Choose the right path", body: "<ul><li>Account or technical issue: use the in-app Help Center or support email.</li><li>Unsafe user or content: use Report on the relevant item, then block the member when appropriate.</li><li>Immediate danger: contact local emergency services. KurdLove support is not an emergency service.</li><li>Privacy or data request: state that the message concerns privacy, access, correction, export, objection, or deletion.</li><li>Purchase issue: include platform and non-sensitive receipt reference. Apple or Google may control refunds and billing changes.</li></ul>" },
        { title: "Self-service controls", body: `<p>Settings includes profile visibility, blocked users, notification preferences, private data export, policy records, and account deletion. See ${link(basePath, "/privacy", "Privacy")} and ${deletionLink} for details.</p>` },
        { title: "What happens next", body: "<p>Support requests may be routed to account, safety, technical, or payment review. KurdLove may ask for identity or account verification before disclosing or changing private information. Response times depend on urgency, complexity, and available evidence.</p>" },
      ],
    },
    "/account-deletion": {
      eyebrow: "Account control",
      title: "Delete a KurdLove Account",
      summary: "A signed-in member can start deletion directly in the app. The account closes immediately and permanent processing is scheduled for 30 days later.",
      sections: [
        { title: "Delete in the app", body: "<ol><li>Sign in to the KurdLove account.</li><li>Open <strong>Settings</strong>.</li><li>Open <strong>Delete Account</strong>.</li><li>Read the consequences and confirm <strong>Delete Account</strong>.</li></ol><p>If the account service cannot confirm the request, deletion fails closed: the account remains active and the app shows an error instead of pretending the request succeeded.</p>" },
        { title: "If you cannot sign in", body: `<p>${supportEmail ? `Email <a href="mailto:${escapeHtml(supportEmail)}">${escapeHtml(supportEmail)}</a> from the account email and request account deletion. Identity verification may be required.` : "The public deletion mailbox is not yet configured. This must be completed before store submission. During closed beta, recover access and use the in-app deletion control."}</p>` },
        { title: "What happens immediately", body: "<ul><li>The public profile is hidden.</li><li>Active sessions are revoked and account access ends.</li><li>Registered push devices are disabled.</li><li>The deletion request enters a protected server-side queue.</li></ul>" },
        { title: "What happens after 30 days", body: "<p>When the request becomes due, KurdLove removes storage objects owned by the account and deletes the authentication identity. Related personal app data is deleted or anonymized through the account-deletion boundary. An anonymized completion record identified by a non-reversible subject hash may remain to prove the process completed.</p>" },
        { title: "Limited retention", body: "<p>Specific payment, fraud, safety, dispute, abuse-prevention, or legal records may be retained only where required by law or a valid legal hold. Those records are access-restricted and are not kept as a public profile.</p>" },
        { title: "Before deleting", body: "<p>Use the private data export in Settings if you want a copy before access ends. Cancel subscriptions through Apple or Google when applicable; deleting the KurdLove account may not cancel an external store subscription automatically.</p>" },
      ],
    },
  };
}

const navigation = [
  ["Privacy", "/privacy"],
  ["Terms", "/terms"],
  ["Community rules", "/community-guidelines"],
  ["Support", "/support"],
  ["Delete account", "/account-deletion"],
];

function styles() {
  return `:root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#202522;background:#f7f7f5;font-synthesis:none}*{box-sizing:border-box}body{margin:0}.site-header{display:flex;align-items:center;justify-content:space-between;gap:24px;min-height:68px;border-bottom:1px solid #dfe3df;padding:10px max(24px,calc((100vw - 1120px)/2));background:#fff}.brand{display:inline-flex;align-items:center;gap:10px;color:#202522;text-decoration:none}.brand span{display:grid;width:34px;height:34px;place-items:center;border-radius:7px;background:#8f2445;color:#fff;font-weight:850}.site-header nav{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:5px}.site-header nav a,.site-footer a{color:#33463d;text-decoration:none}.site-header nav a{border-radius:6px;padding:9px 10px;font-size:13px;font-weight:700}.site-header nav a:hover,.site-header nav a:focus-visible{background:#eef2ee;color:#8f2445}.preflight{border-bottom:1px solid #ead399;padding:10px 20px;background:#fff7d9;color:#654b0d;text-align:center;font-size:13px;line-height:1.45}.main{width:min(920px,calc(100% - 40px));margin:0 auto;padding:56px 0 72px}.hero{max-width:780px;border-bottom:1px solid #dfe3df;padding-bottom:34px}.eyebrow{margin:0 0 12px;color:#8f2445;font-size:13px;font-weight:800;text-transform:uppercase}.hero h1{margin:0;color:#17201b;font-size:clamp(34px,6vw,54px);line-height:1.06;letter-spacing:0}.summary{max-width:700px;margin-top:18px;color:#4d5a53;font-size:18px;line-height:1.65}.meta{display:flex;flex-wrap:wrap;gap:14px 28px;margin:26px 0 0}.meta div{display:grid;gap:3px}.meta dt{color:#6c7670;font-size:11px;font-weight:800;text-transform:uppercase}.meta dd{margin:0;color:#26322b;font-size:13px;font-weight:700}.body section{border-bottom:1px solid #e1e5e1;padding:34px 0}.body h2{margin:0 0 14px;color:#1c2821;font-size:21px;line-height:1.3}.body p,.body li{color:#445149;font-size:15px;line-height:1.75}.body p{margin:10px 0 0}.body ul,.body ol{display:grid;gap:8px;margin:10px 0 0;padding-left:24px}.body a{color:#8f2445;font-weight:750}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-top:34px}.grid a{display:grid;min-height:174px;gap:10px;border:1px solid #d9dfda;border-radius:8px;padding:22px;background:#fff;color:#202522;text-decoration:none}.grid a:hover,.grid a:focus-visible{border-color:#8f2445}.grid strong{font-size:19px}.grid span{color:#536058;font-size:14px;line-height:1.55}.grid small{align-self:end;color:#8f2445;font-weight:800}.site-footer{display:flex;justify-content:space-between;gap:24px;border-top:1px solid #dfe3df;padding:28px max(24px,calc((100vw - 1120px)/2));background:#fff}.site-footer>div{display:grid;gap:4px}.site-footer span,.site-footer a{color:#5c6861;font-size:12px}@media(max-width:760px){.site-header{display:grid;gap:8px;padding:12px 18px}.site-header nav{justify-content:flex-start}.site-header nav a{padding:7px 8px}.main{width:min(100% - 32px,920px);padding-top:38px}.grid{grid-template-columns:1fr}.grid a{min-height:150px}.site-footer{display:grid;padding:24px 18px}}`;
}

function shell(basePath, title, body) {
  const nav = navigation.map(([label, pathname]) => link(basePath, pathname, label)).join("");
  const preflight = releaseConfigured ? "" : '<div class="preflight" role="status">Pre-release copy. Final operator identity, country, and monitored support email must be configured before store submission.</div>';
  const operator = escapeHtml(legalEntity || "Operator details pending release configuration");
  const country = legalCountry ? `<span>${escapeHtml(legalCountry)}</span>` : "";
  const contact = supportEmail ? `<a href="mailto:${escapeHtml(supportEmail)}">${escapeHtml(supportEmail)}</a>` : link(basePath, "/support", "Support");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} | KurdLove</title><meta name="description" content="KurdLove legal, safety, support, and account-control information."><style>${styles()}</style></head><body><header class="site-header"><a class="brand" href="${escapeHtml(`${basePath}/legal`)}" aria-label="KurdLove legal and support home"><span aria-hidden="true">K</span><strong>KurdLove</strong></a><nav aria-label="Legal and support navigation">${nav}</nav></header>${preflight}<main class="main">${body}</main><footer class="site-footer"><div><strong>KurdLove</strong><span>${operator}</span>${country}</div><div><span>Policy version ${POLICY_VERSION}</span>${contact}</div></footer></body></html>`;
}

function renderPage(basePath, page) {
  const sections = page.sections.map((section) => `<section><h2>${escapeHtml(section.title)}</h2>${section.body}</section>`).join("");
  const body = `<article><header class="hero"><p class="eyebrow">${escapeHtml(page.eyebrow)}</p><h1>${escapeHtml(page.title)}</h1><div class="summary">${escapeHtml(page.summary)}</div><dl class="meta"><div><dt>Version</dt><dd>${POLICY_VERSION}</dd></div><div><dt>Applies to</dt><dd>KurdLove mobile app and public services</dd></div></dl></header><div class="body">${sections}</div></article>`;
  return shell(basePath, page.title, body);
}

function renderHub(basePath) {
  const cards = [
    ["/privacy", "Privacy Policy", "How account, profile, location, content, message, payment, and safety information is processed."],
    ["/terms", "Terms of Service", "Account eligibility, acceptable use, subscriptions, user content, services, events, and enforcement."],
    ["/community-guidelines", "Community Guidelines", "Behavior and content rules for dating, chat, posts, stories, events, services, reviews, and Q&A."],
    ["/support", "Support", "How to get account, safety, technical, payment, and data-rights help."],
    ["/account-deletion", "Account Deletion", "How to delete an account and what happens during the verified 30-day deletion process."],
  ].map(([pathname, title, description]) => `<a href="${escapeHtml(`${basePath}${pathname}`)}"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(description)}</span><small>Open page</small></a>`).join("");
  return shell(basePath, "Legal, safety, and support", `<header class="hero"><p class="eyebrow">Legal, safety, and support</p><h1>Clear rules and real account controls</h1><div class="summary">These pages describe the active KurdLove product boundary for members, providers, event organizers, and store reviewers.</div></header><div class="grid">${cards}</div>`);
}

export function renderPublicSite(basePath, requestedPathname) {
  const pathname = requestedPathname.replace(/\/+$/, "") || "/legal";
  const page = pages(basePath)[pathname];
  const html = pathname === "/legal" ? renderHub(basePath) : page ? renderPage(basePath, page) : "";
  if (!html) throw new Error(`Unsupported public site route: ${requestedPathname}`);
  return html;
}

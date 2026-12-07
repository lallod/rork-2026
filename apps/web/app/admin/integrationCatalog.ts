import type { ProviderField } from "./providerMetadata";

export type IntegrationGuide = {
  id: string; title: string; purpose: string; plan: string; owner: string;
  portal: string; docs: string; fields: Array<{ name: string; location: string; private?: boolean }>;
  storedFields?: ProviderField[]; claimField?: ProviderField; check: string; expiry: string;
  handover: { identity: string; prepare: string; change: string; recovery: string; docs: string };
};

const eas = "https://expo.dev/accounts/lallo/projects/kurdlove";
export const integrationCatalog: IntegrationGuide[] = [
  { id: "supabase", title: "Supabase", purpose: "App authentication, database and storage", plan: "A06 / H03", owner: "Account owner and technical maintainer",
    portal: "supabase", docs: "https://supabase.com/docs/guides/functions/secrets",
    fields: [{ name: "EXPO_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_URL", location: "Matching app/admin environment" }, { name: "EXPO_PUBLIC_SUPABASE_ANON_KEY / NEXT_PUBLIC_SUPABASE_ANON_KEY", location: "Matching app/admin environment; public client key only" }, { name: "SUPABASE_SERVICE_ROLE_KEY", location: "Server secret store only; never this form", private: true }],
    check: "H03/A06: verify project identity and authorized/denied reads and writes with disposable ordinary accounts.", expiry: "Not recorded; review privileged credential lifecycle in the provider.",
    handover: {
      identity: "Organization, project reference and staging/production environment. Changing the responsible person is not a database migration.",
      prepare: "Confirm both owners' access, transfer eligibility and billing impact in Supabase. Preserve a verified backup and the current configuration.",
      change: "Use Supabase's ownership or project-transfer procedure. A different project requires a separately approved database, Auth, Storage and app migration; do not replace the project URL alone.",
      recovery: "Keep recovery access until the existing app, admin and access checks pass. A completed project transfer may need provider assistance to reverse.",
      docs: "https://supabase.com/docs/guides/platform/project-transfer" } },
  { id: "email", title: "Email and recovery links", purpose: "Confirmation, password recovery and account messages", plan: "H04", owner: "Domain and mail account owner",
    portal: "supabase", docs: "https://supabase.com/docs/guides/auth/auth-smtp",
    fields: [{ name: "SMTP host / port / sender address", location: "Supabase Authentication > SMTP settings" }, { name: "SMTP username / password", location: "Supabase SMTP settings only", private: true }, { name: "Site URL / Redirect URLs", location: "Supabase Authentication > URL configuration; include the approved mobile and admin routes" }],
    check: "H04: request new confirmation and recovery emails; open them on the intended mobile/admin destination, including an expired link.", expiry: "Not recorded; check SMTP credential and domain renewal dates.",
    handover: {
      identity: "Mail provider account, verified sender domain and the same Supabase project. Admin recovery and mobile confirmation have separate destinations.",
      prepare: "Confirm access to the approved sender domain and mailbox. Retain the old SMTP configuration securely and verify the new provider's DNS requirements.",
      change: "Enter replacement SMTP credentials only in Supabase Authentication settings. Keep approved redirect destinations and provider MFA; changing a mailbox alone does not configure delivery.",
      recovery: "If delivery or link tests fail, restore the previous working SMTP configuration. Retire old credentials only after the intended recipients receive and open new test emails.",
      docs: "https://supabase.com/docs/guides/auth/auth-smtp" } },
  { id: "google", title: "Google sign-in", purpose: "Google authentication on the supported clients", plan: "B01 / H04", owner: "Google project owner",
    portal: "https://console.cloud.google.com/apis/credentials", docs: "https://supabase.com/docs/guides/auth/social-login/auth-google",
    fields: [{ name: "EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID / EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID / EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID", location: "Use the three public client ID fields below; deploy to matching EXPO_PUBLIC_ variables" }, { name: "OAuth client secret", location: "Supabase Google provider settings only", private: true }],
    storedFields: ["google_web_client_id", "google_ios_client_id", "google_android_client_id"], claimField: "google_status",
    check: "H04: sign in, cancel, sign out and sign in again on each supported platform; verify the correct account and callback.", expiry: "Not recorded; review credential rotation in Google Cloud.",
    handover: {
      identity: "Google Cloud project and web, iOS and Android OAuth clients, including callback URLs and signing identities.",
      prepare: "Confirm authorized access in Google Cloud and review inherited policies and billing before any project move. Keep the existing clients until replacement sign-in is proven.",
      change: "Prefer authorized access to the existing project when only its responsible person changes. If client IDs change, update the public identifiers and matching app environment; keep the secret in Supabase only.",
      recovery: "Retain the previous client configuration and app candidate for recovery. Do not remove old OAuth access until first and repeat sign-in work on every supported platform.",
      docs: "https://docs.cloud.google.com/resource-manager/docs/project-migration" } },
  { id: "apple", title: "Apple sign-in", purpose: "Apple authentication and approved callback configuration", plan: "B01 / H04 / H09", owner: "Apple Developer account owner",
    portal: "https://developer.apple.com/account/resources/identifiers/list", docs: "https://supabase.com/docs/guides/auth/social-login/auth-apple",
    fields: [{ name: "Services ID / Team ID / Key ID", location: "Public identifier fields below; confirm bundle/callback association in Apple and Supabase" }, { name: "Signing key (.p8) / OAuth client secret", location: "Apple secure credentials and Supabase Apple provider only", private: true }],
    storedFields: ["apple_services_id", "apple_team_id", "apple_key_id"], claimField: "apple_status",
    check: "H04: test first and repeat sign-in, cancellation and private email on the approved iOS candidate.", expiry: "Not recorded. OAuth client secrets require renewal; native-only flows have a different lifecycle. Confirm the actual expiry in the provider.",
    handover: {
      identity: "Apple team, bundle ID, Services ID, Key ID and existing Sign in with Apple users.",
      prepare: "The Apple Account Holder must review app-transfer eligibility and Sign in with Apple user migration before a team change. Keep provider MFA enabled.",
      change: "Follow Apple's transfer procedure before updating identifiers. Coordinate user migration, relay email and replacement signing/provider credentials; keep private keys in the approved secure stores.",
      recovery: "Do not revoke old credentials or disconnect existing users before the transfer checks pass. Team transfers and user migration are not reversed by changing these public fields back.",
      docs: "https://developer.apple.com/help/app-store-connect/transfer-an-app/overview-of-app-transfer/" } },
  { id: "payments", title: "RevenueCat and stores", purpose: "Approved store purchases, restores and entitlements", plan: "B01 / H07", owner: "Commercial and store account owner",
    portal: "https://app.revenuecat.com/", docs: "https://www.revenuecat.com/docs/projects/authentication",
    fields: [{ name: "Public SDK keys / offering / products / entitlement IDs", location: "Public identifier fields below, then matching Expo environment" }, { name: "REVENUECAT_WEBHOOK_AUTHORIZATION / REVENUECAT_WEBHOOK_SIGNING_SECRET", location: "Supabase Edge Function secrets; never public app variables", private: true }, { name: "REVENUECAT_ALLOWED_APP_IDS / REVENUECAT_ALLOWED_ENVIRONMENTS", location: "Server configuration for the approved sandbox/production target" }],
    storedFields: ["revenuecat_ios_public_api_key", "revenuecat_android_public_api_key", "revenuecat_premium_product_id", "revenuecat_gold_product_id"], claimField: "payment_status",
    check: "Resolve H07 first. Prove sandbox purchase, restore, renewal, refund, cancellation and account separation before any activation.", expiry: "Not recorded; review store credentials, webhook authorization and provider access.",
    handover: {
      identity: "RevenueCat project, store apps, products, entitlements and sandbox/production environment. RevenueCat ownership and store-account transfers are separate operations.",
      prepare: "Resolve H07 and confirm the receiving owner's access and billing requirements. Preserve existing customer and entitlement mappings; do not create a replacement project as a shortcut.",
      change: "Use RevenueCat's owner-initiated transfer. Review store credentials separately, keep webhook secrets on the server and change public SDK keys only where required.",
      recovery: "Keep payments disabled until sandbox lifecycle and account-separation checks pass. Preserve the existing purchase history and a tested configuration recovery path; do not delete old projects.",
      docs: "https://www.revenuecat.com/docs/welcome/projects#transferring-ownership" } },
  { id: "push", title: "Push notifications", purpose: "APNs/FCM credentials and Expo delivery", plan: "B04 / H06", owner: "Apple/Google account owner and delivery maintainer",
    portal: eas, docs: "https://docs.expo.dev/push-notifications/push-notifications-setup/",
    fields: [{ name: "EXPO_PUBLIC_EAS_PROJECT_ID", location: "Expo project and matching build environment" }, { name: "APNs key / FCM service account", location: "EAS credentials for the matching application", private: true }, { name: "PUSH_DELIVERY_SECRET", location: "Supabase Edge Function secret store", private: true }],
    check: "H06/T14: prove delivery and opening on signed iOS/Android builds, including denied permission, sign-out and account switch.", expiry: "Not recorded; inspect APNs/FCM credential validity in their consoles.",
    handover: {
      identity: "EAS project ID, Apple team/APNs key, Firebase project/FCM account and the installed app's bundle/package identity.",
      prepare: "Confirm that replacement credentials belong to the same intended application. Keep existing delivery credentials until the new path is tested on signed physical builds.",
      change: "Manage APNs/FCM credentials in EAS and the delivery secret in Supabase. An Expo account change alone is not proof that push delivery still works.",
      recovery: "Restore the previous still-valid credential configuration if delivery fails. Revoke old credentials only after foreground, background and terminated-app delivery and opening pass.",
      docs: "https://docs.expo.dev/push-notifications/push-notifications-setup/" } },
  { id: "builds", title: "Expo and signed builds", purpose: "Environment selection, native identity and internal distribution", plan: "C06 / H09", owner: "Expo and Apple/Google account owner",
    portal: eas + "/builds", docs: "https://docs.expo.dev/eas/environment-variables/",
    fields: [{ name: "App environment / project ID / bundle ID / package / build numbers", location: "Approved EAS profile and the app identity fields on this page" }, { name: "Signing credentials / access tokens", location: "EAS and store secure credentials, not public environment variables", private: true }],
    check: "C06: identify a signed internal candidate and prove that it starts without a PC development server. No store submission here.", expiry: "Not recorded; check certificates, profiles and account membership.",
    handover: {
      identity: "Expo owner/project ID, update channels, iOS bundle ID, Android package and signing certificates.",
      prepare: "Confirm authorized access to the source and destination Expo accounts. Preserve signing credentials securely and record the last accepted internal build.",
      change: "Use the existing project's transfer procedure, then review EAS environments, credentials, CI access and project links. Do not create a new app identity just to change the account owner.",
      recovery: "Keep the last accepted build and verify that a new signed internal build upgrades without losing app data. Do not submit to stores or remove old access as part of an unverified handover.",
      docs: "https://docs.expo.dev/accounts/account-types/#transfer-projects-between-accounts" } },
  { id: "monitoring", title: "Monitoring and operations", purpose: "Crash reporting, worker heartbeat, alerts and recovery", plan: "C05 / H08", owner: "Incident owner and technical maintainer",
    portal: "https://sentry.io/", docs: "https://docs.expo.dev/guides/using-sentry/",
    fields: [{ name: "EXPO_PUBLIC_SENTRY_DSN / NEXT_PUBLIC_SENTRY_DSN", location: "Corresponding app/admin monitoring environment" }, { name: "SENTRY_AUTH_TOKEN", location: "Build secret store only", private: true }, { name: "ACCOUNT_DELETION_WORKER_SECRET", location: "Supabase Edge Function secret store", private: true }],
    check: "C05/H08: separately prove a controlled alert, receipt by its owner, an authorized heartbeat, and isolated restore/rollback. Deployment is not scheduler proof.", expiry: "Not recorded; review monitoring token expiry and incident ownership.",
    handover: {
      identity: "Sentry organization/region and app/admin projects, alert recipients, build-token scope and worker environment.",
      prepare: "Confirm the incoming owner's authorized organization access. Preserve event history, data filtering and alert routing; keep provider MFA enabled.",
      change: "Manage Sentry membership in Sentry. If replacing a build token, use only the approved build secret store. A new owner does not require a new DSN or weaker filtering.",
      recovery: "Verify a symbolized test event and its alert receipt before retiring old access. Worker and restore acceptance remain separate; changing the monitoring account cannot mark them passed.",
      docs: "https://docs.sentry.io/api/organizations/update-an-organization-members-roles/" } },
  { id: "hosting", title: "Public website and DNS", purpose: "Public legal pages and stable app/email links", plan: "H01 / H04", owner: "Domain and hosting account owner",
    portal: "https://dash.cloudflare.com/", docs: "https://developers.cloudflare.com/pages/configuration/custom-domains/",
    fields: [{ name: "NEXT_PUBLIC_KURDLOVE_PUBLIC_ORIGIN / EXPO_PUBLIC_PUBLIC_SITE_URL", location: "Matching admin/public site and Expo environments" }, { name: "DNS / sender authentication / support mailbox", location: "Approved domain and mail provider consoles" }, { name: "Deployment token", location: "Hosting or CI secret store only", private: true }],
    check: "H04: confirm HTTPS and all public legal/support links while signed out, then verify newly sent email links.", expiry: "Not recorded; confirm domain renewal and deployment token lifecycle.",
    handover: {
      identity: "Cloudflare account, Pages project, domain/DNS zone, public origin and deployment environment.",
      prepare: "Confirm the approved domain and receiving account's access. Preserve DNS records and the last working deployment; distinguish account membership from a domain or Pages migration.",
      change: "Use the provider's supported account/member or migration procedure. Keep the current site reachable until HTTPS, legal/support pages and email destinations work at the approved origin.",
      recovery: "Keep a documented route back to the working deployment and DNS configuration. Domain transfer reversibility must be checked with the provider; do not delete the old site first.",
      docs: "https://developers.cloudflare.com/fundamentals/manage-members/" } },
];

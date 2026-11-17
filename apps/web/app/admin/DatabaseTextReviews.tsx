"use client";

import { useEffect, useState } from "react";
import { createDatabaseTextDraftBinding } from "../../../../packages/shared/src/databaseTextDraft";
import type { LanguageDraftBase } from "../../../../packages/shared/src/languageDraftContract";
import type { LanguageAdminClient } from "./languageAdminClient";
import type { DatabaseTextDraftContext } from "./DatabaseTextDraftPanel";
import ProfileChoiceReview from "./ProfileChoiceReview";
import AppContentReview from "./AppContentReview";

type Connection = { client: LanguageAdminClient; priorBase: LanguageDraftBase };

// Only an explicitly supplied, registered connection can enable draft controls.
// File contents, query parameters and browser storage never configure one.
export default function DatabaseTextReviews({ locale, connection = null }: { locale: string; connection?: Connection | null }) {
  return <Reviews key={locale} locale={locale} connection={connection} />;
}

function Reviews({ locale, connection }: { locale: string; connection: Connection | null }) {
  const [profile, setProfile] = useState<unknown | null>(null);
  const [content, setContent] = useState<unknown | null>(null);
  const [ready, setReady] = useState<{ profile: unknown; content: unknown; connection: Connection; context: DatabaseTextDraftContext } | null>(null);
  useEffect(() => {
    let current = true;
    if (connection && (profile || content) && connection.priorBase.locale === (locale === "ckb" ? "ckb-IQ" : "en-US")) {
      void createDatabaseTextDraftBinding({ profileChoices: profile, appContent: content }, connection.priorBase).then(binding => {
        if (current) setReady({ profile, content, connection, context: { binding, client: connection.client } });
      }).catch(() => { if (current) setReady(null); });
    }
    return () => { current = false; };
  }, [profile, content, connection, locale]);
  const context = ready && ready.profile === profile && ready.content === content && ready.connection === connection ? ready.context : null;
  return <>
    <ProfileChoiceReview locale={locale} draftContext={context} onSourceChange={setProfile} />
    <AppContentReview locale={locale} draftContext={context} onSourceChange={setContent} />
  </>;
}

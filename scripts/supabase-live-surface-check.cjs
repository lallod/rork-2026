const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = process.cwd();
const failures = [];

function read(filePath) {
  return fs.readFileSync(path.join(root, filePath), "utf8").replace(/\r\n/g, "\n");
}

function lineNumberForIndex(source, index) {
  return source.slice(0, index).split(/\r?\n/).length;
}

function extractFunction(source, functionName, requireExport = true) {
  const parsed = ts.createSourceFile("contract.ts", source, ts.ScriptTarget.Latest, true);
  const node = parsed.statements.find((item) => ts.isFunctionDeclaration(item) && item.name?.text === functionName);
  if (!node?.body || (requireExport && !node.modifiers?.some((item) => item.kind === ts.SyntaxKind.ExportKeyword))) return null;
  const calls = new Set();
  function visit(item) {
    if (ts.isCallExpression(item) && ts.isIdentifier(item.expression)) calls.add(item.expression.text);
    ts.forEachChild(item, visit);
  }
  visit(node.body);
  return { start: node.getStart(parsed), body: node.getText(parsed), calls };
}

function requireFunctionMarkers({ file, functionName, markers, note, delegate, providerMarker = "if (isSupabaseAuthEnabled())" }) {
  const source = read(file);
  let extracted = extractFunction(source, functionName);

  if (!extracted) {
    failures.push({
      file,
      line: 1,
      message: `${functionName} is missing or could not be parsed.`,
    });
    return;
  }

  if (delegate) {
    const implementation = extractFunction(source, delegate, false);
    if (!extracted.calls.has(delegate) || !implementation) {
      failures.push({ file, line: lineNumberForIndex(source, extracted.start), message: `${functionName} must call its checked implementation ${delegate}.` });
      return;
    }
    extracted = implementation;
  }

  const requiredMarkers = [providerMarker, ...markers];
  for (const marker of requiredMarkers) {
    if (!extracted.body.includes(marker)) {
      failures.push({
        file,
        line: lineNumberForIndex(source, extracted.start),
        message: `${functionName} is missing Supabase live-surface marker: ${marker}${note ? ` (${note})` : ""}`,
      });
    }
  }
}

function requireSourceMarkers({ file, markers, note }) {
  const source = read(file);
  for (const marker of markers) {
    if (!source.includes(marker)) {
      failures.push({
        file,
        line: 1,
        message: `${file} is missing source marker: ${marker}${note ? ` (${note})` : ""}`,
      });
    }
  }
}

const contracts = [
  {
    file: "rork-2026-main/expo/lib/api/auth.ts",
    functions: [
      ["registerLiveUser", ["signUpWithSupabaseEmail", "finalizeSupabaseEmailRegistration"]],
      ["loginLiveUser", ["signInWithSupabaseEmail", "finalizeSupabaseEmailRegistration"]],
      ["loginWithGoogle", ["signInWithSupabaseGoogleIdToken", "finalizeGoogleSupabaseSession"]],
      ["loginWithGoogle", ['.from("profiles")', "assertSupabaseProfileCanSignIn", "account.assertCurrent()"], "finalizeGoogleSupabaseSession", "createAccountSupabaseClient(account.accessToken)"],
      ["fetchLiveAuthUser", ["fetchSupabaseAuthUser"]],
      ["deleteLiveAccount", ['supabase.functions.invoke', '"delete-account-soft"']],
    ],
    markers: [
      "async function finalizeSupabaseEmailRegistration",
      '.from("profiles").update',
      "fetchSupabaseAuthUser",
      "acceptLiveBetaInvite",
      "acceptCurrentLegalPolicies",
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/profiles.ts",
    functions: [
      ["fetchLiveProfiles", ['.from("profiles")', "hydrateSupabasePublicProfiles", ".not(\"profile_completed_at\"", '.gte("completion_score", 70)', ".eq(\"status\", \"active\")"]],
      ["fetchLiveCurrentUser", ["fetchSupabaseCurrentUserProfile"]],
      ["fetchLiveProfile", ['.from("profiles")', '.from("profile_photos")', "profile_visibility", "completionScore < 70", '.eq("status", "approved")']],
      ["updateLiveCurrentUserProfile", ['.from("profiles").update', '.eq("user_id", user.id)', '.from("user_locations").upsert', '.from("kurdish_culture_info").upsert', '.from("dating_preferences").upsert']],
      ["followLiveProfile", ["You cannot follow your own profile", '.from("profile_follows")']],
      ["connectLiveProfile", ["You cannot connect with your own profile", '.from("profile_connections")']],
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/social.ts",
    functions: [
      ["createLivePost", ['.from("posts")', ".insert", 'status: "approved"']],
      ["fetchLiveFeedPosts", ['.from("posts")', '.from("post_media")', '.eq("status", "approved")', '.gte("completion_score", 70)', "return profile ? mapSupabasePostToLivePost"]],
      ["fetchLiveFeedPost", ['.from("posts")', '.eq("status", "approved")', '.from("post_media")', '.gte("completion_score", 70)', "Post author is not available"]],
      ["deleteLiveFeedPost", ["getSupabaseSocialUserId", '.from("posts")', '.eq("author_id", currentUserId)', "deleted_at"]],
      ["fetchLiveHiddenPostIds", ["withPublicationAccount(userId", 'account.client.from("post_hides")', '.eq("user_id", account.userId)']],
      ["hideLiveFeedPost", ["getSupabaseSocialUserId", '.from("post_hides").upsert']],
      ["unhideLiveFeedPost", ["getSupabaseSocialUserId", '.from("post_hides")', ".delete()"]],
      ["fetchLiveStories", ['.from("stories")', '.gt("expires_at"', '.in("id", mediaAssetIds).is("deleted_at", null)', '.gte("completion_score", 70)', "if (!profile) return null"]],
      ["fetchLiveStory", ['.from("stories")', '.eq("status", "approved")', '.gt("expires_at"', '.eq("id", story.media_asset_id).is("deleted_at", null)', '.gte("completion_score", 70)', "Story author is not available"]],
      ["createLiveStory", ['.from("stories")', ".insert", 'status: "approved"']],
      ["deleteLiveStory", ["getSupabaseSocialUserId", '.from("stories")', '.eq("author_id", currentUserId)', "deleted_at"]],
      ["fetchLiveStoryLike", ['.from("story_reactions")']],
      ["setLiveStoryLike", ['.from("story_reactions")']],
      ["sendLiveMessage", ["withMessageAccount(expectedSenderId", "You cannot message your own profile", 'rpc("send_message_idempotent"', "message_client_id", "attachment_storage_path"], undefined, "if (account.client)"],
      ["fetchLiveMessages", ["withMessageAccount(userId", "account.assertCurrent()", '.from("conversation_members")', '.from("messages")', "fetchSupabaseReadReceiptMessageIds"], undefined, "if (account.client)"],
      ["fetchLiveConversationMessages", ["withMessageAccount(userId", "account.assertCurrent()", '.from("conversation_members")', '.from("messages")', '.eq("conversation_id", conversationId)', "fetchSupabaseReadReceiptMessageIds"], undefined, "if (!account.client) throw"],
      ["markLiveConversationMessagesRead", ["withMessageAccount(userId, isCurrent", "account.assertCurrent()", '.in("id", requestedIds)', '.from("conversation_members")', '.from("messages")', '.from("message_read_receipts").upsert', '.select("message_id,user_id,read_at")'], undefined, "if (!account.client)"],
      ["fetchLiveConversations", ["withMessageAccount(userId", "account.assertCurrent()", '.from("conversation_members")', '.from("messages")', "fetchOwnReadReceiptMessageIds", "fetchSupabaseProfileSummaries", "if (!profile) return null", "headers: account.headers"], undefined, "if (account.client)"],
      ["fetchLiveMatches", ["withMessageAccount(userId", "account.assertCurrent()", '.from("matches")', '.is("unmatched_at", null)', "fetchSupabaseProfileSummaries", "if (!profile) return null"], undefined, "if (!account.client) return []"],
      ["fetchLiveMessageRequests", ["withMessageAccount(userId", "account.assertCurrent()", '.from("message_requests")', '.eq("receiver_id", account.userId)', "fetchSupabaseProfileSummaries", "if (!profile) return null", "headers: account.headers"], undefined, "if (account.client)"],
      ["createLiveMessageRequest", ["withMessageAccount(userId, isCurrent", "createSupabaseMessageRequest", "account.userId"], undefined, "if (!isSupabaseAuthEnabled())"],
      ["startLiveConversationOrCreateMessageRequest", ["withMessageAccount(userId, isCurrent", "account.assertCurrent()", 'rpc("create_dating_conversation"', "createSupabaseMessageRequest", "isUuid(data)"], undefined, "if (!account.client)"],
      ["updateLiveMessageRequest", ["withMessageAccount(userId, isCurrent", "account.assertCurrent()", '.from("message_requests")', '.eq("status", "pending")', "readSupabaseMessageRequest", "validateMessageRequestRow", 'rpc("create_dating_conversation"', "headers: account.headers"], undefined, "if (account.client)"],
      ["fetchLivePostComments", ['fetchSyntheticPostComments(postId, userId ?? "", signal)', 'fetchSupabasePostComments(postId, userId ?? "", signal)']],
      ["createLivePostComment", ["createSupabasePostComment(postId, cleanBody, userId, clientActionId)"]],
      ["deleteLivePostComment", ["deleteSupabasePostComment(postId, commentId, userId)"]],
      ["likeLivePost", ["setSupabasePostReaction(postId, userId, liked, reaction)"]],
      ["likeLivePostComment", ["likeSupabasePostComment(postId, commentId, userId, liked)"]],
      ["toggleLiveSavedItem", ["getSupabaseSocialUserId", '.from("saved_items")']],
      ["fetchLiveSavedItems", ["getSupabaseSocialUserId", '.from("saved_items")']],
      ["fetchLiveDatingActions", ["getSupabaseSocialUserId", '.from("dating_actions")']],
      ["saveLiveDatingAction", ["withMessageAccount(userId, isCurrent", "isSameLiveUserId(profileId, userId)", "account.assertCurrent()", 'account.client.functions.invoke<DatingActionResponse>("dating-action"', "headers: account.headers", "payload.data.profileId !== profileId", "payload.data.action !== action"], undefined, "if (account.client)"],
      ["removeLiveDatingAction", ["withMessageAccount(userId, isCurrent", "account.assertCurrent()", 'account.client.functions.invoke("dating-action"', 'action: "undo"', "headers: account.headers", "data.data.removed !== true"], undefined, "if (account.client)"],
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/events.ts",
    functions: [
      ["fetchLiveEvents", ["fetchSupabaseEvents", "withPublicationAccount", "expectedUserId", "account.assertCurrent()"]],
      ["fetchLiveAdminEvents", ["fetchSupabaseEvents"]],
      ["fetchLiveOwnEvents", ["withPublicationAccount(userId", '.from("events")', '.eq("organizer_id", account.userId)', 'ownerId: account.userId']],
      ["fetchLiveEvent", ["withPublicationAccount(userId", '.from("events")', 'row.status !== "approved"', "isSameLiveUserId", "Event is not available", 'requireLaunchReadyOrganizer: row.status === "approved"', "validateEventRows", "account.assertCurrent()"]],
      ["rsvpLiveEvent", ['setSupabaseEventRsvp(eventId, isRsvp, userId)']],
      ["createLiveEvent", ['.from("events")', ".insert", 'status: "pending"']],
      ["deleteLiveEvent", ["expectedUserId", "removeSupabaseEvent(eventId, expectedUserId)"]],
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/questions.ts",
    functions: [
      ["fetchLiveQuestions", ["fetchSupabaseQuestions"]],
      ["fetchLiveQuestion", ['rpc("get_visible_questions"', "Question is not available", "mapQuestionRows"]],
      ["createLiveQuestion", ['.from("questions")', ".insert", 'status: "pending"']],
      ["deleteLiveQuestion", ["getCurrentUserId", '.from("questions")', '.eq("author_id", currentUserId)', "deleted_at"]],
      ["fetchLiveQuestionAnswers", ['.from("answers")', '.eq("status", "approved")']],
      ["createLiveQuestionAnswer", ['.from("answers")', ".insert", 'status: "pending"']],
      ["deleteLiveQuestionAnswer", ["getCurrentUserId", '.from("answers")', '.eq("author_id", currentUserId)', "deleted_at"]],
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/services.ts",
    functions: [
      ["fetchLiveServiceCategories", ['.from("service_categories")']],
      ["fetchLiveServiceProviders", ["fetchSupabaseProviders"]],
      ["fetchLiveOwnServiceProviders", ["withPublicationAccount(userId", '.from("service_providers")', '.eq("owner_id", account.userId)', "account.assertCurrent()", "row.owner_id !== account.userId"]],
      ["fetchLiveServiceProvider", ['.from("service_providers")', 'row.status !== "approved"', "filterProviderRowsByLaunchReadyOwner", "Service profile is not available"]],
      ["createLiveServiceProfile", ['rpc("create_service_profile_with_offerings"', 'listingStatus: "pending_payment"']],
      ["deleteLiveServiceProvider", ["removeSupabaseService(providerId, expectedUserId)"]],
      ["fetchLiveServiceReviews", ['.from("services")', '.from("service_reviews")', '.eq("status", "approved")', '.gte("completion_score", 70)']],
      ["createLiveServiceReview", ["requireContactableServiceProvider", '.from("services")', 'rpc("submit_service_review"', 'status: review.status === "pending"']],
      ["createLiveServiceContact", ["requireContactableServiceProvider", '.from("service_contacts")', '.from("services")', '.eq("status", "approved")']],
      ["deleteLiveServiceReview", ["withPublicationAccount(userId", '.from("service_reviews")', '.eq("reviewer_id", account.userId)', "account.assertCurrent()", "deleted_at"]],
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/notifications.ts",
    functions: [
      ["fetchLiveNotifications", ["getSupabaseNotificationUserId", '.from("notifications")']],
      ["markLiveNotificationsRead", ["getSupabaseNotificationUserId", '.from("notifications")', "read_at"]],
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/settings.ts",
    functions: [
      ["fetchLiveUserPreferences", ["getSupabasePreferenceUserId", '.from("user_settings")', '.from("dating_preferences")', "fetchSupabaseHiddenProfileIds", "fetchSupabaseBlockedProfileIds"]],
      ["updateLiveUserPreferences", ["getSupabasePreferenceUserId", '.from("user_settings").upsert', '.from("dating_preferences").upsert', "syncSupabaseHiddenProfiles", "syncSupabaseBlockedProfiles"], "persistLiveUserPreferences"],
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/reports.ts",
    functions: [
      ["createLiveReport", ['.from("reports")', ".insert", "evidence_media_asset_ids"]],
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/push.ts",
    functions: [
      ["registerLivePushDevice", ["supabase.auth.getUser", '.rpc("register_push_device"', "push_installation_id", "push_permission_status"]],
      ["removeLivePushDevice", ["supabase.auth.getUser", '.rpc("disable_push_device"', "push_installation_id"]],
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/membership.ts",
    functions: [
      ["fetchLiveMembership", ["requireMembershipAccount(userId)", '.from("memberships")']],
      ["checkoutLiveMembership", ["purchaseNativeMembership", "waitForServerMembership(userId, purchase.plan)", 'throw new Error("Apple/Google purchases are not configured for this build.")'], undefined, "if (!isSupabaseAuthEnabled() || !hasConfiguredPaymentProvider())"],
      ["restoreLiveMembership", ["restoreNativeMembership", "waitForServerMembership(userId, purchase.plan)"]],
    ],
  },
];

contracts.push({
  file: "rork-2026-main/expo/lib/api/serviceRemoval.ts",
  functions: [
    ["removeSupabaseService", ['account.client.from("service_providers")', '.eq("owner_id", account.userId)', '.is("deleted_at", null)', "account.assertCurrent()", "readOwned(account, id)", ".update({ deleted_at:"], undefined, "withPublicationAccount(expectedUserId"],
  ],
});

const sourceContracts = [
  {
    file: "rork-2026-main/expo/lib/api/serviceRemoval.ts",
    markers: ["row.id !== id", "row.owner_id !== owner", "return ownedRow(data, id, account.userId)"],
  },
  {
    file: "rork-2026-main/expo/lib/api/postReactions.ts",
    markers: ['withPublicationAccount(expectedUserId', 'account.assertCurrent()', 'requireVisiblePost(account, postId)',
      'account.client.from("posts")', 'account.client.from("post_reactions")', '.eq("user_id", account.userId)',
      'onConflict: "post_id,user_id"', 'own.data === null', 'own.data.reaction === reaction', 'REACTIONS.has(reaction)'],
  },
  {
    file: "rork-2026-main/expo/lib/api/postCommentMutations.ts",
    markers: ['withPublicationAccount(expectedUserId', 'account.assertCurrent()', 'confirmPublication(',
      'account.client.from("post_comments")', 'account.client.from("post_comment_reactions")',
      '.eq("post_id", postId)', '.eq("author_id", account.userId)', 'row.body !== cleanBody',
      'row.deleted_at !== null', 'date(row.deleted_at)', 'own.data === null', 'Number.isSafeInteger(count)',
      '.eq("user_id", account.userId)', 'onConflict: "comment_id,user_id"'],
  },
  {
    file: "rork-2026-main/expo/lib/api/postComments.ts",
    markers: ['withPublicationAccount(expectedUserId', 'account.client.from("post_comments")', 'account.client.from("post_comment_reactions")',
      'await fetchCommentAuthors(', 'comments.filter((comment) => authors.has(comment.authorId))', 'row.status !== "approved"', 'row.deleted_at !== null',
      'account.assertCurrent()', 'signal?.aborted', 'row.user_id === account.userId'],
  },
  {
    file: "rork-2026-main/expo/lib/api/commentAuthors.ts",
    markers: ['account.client.from("profiles")', '.gte("completion_score", 70)', '.eq("is_synthetic_user", false)', '.is("deleted_at", null)',
      'account.client.from("profile_photos")', '.eq("is_primary", true)', '.eq("status", "approved")', 'account.client.storage.from("profile-photos")'],
  },
  {
    file: "rork-2026-main/expo/lib/api/membership.ts",
    markers: ['if (!isSupabaseAuthEnabled()) return [];', '.from("payment_receipts")', '.eq("user_id", targetUserId)'],
  },
  {
    file: "rork-2026-main/expo/lib/payments/account.ts",
    markers: ["supabase.auth.getUser", "supabase.auth.getSession", "data.user?.id !== expectedUserId", "current.session?.user.id !== expectedUserId"],
  },
  {
    file: "rork-2026-main/expo/lib/api/profiles.ts",
    markers: [
      "async function hydrateSupabasePublicProfiles",
      '.from("profile_photos")',
      '.eq("status", "approved")',
      '.is("deleted_at", null)',
      "await hydrateSupabasePublicProfiles(orderedRows)",
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/events.ts",
    markers: [
      "async function mapEventRows",
      "requireLaunchReadyOrganizer",
      '.gte("completion_score", 70)',
      "const mappedEvents: Array<Event | null>",
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/eventRemoval.ts",
    markers: ['withPublicationAccount(expectedUserId', 'account.client.from("events")',
      '.eq("organizer_id", account.userId)', '.is("deleted_at", null)',
      'row.id !== id', 'row.organizer_id !== owner', 'account.assertCurrent()', 'readOwned(account, id)'],
  },
  {
    file: "rork-2026-main/expo/lib/api/eventRsvps.ts",
    markers: ['withPublicationAccount(expectedUserId', 'account.client.from("event_rsvps")',
      '.eq("user_id", account.userId)', 'onConflict: "event_id,user_id"',
      'account.client.rpc("get_event_rsvp_summaries"', 'own.data === null',
      'own.data.user_id === account.userId', 'account.assertCurrent()',
      'requireAvailableEvent(account, eventId)', 'Number.isSafeInteger(result.attendees)'],
  },
  {
    file: "rork-2026-main/expo/lib/api/questions.ts",
    markers: [
      "async function mapQuestionRows",
      '.gte("completion_score", 70)',
      "const mappedQuestions: Array<LiveQuestion | null>",
      "async function mapAnswerRows",
      "const mappedAnswers: Array<LiveAnswer | null>",
    ],
  },
  {
    file: "rork-2026-main/expo/lib/api/services.ts",
    markers: [
      "function isLaunchReadyProviderOwner",
      "filterProviderRowsByLaunchReadyOwner",
      "profile.is_synthetic_user !== true",
      '.gte("completion_score", 70)',
    ],
  },
  {
    file: "supabase/migrations/202608050003_onboarding_media_service_fixes.sql",
    markers: [
      "create_service_profile_with_offerings",
      "insert into public.service_providers",
      "insert into public.services",
      "insert into public.service_offerings",
      "insert into public.service_gallery",
      "insert into public.service_listings",
      "'pending'",
      "'pending_payment'",
      "grant execute on function public.create_service_profile_with_offerings",
    ],
  },
];

sourceContracts.push({
  file: "rork-2026-main/expo/lib/messages/messageAccount.ts",
  markers: ["if (isSupabaseAuthEnabled())", "withPublicationAccount(userId", "account.assertCurrent()", "captureApiAuthScope()", "authenticated.user?.id !== userId"],
});

for (const contract of contracts) {
  for (const [functionName, markers, delegate, providerMarker] of contract.functions) {
    requireFunctionMarkers({
      file: contract.file,
      functionName,
      markers,
      delegate,
      providerMarker,
      note: "production app/admin launch path must stay Supabase-native",
    });
  }
}

for (const contract of sourceContracts) {
  requireSourceMarkers({
    file: contract.file,
    markers: contract.markers,
    note: "shared production visibility mapper must stay launch-ready only",
  });
}

if (failures.length > 0) {
  console.error("Supabase live surface check failed:");
  for (const failure of failures) {
    console.error(`- ${failure.file}:${failure.line} ${failure.message}`);
  }
  process.exit(1);
}

const checkedFunctions = contracts.reduce((sum, contract) => sum + contract.functions.length, 0);
console.log(`Supabase live surface check passed (${checkedFunctions} production app functions checked).`);

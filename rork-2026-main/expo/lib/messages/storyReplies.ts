import * as Crypto from "expo-crypto";
import { sendLiveMessage, type LiveMessage } from "@/lib/api/social";
import { createChatDraft, finalizeChatDraft } from "@/lib/messages/chatDraft";
import { chatComposerContextKey } from "@/lib/messages/chatComposerContext";
import { chatDraftScope } from "@/lib/messages/chatDraftProject";
import { createLocalSendAttempts } from "@/lib/messages/localSendAttempts";
import { appendLocalChatMessage } from "@/lib/messages/localThreads";
import { clearPendingLiveMessage, confirmPendingLiveMessage, loadPendingLiveMessages, preparePendingLiveMessage } from "@/lib/messages/messageOutbox";
import type { ChatMessage } from "@/types/domain";

type DraftSend = NonNullable<ReturnType<ReturnType<typeof createChatDraft>["captureSend"]>>;
type ReplyTarget = { mode: "live" | "local"; owner: string; recipient: string; scope: string; isCurrent: () => boolean };
const localAttempts = createLocalSendAttempts();

export function storyReplyDraftScope(mode: "live" | "local", owner: string, recipient: string, storyId: string): string {
  // Use an ordinary, uniquely addressed chat draft so existing recovery/export tools can open it.
  const context = chatComposerContextKey([undefined, recipient, undefined, undefined, undefined, undefined, undefined], `story-reply:${storyId}`);
  return chatDraftScope(mode, owner, recipient, context);
}

export async function recoverStoryReply(target: ReplyTarget): Promise<void> {
  const { mode, owner, recipient, scope, isCurrent } = target;
  if (!isCurrent()) return;
  if (mode === "local") {
    await localAttempts.recoverConfirmed(owner, recipient, finalizeChatDraft, isCurrent);
    return;
  }
  for (const pending of await loadPendingLiveMessages(owner, recipient)) {
    if (!isCurrent()) return;
    if (!pending.confirmed || pending.draft?.scope !== scope) continue;
    await finalizeChatDraft(pending.draft);
    if (!isCurrent()) return;
    await clearPendingLiveMessage(owner, recipient, pending.clientMessageId);
  }
}

export async function sendStoryReply(target: ReplyTarget & {
  text: string;
  synthetic: boolean;
  storyId: string;
  capture: () => DraftSend | null;
  isAccountCurrent: () => boolean;
}): Promise<{ live?: LiveMessage | null; local?: ChatMessage[] } | null> {
  const { mode, owner, recipient, scope, text, isCurrent, isAccountCurrent } = target;
  if (!isCurrent() || !text.trim()) return null;
  // Reconcile an earlier receipt before capturing a potentially stale visible draft.
  await recoverStoryReply(target);
  if (!isCurrent()) return null;
  const finish = target.capture();
  if (!finish) return null;
  const binding = await finish.persist();
  if (!isCurrent()) return null;
  if (binding.scope !== scope) throw new Error("Saved draft could not be read. Nothing was deleted.");
  if (mode === "live") {
    const pending = await preparePendingLiveMessage(owner, {
      recipientId: recipient, recipientIsSynthetic: target.synthetic,
      syntheticSourceActivityId: target.synthetic ? target.storyId : undefined, text,
    }, binding);
    if (!isCurrent()) return null;
    const live = pending.confirmed ? null : await sendLiveMessage({
      ...pending.payload, clientMessageId: pending.clientMessageId,
    }, owner, isAccountCurrent, isCurrent);
    if (!isAccountCurrent()) return null;
    await confirmPendingLiveMessage(owner, recipient, pending.clientMessageId);
    if (!isCurrent()) return null;
    await finish();
    if (!isCurrent()) return null;
    await clearPendingLiveMessage(owner, recipient, pending.clientMessageId);
    return isCurrent() ? { live } : null;
  }
  const message = await localAttempts.prepare(owner, recipient, {
    id: `local-story-reply-${Crypto.randomUUID()}`, senderId: "me", text,
    timestamp: new Date().toISOString(), read: true, type: "text",
  }, binding);
  if (!isCurrent()) return null;
  const local = await appendLocalChatMessage(owner, recipient, message, [], isCurrent);
  if (!isAccountCurrent()) return null;
  await localAttempts.confirm(owner, recipient, message.id);
  if (!isCurrent()) return null;
  await finish();
  if (!isCurrent()) return null;
  await localAttempts.complete(owner, recipient, message.id);
  return isCurrent() ? { local } : null;
}

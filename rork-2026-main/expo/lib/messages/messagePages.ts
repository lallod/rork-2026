import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { fetchLiveMessages, fetchLiveSyntheticMessagePage, fetchLiveApiMessagePage, type LiveMessage } from "@/lib/api/social";
import { queryKeys } from "@/lib/api/queryKeys";
import { compareMessageTimes, type MessageHistoryCursor } from "./messageHistory";

export type MessageHistoryPage = { messages: LiveMessage[]; nextCursor?: MessageHistoryCursor; fetchedAt?: number };
export type MessageHistoryPages = InfiniteData<MessageHistoryPage>;
export const messagePagesKey = (owner: string, peer: string, synthetic: boolean) => [...queryKeys.messages.thread(owner, peer), "history-pages", synthetic] as const;
export const messageHeadKey = (owner: string, peer: string, synthetic = false) => [...queryKeys.messages.thread(owner, peer), "latest-refresh", synthetic] as const;

export function messageHistoryRefreshInterval(pageCount: number, lastFullRefreshAt: number, now = Date.now()): number {
  return pageCount > 1 ? Math.max(1_000, 60_000 - Math.max(0, now - lastFullRefreshAt)) : 5_000;
}

export async function fetchMessageHistoryPage(owner: string, peer: string, synthetic: boolean, usesSupabase: boolean,
  before?: MessageHistoryCursor, isCurrent: () => boolean = () => true): Promise<MessageHistoryPage> {
  const page = !usesSupabase ? await fetchLiveApiMessagePage(peer, owner, { before, isCurrent })
    : synthetic ? await fetchLiveSyntheticMessagePage(peer, owner, { before, isCurrent }) : undefined;
  const messages = page?.messages ?? await fetchLiveMessages(peer, owner, synthetic, { before, isCurrent });
  const oldest = messages[0];
  const nextCursor = (page ? page.hasMore : messages.length === 200) && oldest?.conversationId
    ? { id: oldest.id, createdAt: oldest.createdAt, conversationId: oldest.conversationId } : undefined;
  return { messages, nextCursor, fetchedAt: Date.now() };
}

export function flattenMessagePages(data?: MessageHistoryPages): LiveMessage[] {
  const unique = new Map<string, LiveMessage>();
  for (const page of data?.pages ?? []) for (const message of page.messages) {
    if (!unique.has(message.id)) unique.set(message.id, message);
  }
  return [...unique.values()].sort((a, b) => compareMessageTimes(a.createdAt, b.createdAt)
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function mergeMessageHistoryHead(previous: MessageHistoryPages, head: MessageHistoryPage): MessageHistoryPages {
  const old = flattenMessagePages(previous);
  const first = head.messages[0];
  if (!head.nextCursor || !first) return { pages: [head], pageParams: [undefined] };
  const compare = (a: LiveMessage, b: LiveMessage) => compareMessageTimes(a.createdAt, b.createdAt)
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const byId = new Map(old.map(message => [message.id, message]));
  let overlap = false;
  for (const message of head.messages) {
    const cached = byId.get(message.id);
    if (!cached) continue;
    if (cached.conversationId !== message.conversationId || compare(cached, message) !== 0) {
      throw new Error("Could not load messages. Try again.");
    }
    overlap = true;
  }
  // A limited, non-overlapping response cannot prove that there is no gap.
  if (!overlap || old.some(message => message.conversationId !== first.conversationId)) {
    throw new Error("Could not load messages. Try again.");
  }
  const messages = [...old.filter(message => compare(message, first) < 0), ...head.messages];
  const pages: MessageHistoryPage[] = [];
  const pageParams: (MessageHistoryCursor | undefined)[] = [];
  const hadOlder = Boolean(previous.pages[previous.pages.length - 1]?.nextCursor);
  for (let end = messages.length; end > 0; end -= 200) {
    const rows = messages.slice(Math.max(0, end - 200), end);
    const oldest = rows[0];
    pageParams.push(pages[pages.length - 1]?.nextCursor);
    pages.push({ messages: rows, nextCursor: end > 200 || hadOlder
      ? { id: oldest.id, createdAt: oldest.createdAt, conversationId: oldest.conversationId! } : undefined });
  }
  return { pages, pageParams };
}

export async function refreshMessageHistoryHead(client: QueryClient, owner: string, peer: string,
  isCurrent: () => boolean, synthetic = false, usesSupabase = true): Promise<boolean> {
  const key = messagePagesKey(owner, peer, synthetic);
  const snapshot = client.getQueryData<MessageHistoryPages>(key);
  if (!isCurrent() || !snapshot?.pages.length || client.getQueryState(key)?.status === "error"
    || client.isFetching({ queryKey: key, exact: true })) return false;
  const head = await fetchMessageHistoryPage(owner, peer, synthetic, usesSupabase, undefined, isCurrent);
  if (!isCurrent()) throw new Error("Could not load messages. Try again.");
  // Do not overwrite sends, receipts, older-page loads or a full refresh completed in flight.
  if (client.getQueryData(key) !== snapshot || client.getQueryState(key)?.status === "error"
    || client.isFetching({ queryKey: key, exact: true })) return false;
  const next = mergeMessageHistoryHead(snapshot, head);
  client.setQueryData<MessageHistoryPages>(key, next);
  return true;
}

export function messageDayStarts(messages: LiveMessage[], hasOlder: boolean, timeZone?: string): Map<string, string> {
  const starts = new Map<string, string>();
  const formatter = timeZone ? new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }) : null;
  const day = (value: string) => formatter ? formatter.format(new Date(value)) : new Date(value).toDateString();
  messages.forEach((message, index) => {
    if (index === 0 ? !hasOlder : day(message.createdAt) !== day(messages[index - 1].createdAt)) {
      starts.set(message.id, message.createdAt);
    }
  });
  return starts;
}

export function cachePagedMessage(client: QueryClient, owner: string, peer: string, message: LiveMessage) {
  client.setQueriesData<MessageHistoryPages>({ queryKey: [...queryKeys.messages.thread(owner, peer), "history-pages"] }, previous => {
    if (!previous?.pages.length || previous.pages.some(page => page.messages.some(row => row.id === message.id))) return previous;
    return { ...previous, pages: previous.pages.map((page, index) => index === 0 ? { ...page, messages: [...page.messages, message] } : page) };
  });
}

export function cachePagedReadReceipts(client: QueryClient, owner: string, peer: string, ids: Set<string>, conversationId?: string) {
  client.setQueriesData<MessageHistoryPages>({ queryKey: [...queryKeys.messages.thread(owner, peer), "history-pages"] }, previous => previous && ({
    ...previous, pages: previous.pages.map(page => ({ ...page, messages: page.messages.map(message =>
      ids.has(message.id) && (!conversationId || message.conversationId === conversationId) ? { ...message, read: true } : message) })),
  }));
}

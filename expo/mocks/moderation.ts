export type ModerationStatus = "open" | "in_review" | "resolved" | "dismissed";
export type ModerationCategory = "profile" | "post" | "group" | "event" | "message";
export type ModerationSeverity = "low" | "medium" | "high";

export interface ModerationItem {
  id: string;
  category: ModerationCategory;
  title: string;
  reason: string;
  reportedBy: string;
  reportedAt: string;
  severity: ModerationSeverity;
  status: ModerationStatus;
  target: string;
}

export const mockModerationQueue: ModerationItem[] = [
  {
    id: "m1",
    category: "profile",
    title: "Suspicious profile photos",
    reason: "Photos may not match real user identity.",
    reportedBy: "Naz B.",
    reportedAt: "2h ago",
    severity: "high",
    status: "open",
    target: "@karwan_94",
  },
  {
    id: "m2",
    category: "post",
    title: "Hate speech reported",
    reason: "Comment on cultural post flagged by 3 users.",
    reportedBy: "Rezan K.",
    reportedAt: "5h ago",
    severity: "high",
    status: "in_review",
    target: "Post #4821",
  },
  {
    id: "m3",
    category: "group",
    title: "Spam links in private group",
    reason: "Repeated promotional links from new member.",
    reportedBy: "Dara H.",
    reportedAt: "1d ago",
    severity: "medium",
    status: "open",
    target: "Kurdish Singles Oslo",
  },
  {
    id: "m4",
    category: "event",
    title: "Misleading event location",
    reason: "Address doesn't match map pin.",
    reportedBy: "Karwan S.",
    reportedAt: "2d ago",
    severity: "low",
    status: "open",
    target: "Kurdish Cooking Workshop",
  },
  {
    id: "m5",
    category: "message",
    title: "Harassment in DMs",
    reason: "User reported repeated unwanted messages.",
    reportedBy: "Lana M.",
    reportedAt: "3d ago",
    severity: "high",
    status: "resolved",
    target: "Conversation #221",
  },
  {
    id: "m6",
    category: "profile",
    title: "Underage suspicion",
    reason: "Profile claims age 17 in bio text.",
    reportedBy: "System",
    reportedAt: "4d ago",
    severity: "high",
    status: "in_review",
    target: "@new_user_22",
  },
];

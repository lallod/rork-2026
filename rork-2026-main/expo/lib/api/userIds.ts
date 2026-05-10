export function toLiveUserId(userId?: string | null) {
  if (!userId || userId === "me" || userId === "self") {
    return "u1";
  }

  if (/^\d+$/.test(userId)) {
    return `u${userId}`;
  }

  return userId;
}

export function toDisplayUserId(userId: string) {
  return userId.replace(/^u/, "");
}

export function isSameLiveUserId(left?: string | null, right?: string | null) {
  if (!left || !right) {
    return false;
  }

  return toLiveComparableId(left) === toLiveComparableId(right);
}

function toLiveComparableId(userId: string) {
  const liveUserId = toLiveUserId(userId);
  return liveUserId.startsWith("u") ? liveUserId : `u${liveUserId}`;
}

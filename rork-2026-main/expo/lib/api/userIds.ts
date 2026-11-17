export function toLiveUserId(userId?: string | null) {
  if (!userId || userId === "me" || userId === "self") {
    return "u1";
  }

  if (/^\d+$/.test(userId)) {
    return `u${Number(userId) + 1}`;
  }

  return userId;
}

export function toDisplayUserId(userId: string) {
  const liveMatch = userId.match(/^u(\d+)$/);
  if (!liveMatch) {
    return userId;
  }

  const numericId = Number(liveMatch[1]);
  return numericId <= 1 ? userId : String(numericId - 1);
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

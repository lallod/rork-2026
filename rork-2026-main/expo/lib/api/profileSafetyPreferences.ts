import { withPublicationAccount, type PublicationAccount } from "@/lib/api/publicationAccount";

type SafetyChoice = "hide" | "block";

const columns = {
  hide: { table: "profile_hides", owner: "viewer_id", target: "hidden_user_id" },
  block: { table: "blocks", owner: "blocker_id", target: "blocked_id" },
} as const;

function readIds(data: unknown, key: string): string[] {
  if (!Array.isArray(data) || data.some((row) => !row || typeof row[key] !== "string" || !row[key].trim())) {
    throw new Error("Invalid profile safety preference response.");
  }
  return [...new Set(data.map((row) => row[key] as string))];
}

async function readChoices(account: PublicationAccount, choice: SafetyChoice) {
  const { table, owner, target } = columns[choice];
  account.assertCurrent();
  const [members, synthetic] = await Promise.all([
    account.client.from(table).select(target).eq(owner, account.userId).is("deleted_at", null),
    account.client.rpc("beta_synthetic_user_profile_ids", { interaction_type_value: choice }),
  ]);
  account.assertCurrent();
  if (members.error) throw members.error;
  if (synthetic.error) throw synthetic.error;
  return { members: readIds(members.data, target), synthetic: readIds(synthetic.data, "profile_id") };
}

export function fetchProfileSafetyIds(userId: string, choice: SafetyChoice): Promise<string[]> {
  return withPublicationAccount(userId, async (account) => {
    const ids = await readChoices(account, choice);
    return [...new Set([...ids.members, ...ids.synthetic])];
  });
}

export function syncProfileSafetyIds(userId: string, choice: SafetyChoice, nextIds: string[]): Promise<void> {
  return withPublicationAccount(userId, async (account) => {
    const current = await readChoices(account, choice);
    const next = new Set(nextIds.filter((id) => typeof id === "string" && id.trim() && id !== userId));
    const existing = new Set([...current.members, ...current.synthetic]);
    const additions = [...next].filter((id) => !existing.has(id));
    const removals = [...existing].filter((id) => !next.has(id));
    const syntheticIds = new Set(current.synthetic);

    // AI profiles are not ordinary profile foreign keys. Classify new targets before any write.
    for (let offset = 0; offset < additions.length; offset += 100) {
      const batch = additions.slice(offset, offset + 100);
      account.assertCurrent();
      const { data, error } = await account.client.rpc("beta_synthetic_profile_engagement", { profile_ids: batch });
      account.assertCurrent();
      if (error) throw error;
      for (const id of readIds(data, "profile_id")) {
        if (!batch.includes(id)) throw new Error("Invalid profile safety target response.");
        syntheticIds.add(id);
      }
    }

    for (const [ids, enabled] of [[additions, true], [removals, false]] as const) {
      for (const id of ids.filter((target) => syntheticIds.has(target))) {
        account.assertCurrent();
        const { data, error } = await account.client.rpc("set_beta_synthetic_profile_interaction", {
          profile_id_value: id, interaction_type_value: choice, enabled_value: enabled,
        });
        account.assertCurrent();
        if (error) throw error;
        if (!data || data.profileId !== id || data.interactionType !== choice || data.enabled !== enabled
          || !Number.isSafeInteger(data.count) || data.count < 0) {
          throw new Error("Invalid AI test profile interaction response.");
        }
      }
    }

    const { table, owner, target } = columns[choice];
    const memberAdds = additions.filter((id) => !syntheticIds.has(id));
    const memberRemovals = removals.filter((id) => !syntheticIds.has(id));
    if (memberAdds.length) {
      account.assertCurrent();
      const { error } = await account.client.from(table).upsert(
        memberAdds.map((id) => ({ [owner]: userId, [target]: id, deleted_at: null })),
        { onConflict: `${owner},${target}` },
      );
      account.assertCurrent();
      if (error) throw error;
    }
    if (memberRemovals.length) {
      account.assertCurrent();
      const { error } = await account.client.from(table).update({ deleted_at: new Date().toISOString() })
        .eq(owner, userId).in(target, memberRemovals);
      account.assertCurrent();
      if (error) throw error;
    }
  });
}

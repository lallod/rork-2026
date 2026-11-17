import { isSupabaseAuthEnabled, supabase } from "@/lib/supabase/client";
import { isProfileChoiceIconName, type ProfileChoiceOption } from "@/lib/profile/profileOptions";

export type LiveProfileOptionGroup = {
  slug: string;
  label: string;
  options: ProfileChoiceOption[];
};

type FallbackOptionGroup = {
  title: string;
  options: readonly (ProfileChoiceOption | string)[];
};

function normalizeFallbackOptions(options: readonly (ProfileChoiceOption | string)[]): ProfileChoiceOption[] {
  return options.map((option) => typeof option === "string" ? { label: option, value: option } : option);
}

export function profileOptionsForGroup(
  groups: LiveProfileOptionGroup[],
  groupSlug: string,
  fallbackOptions: readonly (ProfileChoiceOption | string)[],
  valueMode: "label" | "value" = "label",
): ProfileChoiceOption[] {
  const liveOptions = groups.find((group) => group.slug === groupSlug)?.options ?? [];
  if (liveOptions.length === 0) {
    return normalizeFallbackOptions(fallbackOptions);
  }

  return liveOptions.map((option) => ({
    label: option.label,
    value: valueMode === "value" ? option.value : option.label,
    keywords: option.keywords,
    icon: option.icon,
  }));
}

export function profileInterestGroupsFromMasterData(groups: LiveProfileOptionGroup[], fallbackGroups: readonly FallbackOptionGroup[]) {
  const liveInterestGroups = [
    "interest_kurdish_culture",
    "interest_kurdish_food",
    "interest_kurdish_music_dance",
    "interest_general",
  ]
    .map((slug) => groups.find((group) => group.slug === slug))
    .filter((group): group is LiveProfileOptionGroup => Boolean(group && group.options.length > 0))
    .map((group) => ({
      title: group.label,
      options: group.options.map((option) => ({
        ...option,
        value: option.label,
      })),
    }));

  return liveInterestGroups.length > 0
    ? liveInterestGroups
    : fallbackGroups.map((group) => ({
        title: group.title,
        options: normalizeFallbackOptions(group.options),
      }));
}

export async function fetchLiveProfileOptionGroups(): Promise<LiveProfileOptionGroup[]> {
  if (!isSupabaseAuthEnabled()) {
    return [];
  }

  const [{ data: groupsData, error: groupsError }, { data: optionsData, error: optionsError }] = await Promise.all([
    supabase
      .from("profile_option_groups")
      .select("slug,label")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("label", { ascending: true }),
    supabase
      .from("profile_options")
      .select("group_slug,value,label,keywords,metadata")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("label", { ascending: true }),
  ]);

  if (groupsError) throw groupsError;
  if (optionsError) throw optionsError;

  const optionsByGroup = new Map<string, ProfileChoiceOption[]>();
  for (const row of (optionsData ?? []) as Array<{
    group_slug: string | null;
    value: string | null;
    label: string | null;
    keywords: string[] | null;
    metadata: Record<string, unknown> | null;
  }>) {
    const groupSlug = row.group_slug?.trim();
    const value = row.value?.trim();
    const label = row.label?.trim();
    if (!groupSlug || !value || !label) {
      continue;
    }
    const current = optionsByGroup.get(groupSlug) ?? [];
    const icon = isProfileChoiceIconName(row.metadata?.icon) ? row.metadata.icon : undefined;
    current.push({ value, label, keywords: row.keywords ?? undefined, icon });
    optionsByGroup.set(groupSlug, current);
  }

  return ((groupsData ?? []) as Array<{ slug: string | null; label: string | null }>)
    .map((group) => ({
      slug: group.slug?.trim() ?? "",
      label: group.label?.trim() ?? "",
      options: optionsByGroup.get(group.slug?.trim() ?? "") ?? [],
    }))
    .filter((group) => Boolean(group.slug && group.label));
}

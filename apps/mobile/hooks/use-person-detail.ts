import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { isBlockedPersonCard, isBlockedPersonReference } from "@/lib/blocked-content";
import { handleToggleProfileConnect, handleToggleProfileFollow, handleToggleSavedEntry } from "@/services/actions";
import { fetchPersonDetail } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";
import { getPersonStatusBadges } from "@/lib/status-badges";
import { useSavedItems } from "@/hooks/use-saved-items";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";

export function usePersonDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const setModerationTarget = useAppStore((state) => state.setModerationTarget);
  const { data: visibleSavedItems } = useSavedItems();
  const followedProfileIds = useAppStore((state) => state.followedProfileIds);
  const connectedProfileIds = useAppStore((state) => state.connectedProfileIds);
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const language = useAppStore((state) => state.language);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);

  const personQuery = useQuery({
    queryKey: ["person-detail", id],
    queryFn: () => fetchPersonDetail(id!),
    enabled: !!id
  });

  const isBlocked = Boolean(id && isBlockedPersonReference(blockedUserIds, id));
  const person = personQuery.data && !isBlockedPersonCard(blockedUserIds, personQuery.data) ? personQuery.data : undefined;
  const savedProfileIds =
    visibleSavedItems?.filter((item) => item.entityType === "person" || item.entityType === "profile").map((item) => item.entityId) ?? [];
  const isSaved = person ? savedProfileIds.includes(person.profile.id) : false;
  const visibleFollowedProfileIds = ALLOW_LOCAL_DATA_FALLBACK ? followedProfileIds : [];
  const visibleConnectedProfileIds = ALLOW_LOCAL_DATA_FALLBACK ? connectedProfileIds : [];
  const isFollowed = person ? visibleFollowedProfileIds.includes(person.profile.id) : false;
  const isConnected = person ? visibleConnectedProfileIds.includes(person.profile.id) : false;
  const personBadges = person
    ? getPersonStatusBadges(person, {
        city,
        country,
        language,
        followedProfileIds: visibleFollowedProfileIds,
        connectedProfileIds: visibleConnectedProfileIds,
        savedProfileIds
      })
    : [];

  function connectPerson() {
    if (!person) {
      return;
    }

    void handleToggleProfileConnect(person.profile.id);
  }

  function followPerson() {
    if (!person) {
      return;
    }

    void handleToggleProfileFollow(person.profile.id);
  }

  function toggleSavePerson() {
    if (!person) {
      return;
    }

    void handleToggleSavedEntry({ userId: "self", entityType: "person", entityId: person.profile.id });
  }

  function reportPerson() {
    if (!person) {
      return;
    }

    setModerationTarget({ entityType: "profile", entityId: person.profile.id, label: person.profile.name });
    router.push("/moderation/report");
  }

  function blockPerson() {
    if (!person) {
      return;
    }

    setModerationTarget({ entityType: "profile", entityId: person.profile.id, label: person.profile.name });
    router.push("/moderation/block");
  }

  return {
    blockPerson,
    connectPerson,
    followPerson,
    id,
    isBlocked,
    isConnected,
    isFollowed,
    isSaved,
    person,
    personBadges,
    personQuery,
    reportPerson,
    toggleSavePerson
  };
}

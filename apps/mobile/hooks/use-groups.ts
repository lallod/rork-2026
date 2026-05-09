import { useQuery } from "@tanstack/react-query";
import { fetchGroups } from "@/services/mock-api";

export function useGroups() {
  return useQuery({
    queryKey: ["groups"],
    queryFn: fetchGroups
  });
}
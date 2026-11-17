import { useQuery } from "@tanstack/react-query";
import { fetchFeed } from "@/services/mock-api";

export function useFeed() {
  return useQuery({
    queryKey: ["feed"],
    queryFn: fetchFeed
  });
}
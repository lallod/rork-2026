import { useQuery } from "@tanstack/react-query";
import { fetchThreads } from "@/services/mock-api";

export function useChatThreads() {
  return useQuery({
    queryKey: ["threads"],
    queryFn: fetchThreads
  });
}
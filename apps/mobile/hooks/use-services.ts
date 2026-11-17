import { useQuery } from "@tanstack/react-query";
import { ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { fetchServices } from "@/services/mock-api";
import { useAppStore } from "@/store/app-store";

export function useServices() {
  const city = useAppStore((state) => state.city);
  const draftedServices = useAppStore((state) => state.draftedServices);

  const query = useQuery({
    queryKey: ["services", city],
    queryFn: fetchServices
  });

  return {
    ...query,
    data: [...(ALLOW_LOCAL_DATA_FALLBACK ? draftedServices : []), ...(query.data ?? [])].filter((service, index, services) => services.findIndex((item) => item.id === service.id) === index)
  };
}

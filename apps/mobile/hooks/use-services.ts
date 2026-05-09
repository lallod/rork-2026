import { useQuery } from "@tanstack/react-query";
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
    data: [...draftedServices, ...(query.data ?? [])].filter((service, index, services) => services.findIndex((item) => item.id === service.id) === index)
  };
}

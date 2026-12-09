import React from "react";
import type { ServiceProvider } from "@/types/domain";
import { MemberTranslationField } from "./MemberTranslationField";
import { ServiceOfferingTranslation } from "./ServiceOfferingTranslation";

export function ServiceDurationText({ service, providerId, ownerId, index, isSynthetic, translation, children }: {
  service: ServiceProvider["servicesOffered"][number];
  providerId: string;
  ownerId?: string; index?: number; isSynthetic?: boolean;
  translation: { memberId: string; eligible: boolean; isAccessible: () => boolean };
  children: (text: string) => React.ReactNode;
}) {
  if (!service.duration?.trim()) return null;
  if (isSynthetic) return <ServiceOfferingTranslation service={service} providerId={providerId} ownerId={ownerId}
    index={index} isSynthetic field="duration_label" translation={translation} compact>{children}</ServiceOfferingTranslation>;
  return <MemberTranslationField {...translation} kind={service.translationSource?.kind ?? "service-offering"}
    id={service.translationSource?.id ?? ""} parentId={providerId} field="duration_label" original={service.duration}
    eligible={translation.eligible && service.translationSource?.providerId === providerId} compact>
    {children}
  </MemberTranslationField>;
}

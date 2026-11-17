import React from "react";
import type { ServiceProvider } from "@/types/domain";
import { MemberTranslationField } from "./MemberTranslationField";
import { SyntheticServiceTranslation } from "./SyntheticServiceTranslation";

type BioProps = Omit<React.ComponentProps<typeof MemberTranslationField>, "kind" | "field"> & { isSynthetic?: boolean };
export function ServiceBioTranslation(props: BioProps) {
  return props.isSynthetic ? <SyntheticServiceTranslation {...props} kind="synthetic-service" field="bio"
    ownerId={props.parentId ?? ""} providerId={props.id} providerOwnerId={props.parentId ?? ""} />
    : <MemberTranslationField {...props} kind="service-provider" field="bio" />;
}

export function ServiceOfferingTranslation({ service, providerId, ownerId, index, isSynthetic, field, translation, children, compact }: {
  service: ServiceProvider["servicesOffered"][number]; providerId: string; ownerId?: string; index?: number; isSynthetic?: boolean;
  field: "name" | "duration_label"; compact?: boolean;
  translation: { memberId: string; eligible: boolean; isAccessible: () => boolean }; children: (text: string) => React.ReactNode;
}) {
  const original = field === "name" ? service.name : service.duration ?? "";
  if (isSynthetic) return <SyntheticServiceTranslation {...translation} kind="synthetic-service" id={providerId}
    ownerId={ownerId ?? ""} providerId={providerId} providerOwnerId={ownerId ?? ""}
    field={`offering_${index}_${field === "name" ? "name" : "duration"}`} original={original} compact={compact}>
    {children}
  </SyntheticServiceTranslation>;
  return <MemberTranslationField {...translation} kind={service.translationSource?.kind ?? "service-offering"}
    id={service.translationSource?.id ?? ""} parentId={providerId} field={field === "name" ? service.translationSource?.field ?? "name" : field}
    original={original} eligible={translation.eligible && service.translationSource?.providerId === providerId} compact={compact}>
    {children}
  </MemberTranslationField>;
}

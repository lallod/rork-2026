import React from "react";
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, type LucideProps } from "lucide-react-native";
import { useLanguage } from "@/contexts/LanguageContext";

export default function BackIcon({ chevron = false, ...props }: LucideProps & { chevron?: boolean }) {
  const { isRTL } = useLanguage();
  const Icon = chevron ? (isRTL ? ChevronRight : ChevronLeft) : (isRTL ? ArrowRight : ArrowLeft);
  return <Icon {...props} />;
}

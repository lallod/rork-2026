import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { useTheme } from "@/hooks/use-theme";

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const { colors } = useTheme();

  return (
    <DetailSectionCard
      backgroundColor={colors.card}
      borderColor={colors.border}
      title={title}
      titleColor={colors.text}
      description={description}
      descriptionColor={colors.muted}
      centered
    >
      {actionLabel && onAction ? (
        <ActionPillButton
          label={actionLabel}
          onPress={() => onAction()}
          backgroundColor={colors.accent}
          textColor="#FFFFFF"
          fullWidth={false}
        />
      ) : null}
    </DetailSectionCard>
  );
}

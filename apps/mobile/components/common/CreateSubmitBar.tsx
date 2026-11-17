import { ActionPillButton } from "@/components/common/ActionPillButton";

type CreateSubmitBarProps = {
  label: string;
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
  accentColor: string;
  borderColor: string;
};

export function CreateSubmitBar({
  label,
  disabled = false,
  busy = false,
  onPress,
  accentColor,
  borderColor
}: CreateSubmitBarProps) {
  return (
    <ActionPillButton
      label={label}
      backgroundColor={disabled ? borderColor : accentColor}
      textColor="#FFFFFF"
      disabled={disabled}
      busy={busy}
      onPress={onPress}
    />
  );
}

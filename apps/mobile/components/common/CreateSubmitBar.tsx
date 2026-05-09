import { ActionPillButton } from "@/components/common/ActionPillButton";

type CreateSubmitBarProps = {
  label: string;
  disabled: boolean;
  onPress: () => void;
  accentColor: string;
  borderColor: string;
};

export function CreateSubmitBar({
  label,
  disabled,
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
      onPress={onPress}
    />
  );
}

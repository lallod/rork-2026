export * from "./member-translation-chat-extras-ports";
export { default } from "./member-translation-chat-extras-ports";
import { useLanguage as useBaseLanguage } from "./member-translation-fields-ports";
import { translate } from "../../rork-2026-main/expo/lib/i18n";
export function useLanguage() {
  const base = useBaseLanguage();
  return { ...base, t: (text: string, params?: Record<string, string | number>) => translate(text, params, base.language) };
}

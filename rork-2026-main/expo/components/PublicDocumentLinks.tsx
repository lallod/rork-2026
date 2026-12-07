import { useMemo } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { Link } from "expo-router";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import type { ThemeColors } from "@/constants/colors";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { getPublicDocumentUrl, openPublicDocument, PUBLIC_DOCUMENTS } from "@/lib/legal/publicDocuments";
import { showAppAlert } from "@/lib/ui/alerts";

// React Native Web needs hrefAttrs when Expo Link delegates to a touchable.
const publicDocumentWebProps = Platform.OS === "web"
  ? { hrefAttrs: { target: "_blank", rel: "noopener noreferrer" } }
  : {};

export default function PublicDocumentLinks({ testIDPrefix }: { testIDPrefix: string }) {
  const { colors } = useTheme();
  const { language } = useLanguage();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const showDocumentError = () => showAppAlert("Document unavailable", "Could not open this document. Please try again later.");

  return (
    <View style={styles.container}>
      <View style={styles.footerLinks}>
        {PUBLIC_DOCUMENTS.map((document) => {
          const url = getPublicDocumentUrl(document.id);
          const content = <Text style={styles.footerLinkText}>{document.label}</Text>;
          if (!url) return (
            <TouchableOpacity key={document.id} testID={`${testIDPrefix}-document-${document.id}`} accessibilityRole="button" style={styles.footerLink} onPress={showDocumentError}>
              {content}
            </TouchableOpacity>
          );
          return (
            <Link key={document.id} href={url} target="_blank" rel="noopener noreferrer" asChild onPress={(event) => {
              if (Platform.OS !== "web") {
                event.preventDefault();
                void openPublicDocument(document.id).catch(showDocumentError);
              }
            }}>
              <TouchableOpacity {...publicDocumentWebProps} testID={`${testIDPrefix}-document-${document.id}`} accessibilityRole="link" accessibilityHint="Opens a public document in your browser" style={styles.footerLink}>
                {content}
              </TouchableOpacity>
            </Link>
          );
        })}
      </View>
      {language !== "en" ? <Text style={styles.footerDocumentNote}>Public documents are currently available in English.</Text> : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { width: "100%", gap: 4 },
  footerLinks: { width: "100%", flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 4 },
  footerLink: { minWidth: 48, minHeight: 48, maxWidth: "100%", paddingHorizontal: 12, paddingVertical: 10, alignItems: "center", justifyContent: "center" },
  footerLinkText: { flexShrink: 1, color: colors.primary, fontSize: 12, lineHeight: 22, textAlign: "center", textDecorationLine: "underline" },
  footerDocumentNote: { color: colors.mutedForeground, fontSize: 12, lineHeight: 20, textAlign: "center" },
});

import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { I18nManager, Platform } from "react-native";
import { useSoraniFonts } from "@/lib/i18n/useSoraniFonts";
import { showAppAlert } from "@/lib/ui/alerts";
import { appLanguagePacks } from "@/lib/i18n/appLanguagePacks";
import {
  APP_LANGUAGE_STORAGE_KEY,
  getAppLanguageDefinition,
  isRtlLanguage,
  normalizeAppLanguage,
  setActiveLanguage,
  translate,
  type AppLanguage,
} from "@/lib/i18n";

type LanguageContextValue = {
  language: AppLanguage;
  isRTL: boolean;
  isReady: boolean;
  fontsReady: boolean;
  translationRevision: number;
  setLanguage: (language: AppLanguage) => Promise<void>;
  t: (source: string, params?: Record<string, string | number>) => string;
};

const defaultLanguageContext: LanguageContextValue = {
  language: "en",
  isRTL: false,
  isReady: false,
  fontsReady: false,
  translationRevision: 0,
  setLanguage: async () => undefined,
  t: (source, params) => translate(source, params, "en"),
};

const LanguageContext = createContext<LanguageContextValue>(defaultLanguageContext);

function applyDocumentDirection(language: AppLanguage) {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  const definition = getAppLanguageDefinition(language);
  document.documentElement.lang = definition.htmlLanguage;
  document.documentElement.dir = definition.direction;
  document.body.dir = document.documentElement.dir;
}

function enableNativeRtlSupport() {
  if (Platform.OS === "web") return;
  I18nManager.allowRTL(true);
  I18nManager.swapLeftAndRightInRTL?.(true);
}

export function LanguageProvider({ children }: React.PropsWithChildren) {
  const { fontsReady, fontError } = useSoraniFonts();
  const [language, setLanguageState] = useState<AppLanguage>("en");
  const [hasLoadedLanguage, setHasLoadedLanguage] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [packRevision, setPackRevision] = useState(appLanguagePacks.getRevision);
  const mounted = useRef(false);
  const revision = useRef(0);
  const writes = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    mounted.current = true;
    let stopped = false;
    const initialRevision = revision.current;
    const finish = (stored: string | null) => {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      if (initialRevision === revision.current) {
        const nextLanguage = normalizeAppLanguage(stored);
        setActiveLanguage(nextLanguage);
        setLanguageState(nextLanguage);
        applyDocumentDirection(nextLanguage);
        enableNativeRtlSupport();
      }
      setHasLoadedLanguage(true);
    };
    const timer = setTimeout(() => finish(null), 3_000);
    void (async () => {
      try { finish(await AsyncStorage.getItem(APP_LANGUAGE_STORAGE_KEY)); }
      catch { finish(null); }
    })();
    return () => {
      stopped = true;
      mounted.current = false;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => appLanguagePacks.subscribe(() => setPackRevision(appLanguagePacks.getRevision())), []);

  useEffect(() => {
    if (!hasLoadedLanguage) return;
    // Packages never hold the existing navigation/font readiness gate.
    return appLanguagePacks.start(language);
  }, [hasLoadedLanguage, language]);

  useEffect(() => {
    // Readiness is latched: later language changes must not remount navigation.
    if (isReady || !hasLoadedLanguage) return;
    if (language !== "ckb" || fontsReady || fontError) {
      setIsReady(true);
      return;
    }
    const timer = setTimeout(() => setIsReady(true), 2_000);
    return () => clearTimeout(timer);
  }, [fontError, fontsReady, hasLoadedLanguage, isReady, language]);

  const setLanguage = useCallback(async (requestedLanguage: AppLanguage) => {
    if (!mounted.current) return;
    const nextLanguage = normalizeAppLanguage(requestedLanguage);
    const choiceRevision = ++revision.current;
    setActiveLanguage(nextLanguage);
    setLanguageState(nextLanguage);
    applyDocumentDirection(nextLanguage);
    enableNativeRtlSupport();
    setHasLoadedLanguage(true);
    const write = writes.current.then(async () => {
      if (mounted.current) await AsyncStorage.setItem(APP_LANGUAGE_STORAGE_KEY, nextLanguage);
    });
    writes.current = write.catch(() => undefined);
    try {
      await write;
    } catch {
      if (mounted.current && choiceRevision === revision.current) {
        showAppAlert(
          translate("Language not saved", undefined, nextLanguage),
          translate("Your language is active for this session, but could not be saved on this device.", undefined, nextLanguage),
        );
      }
    }
  }, []);

  const value = useMemo<LanguageContextValue>(() => ({
    language,
    isRTL: isRtlLanguage(language),
    isReady,
    fontsReady,
    translationRevision: packRevision,
    setLanguage,
    t: (source, params) => translate(source, params, language),
  }), [fontsReady, isReady, language, packRevision, setLanguage]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}

import { useState, useEffect, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import createContextHook from '@nkzw/create-context-hook';
import { ThemeColors, ThemeName, themes, KurdLoveLight } from '@/constants/colors';

const THEME_STORAGE_KEY = 'app_theme';
type StoredThemeName = ThemeName | 'friendzy';

function normalizeThemeName(value: StoredThemeName | null | undefined): ThemeName {
  if (value === 'midnight') return 'midnight';
  return 'kurdlove';
}

export const [ThemeProvider, useTheme] = createContextHook(() => {
  const [colors, setColors] = useState<ThemeColors>(KurdLoveLight);
  const [themeName, setThemeName] = useState<ThemeName>('kurdlove');
  const queryClient = useQueryClient();

  const themeQuery = useQuery({
    queryKey: ['theme'],
    queryFn: async () => {
      const stored = await AsyncStorage.getItem(THEME_STORAGE_KEY);
      return normalizeThemeName(stored as StoredThemeName | null);
    },
  });

  useEffect(() => {
    if (themeQuery.data) {
      const validName = normalizeThemeName(themeQuery.data as StoredThemeName);
      setThemeName(validName);
      setColors(themes[validName]);
    }
  }, [themeQuery.data]);

  const themeMutation = useMutation({
    mutationFn: async (name: ThemeName) => {
      await AsyncStorage.setItem(THEME_STORAGE_KEY, name);
      return name;
    },
    onSuccess: (name) => {
      queryClient.setQueryData(['theme'], name);
    },
  });

  const { mutate } = themeMutation;

  const setTheme = useCallback((name: ThemeName) => {
    setThemeName(name);
    setColors(themes[name]);
    mutate(name);
  }, [mutate]);

  return {
    colors,
    themeName,
    setTheme,
    isLoading: themeQuery.isLoading,
  };
});

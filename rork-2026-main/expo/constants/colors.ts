export interface ThemeColors {
  background: string;
  foreground: string;
  card: string;
  secondary: string;
  primary: string;
  accent: string;
  mutedForeground: string;
  border: string;
  destructive: string;
  success: string;
  warning: string;
  info: string;
  ring: string;
  glass: string;
  glassBorder: string;
  cardAlt: string;
  cardBorder: string;
  overlay: string;
  textSecondary: string;
  tabInactive: string;
  onlineGreen: string;
  superlike: string;
  nope: string;
  like: string;
  gold: string;
  premiumPurple: string;
  glassLight: string;
  glassMedium: string;
  shadowColor: string;
  isDark: boolean;
  blurTint: 'dark' | 'light';
  statusBar: 'light' | 'dark';
  primaryButtonText: string;
}

export const KurdLoveLight: ThemeColors = {
  background: '#F5F7F4',
  foreground: '#202720',
  card: '#FFFFFF',
  secondary: '#F0F4F0',
  primary: '#205C40',
  accent: '#A93132',
  mutedForeground: '#5F6962',
  border: '#DCE3DD',
  destructive: '#B42318',
  success: '#217354',
  warning: '#9A6700',
  info: '#2F7E9E',
  ring: '#205C40',
  glass: 'rgba(245,247,244,0.94)',
  glassBorder: 'rgba(32,92,64,0.12)',
  cardAlt: 'rgba(255,255,255,0.96)',
  cardBorder: 'rgba(32,92,64,0.12)',
  overlay: 'rgba(16,23,19,0.88)',
  textSecondary: '#455048',
  tabInactive: '#68736B',
  onlineGreen: '#2F9D75',
  superlike: '#9A6700',
  nope: '#68736B',
  like: '#A93132',
  gold: '#B77900',
  premiumPurple: '#B77900',
  glassLight: 'rgba(32,92,64,0.05)',
  glassMedium: 'rgba(32,92,64,0.09)',
  shadowColor: 'rgba(23,34,27,0.14)',
  isDark: false,
  blurTint: 'light',
  statusBar: 'dark',
  primaryButtonText: '#FFFFFF',
};

export const MidnightRose: ThemeColors = {
  background: '#101713',
  foreground: '#F5F7F2',
  card: '#18211B',
  secondary: '#202C24',
  primary: '#66B486',
  accent: '#F06A62',
  mutedForeground: '#B4BDB6',
  border: '#34453A',
  destructive: '#FF7A70',
  success: '#66B486',
  warning: '#F2CF62',
  info: '#75B5D5',
  ring: '#83CAA0',
  glass: 'rgba(16,23,19,0.84)',
  glassBorder: 'rgba(255,255,255,0.06)',
  cardAlt: 'rgba(32,44,36,0.92)',
  cardBorder: 'rgba(131,202,160,0.14)',
  overlay: 'rgba(7,12,9,0.9)',
  textSecondary: '#D8DFD8',
  tabInactive: '#AAB5AC',
  onlineGreen: '#66B486',
  superlike: '#F2CF62',
  nope: '#AAB5AC',
  like: '#F06A62',
  gold: '#F2CF62',
  premiumPurple: '#F2CF62',
  glassLight: 'rgba(255,255,255,0.04)',
  glassMedium: 'rgba(255,255,255,0.08)',
  shadowColor: 'rgba(0,0,0,0.32)',
  isDark: true,
  blurTint: 'dark',
  statusBar: 'light',
  primaryButtonText: '#101713',
};

export type ThemeName = 'kurdlove' | 'midnight';

export const themes: Record<ThemeName, ThemeColors> = {
  kurdlove: KurdLoveLight,
  midnight: MidnightRose,
};

export default {
  light: KurdLoveLight,
  dark: MidnightRose,
};

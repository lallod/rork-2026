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
  background: '#FCFAF8',
  foreground: '#28192C',
  card: '#FFFFFF',
  secondary: '#F3EEF2',
  primary: '#54235A',
  accent: '#E06F63',
  mutedForeground: '#8C7F89',
  border: '#E8DDE5',
  destructive: '#C94A42',
  success: '#2F9D75',
  warning: '#F0A044',
  info: '#2F7E9E',
  ring: '#54235A',
  glass: 'rgba(252,250,248,0.92)',
  glassBorder: 'rgba(84,35,90,0.08)',
  cardAlt: 'rgba(255,255,255,0.96)',
  cardBorder: 'rgba(84,35,90,0.08)',
  overlay: 'rgba(40,25,44,0.88)',
  textSecondary: '#65525F',
  tabInactive: '#AFA2AD',
  onlineGreen: '#2F9D75',
  superlike: '#F0A044',
  nope: '#958B93',
  like: '#54235A',
  gold: '#D88A26',
  premiumPurple: '#7A5EA7',
  glassLight: 'rgba(84,35,90,0.04)',
  glassMedium: 'rgba(84,35,90,0.07)',
  shadowColor: 'rgba(40,25,44,0.12)',
  isDark: false,
  blurTint: 'light',
  statusBar: 'dark',
  primaryButtonText: '#FFFFFF',
};

export const MidnightRose: ThemeColors = {
  background: '#0F0F14',
  foreground: '#F0EDE8',
  card: '#1A1A22',
  secondary: '#141419',
  primary: '#C4332F',
  accent: '#E8A87C',
  mutedForeground: '#8A8690',
  border: '#2A2A35',
  destructive: '#A63D3D',
  success: '#4A9E6E',
  warning: '#D4A851',
  info: '#5B8DB8',
  ring: '#C4332F',
  glass: 'rgba(20,20,26,0.72)',
  glassBorder: 'rgba(255,255,255,0.06)',
  cardAlt: 'rgba(26,26,34,0.65)',
  cardBorder: 'rgba(255,255,255,0.05)',
  overlay: 'rgba(15,15,20,0.88)',
  textSecondary: '#B8B3AC',
  tabInactive: '#5A5660',
  onlineGreen: '#4A9E6E',
  superlike: '#D4A851',
  nope: '#8A8690',
  like: '#C4332F',
  gold: '#D4A851',
  premiumPurple: '#7B6BA5',
  glassLight: 'rgba(255,255,255,0.04)',
  glassMedium: 'rgba(255,255,255,0.07)',
  shadowColor: 'rgba(0,0,0,0.25)',
  isDark: true,
  blurTint: 'dark',
  statusBar: 'light',
  primaryButtonText: '#FFFFFF',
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

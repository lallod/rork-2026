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

export const Friendzy: ThemeColors = {
  background: '#FBF7FA',
  foreground: '#2F1D2E',
  card: '#FFFFFF',
  secondary: '#F5EAF4',
  primary: '#4C194C',
  accent: '#D685C6',
  mutedForeground: '#9A8E9A',
  border: '#EEDFEC',
  destructive: '#C0392B',
  success: '#27AE60',
  warning: '#E67E22',
  info: '#5B8DB8',
  ring: '#4C194C',
  glass: 'rgba(251,247,250,0.85)',
  glassBorder: 'rgba(76,25,76,0.05)',
  cardAlt: 'rgba(255,255,255,0.94)',
  cardBorder: 'rgba(76,25,76,0.06)',
  overlay: 'rgba(47,29,46,0.88)',
  textSecondary: '#6A5669',
  tabInactive: '#C0B0BF',
  onlineGreen: '#27AE60',
  superlike: '#E67E22',
  nope: '#B0A0AF',
  like: '#4C194C',
  gold: '#E67E22',
  premiumPurple: '#7B6BA5',
  glassLight: 'rgba(76,25,76,0.03)',
  glassMedium: 'rgba(76,25,76,0.05)',
  shadowColor: 'rgba(76,25,76,0.10)',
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

export type ThemeName = 'friendzy' | 'midnight';

export const themes: Record<ThemeName, ThemeColors> = {
  friendzy: Friendzy,
  midnight: MidnightRose,
};

export default {
  light: MidnightRose,
};

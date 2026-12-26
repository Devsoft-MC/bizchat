import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { sessionStorage } from './session-storage';

const THEME_KEY = 'devchat_theme';

export type ThemeId = 'system' | 'midnight' | 'dark' | 'forest' | 'royal' | 'coral' | 'gold';

export type ThemePalette = {
  id: Exclude<ThemeId, 'system'>;
  name: string;
  description: string;
  header: string;
  headerRaised: string;
  accent: string;
  accentPressed: string;
  page: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  muted: string;
  onAccent: string;
  headerText: string;
  headerMuted: string;
  avatar: string;
};

export const themePalettes: Record<Exclude<ThemeId, 'system'>, ThemePalette> = {
  midnight: {
    id: 'midnight', name: 'Cream & Burgundy', description: 'Warm cream, burgundy headings, and teal accents',
    header: '#FDF6E8', headerRaised: '#F3E7DD', accent: '#146A5A', accentPressed: '#105346',
    page: '#FDF6E8', surface: '#FFFAF1', surfaceAlt: '#F3E7DD', border: '#E2C9C5',
    text: '#2C1820', muted: '#6E5058', onAccent: '#FFFAF1', headerText: '#681A33', headerMuted: '#6E5058', avatar: '#E9D7D9',
  },
  dark: {
    id: 'dark', name: 'Dark mode', description: 'Comfortable in low light',
    header: '#050B12', headerRaised: '#13202C', accent: '#46A6FF', accentPressed: '#2189E8',
    page: '#07111B', surface: '#102131', surfaceAlt: '#172B3F', border: '#2C4358',
    text: '#F2F7FC', muted: '#A9BBCB', onAccent: '#06111C', headerText: '#FFFFFF', headerMuted: '#AFC2D3', avatar: '#203B55',
  },
  forest: {
    id: 'forest', name: 'Forest Dark', description: 'Calm and grounded',
    header: '#0D2818', headerRaised: '#173B25', accent: '#00A846', accentPressed: '#008438',
    page: '#F3F8F4', surface: '#FFFFFF', surfaceAlt: '#E7F6EC', border: '#C9DDD0',
    text: '#173021', muted: '#607668', onAccent: '#FFFFFF', headerText: '#FFFFFF', headerMuted: '#BBD5C4', avatar: '#DDF2E4',
  },
  royal: {
    id: 'royal', name: 'Royal Purple', description: 'Expressive and modern',
    header: '#1A0533', headerRaised: '#301052', accent: '#7C3AED', accentPressed: '#6426D2',
    page: '#F7F3FC', surface: '#FFFFFF', surfaceAlt: '#F0E8FC', border: '#D9CDEA',
    text: '#28143D', muted: '#756584', onAccent: '#FFFFFF', headerText: '#FFFFFF', headerMuted: '#D8C6EA', avatar: '#EDE1FB',
  },
  coral: {
    id: 'coral', name: 'Slate & Coral', description: 'Warm and collaborative',
    header: '#1C1C2E', headerRaised: '#303047', accent: '#E95656', accentPressed: '#C94444',
    page: '#F8F5F5', surface: '#FFFFFF', surfaceAlt: '#FCEAEA', border: '#E2D3D3',
    text: '#292838', muted: '#746F79', onAccent: '#FFFFFF', headerText: '#FFFFFF', headerMuted: '#CBC7D4', avatar: '#F9DEDE',
  },
  gold: {
    id: 'gold', name: 'Gunmetal & Gold', description: 'Confident and premium',
    header: '#1A1A2E', headerRaised: '#303047', accent: '#C99700', accentPressed: '#A67D00',
    page: '#F7F6F1', surface: '#FFFFFF', surfaceAlt: '#F8F0D1', border: '#DDD7C3',
    text: '#292936', muted: '#747268', onAccent: '#171724', headerText: '#FFFFFF', headerMuted: '#D1CFDA', avatar: '#F6E9B9',
  },
};

type ThemeContextValue = {
  selection: ThemeId;
  theme: ThemePalette;
  setTheme: (theme: ThemeId) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [selection, setSelection] = useState<ThemeId>('midnight');

  useEffect(() => {
    sessionStorage.getItem(THEME_KEY).then((saved) => {
      if (saved && (saved === 'system' || saved in themePalettes)) setSelection(saved as ThemeId);
    }).catch(() => {});
  }, []);

  const setTheme = (next: ThemeId) => {
    setSelection(next);
    sessionStorage.setItem(THEME_KEY, next).catch(() => {});
  };

  const theme = useMemo(() => {
    if (selection !== 'system') return themePalettes[selection];
    if (systemScheme !== 'dark') return themePalettes.midnight;
    return themePalettes.dark;
  }, [selection, systemScheme]);

  return <ThemeContext.Provider value={{ selection, theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}

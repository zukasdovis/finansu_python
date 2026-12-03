import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export const colors = {
  bg: '#0b0c0e',
  card: '#17191c',
  cardRaised: '#202328',
  border: '#26292e',
  text: '#f5f5f7',
  muted: '#8b8f97',
  accent: '#2ee07f',
  accentText: '#0b0c0e',
  // būsenos spalvos: visada su piktograma ir užrašu, ne vien spalva
  good: '#2ee07f',
  bad: '#ff6b6b',
};

// Dataviz paletės (tamsi) 6 vietos fiksuota tvarka, patikrinta validatoriumi
// ant #17191c: CVD ΔE >= 11.1. Spalva priklauso kategorijai, ne jos vietai pagal dydį.
const OTHER_COLOR = '#6b7079';

export const CATEGORY_STYLE: Record<string, { color: string; icon: IconName }> = {
  Maistas: { color: '#338ced', icon: 'cart' },
  'Saldumynai ir užkandžiai': { color: '#e76624', icon: 'ice-cream' },
  Gėrimai: { color: '#00a888', icon: 'cafe' },
  'Restoranai ir kavinės': { color: '#d28e05', icon: 'restaurant' },
  'Buitis ir higiena': { color: '#e24d8b', icon: 'home' },
  'Alkoholis ir tabakas': { color: '#9887ef', icon: 'wine' },
  Sveikata: { color: OTHER_COLOR, icon: 'medkit' },
  Transportas: { color: OTHER_COLOR, icon: 'car' },
  Drabužiai: { color: OTHER_COLOR, icon: 'shirt' },
  Elektronika: { color: OTHER_COLOR, icon: 'phone-portrait' },
  Pramogos: { color: OTHER_COLOR, icon: 'game-controller' },
  Kita: { color: OTHER_COLOR, icon: 'ellipsis-horizontal' },
};

// Diagramoje savo spalvą turi tik šios kategorijos; kitos sujungiamos į „Kita“
export const CHART_CATEGORIES = Object.keys(CATEGORY_STYLE).filter(
  (c) => CATEGORY_STYLE[c].color !== OTHER_COLOR,
);
export const CHART_OTHER = { label: 'Kita', color: OTHER_COLOR };

export const INCOME_ICONS: Record<string, IconName> = {
  Alga: 'briefcase',
  Dovana: 'gift',
  Kita: 'cash',
};

export const incomeStyle = (category: string) => ({
  color: colors.good,
  icon: INCOME_ICONS[category] ?? INCOME_ICONS.Kita,
});

export const categoryStyle =(category: string) =>
  CATEGORY_STYLE[category] ?? CATEGORY_STYLE.Kita;

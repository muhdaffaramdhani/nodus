export const THEME_STORAGE_KEY = 'nodus-theme';

export function getInitialDarkTheme(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'dark') {
    return true;
  }
  if (saved === 'light') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyThemePreference(dark: boolean): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }
  const root = document.documentElement;
  if (dark) {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
  } else {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
  }
}

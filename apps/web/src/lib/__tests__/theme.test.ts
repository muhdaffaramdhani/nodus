import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyThemePreference, getInitialDarkTheme, THEME_STORAGE_KEY } from '../theme';

function setupDomGlobals(opts: { savedTheme?: string | null; prefersDark?: boolean }) {
  const store = new Map<string, string>();
  if (opts.savedTheme !== undefined && opts.savedTheme !== null) {
    store.set(THEME_STORAGE_KEY, opts.savedTheme);
  }

  const classSet = new Set<string>();
  const style = { colorScheme: '' };

  const mockWindow = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    },
    matchMedia: vi.fn((query: string) => ({
      matches: query === '(prefers-color-scheme: dark)' ? Boolean(opts.prefersDark) : false,
    })),
  };

  const mockDocument = {
    documentElement: {
      classList: {
        add: (cls: string) => classSet.add(cls),
        remove: (cls: string) => classSet.delete(cls),
        contains: (cls: string) => classSet.has(cls),
      },
      style,
    },
  };

  vi.stubGlobal('window', mockWindow);
  vi.stubGlobal('document', mockDocument);

  return { store, classSet, style };
}

describe('theme helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('mengikuti preferensi sistem jika localStorage kosong', () => {
    setupDomGlobals({ savedTheme: null, prefersDark: true });
    expect(getInitialDarkTheme()).toBe(true);

    setupDomGlobals({ savedTheme: null, prefersDark: false });
    expect(getInitialDarkTheme()).toBe(false);
  });

  it('memprioritaskan nilai tersimpan di localStorage dibanding preferensi sistem', () => {
    setupDomGlobals({ savedTheme: 'light', prefersDark: true });
    expect(getInitialDarkTheme()).toBe(false);

    setupDomGlobals({ savedTheme: 'dark', prefersDark: false });
    expect(getInitialDarkTheme()).toBe(true);
  });

  it('menerapkan kelas .dark, colorScheme, dan menyimpan pilihan tema', () => {
    const { store, classSet, style } = setupDomGlobals({ savedTheme: null, prefersDark: false });

    applyThemePreference(true);
    expect(classSet.has('dark')).toBe(true);
    expect(style.colorScheme).toBe('dark');
    expect(store.get(THEME_STORAGE_KEY)).toBe('dark');

    applyThemePreference(false);
    expect(classSet.has('dark')).toBe(false);
    expect(style.colorScheme).toBe('light');
    expect(store.get(THEME_STORAGE_KEY)).toBe('light');
  });
});

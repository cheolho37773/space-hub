export type Theme = 'light' | 'dark';
export const themeKey = 'space-hub.theme';
export const themeColors: Record<Theme, string> = { light: '#F7F8FA', dark: '#12151D' };

export function normalizeTheme(value: unknown): Theme {
  return value === 'dark' ? 'dark' : 'light';
}

export function readTheme(storage: Pick<Storage, 'getItem'>): Theme {
  try {
    return normalizeTheme(storage.getItem(themeKey));
  } catch {
    return 'light';
  }
}

export function saveTheme(storage: Pick<Storage, 'setItem'>, theme: Theme): void {
  try {
    storage.setItem(themeKey, theme);
  } catch {
    // 저장소 차단은 현재 화면의 수동 전환이나 인증에 영향을 주지 않는다.
  }
}

export function applyTheme(theme: Theme, document: Document): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.documentElement.style.backgroundColor = themeColors[theme];
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColors[theme]);
}

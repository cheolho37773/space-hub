import { useEffect, useState } from 'react';
import { applyTheme, normalizeTheme, saveTheme, themeKey } from './theme.ts';
import { Icon } from '../shared/ui/Icon.tsx';

export function ThemeSwitch() {
  const [theme, setTheme] = useState(() => typeof document === 'undefined'
    ? 'light' : normalizeTheme(document.documentElement.dataset.theme));

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== themeKey && event.key !== null) {
        return;
      }
      try {
        if (event.storageArea && event.storageArea !== window.localStorage) {
          return;
        }
      } catch {
        // 저장소 접근이 막힌 창도 안전하게 라이트로 복귀할 수 있다.
      }
      const next = normalizeTheme(event.newValue);
      applyTheme(next, document);
      setTheme(next);
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  return <button
    className="theme-switch"
    type="button"
    aria-label={`현재 ${theme === 'dark' ? '다크' : '라이트'} 모드 · ${theme === 'dark' ? '라이트' : '다크'} 모드로 전환`}
    onClick={() => {
      const next = theme === 'dark' ? 'light' : 'dark';
      applyTheme(next, document);
      setTheme(next);
      try {
        saveTheme(window.localStorage, next);
      } catch {
        // localStorage getter 자체가 거절돼도 화면의 전환은 유지한다.
      }
    }}
  >
    <Icon
      name={theme === 'dark' ? 'moon' : 'sun'}
      size={18}
    />
    <span>{theme === 'dark' ? '다크' : '라이트'}</span>
  </button>;
}

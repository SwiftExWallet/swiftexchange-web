import { useEffect, useState } from 'react';

export const HIDE_BALANCE_KEY = 'swiftex_hide_balance';
export const HIDE_BALANCE_EVENT = 'swiftex:balance-visibility';

export function readHideBalance(): boolean {
  try {
    return window.localStorage.getItem(HIDE_BALANCE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function useHideBalance(): [boolean, () => void] {
  const [hidden, setHidden] = useState<boolean>(() => readHideBalance());

  useEffect(() => {
    const sync = () => setHidden(readHideBalance());
    window.addEventListener(HIDE_BALANCE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(HIDE_BALANCE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggle = () => {
    const next = !hidden;
    setHidden(next);
    try {
      window.localStorage.setItem(HIDE_BALANCE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new Event(HIDE_BALANCE_EVENT));
  };

  return [hidden, toggle];
}

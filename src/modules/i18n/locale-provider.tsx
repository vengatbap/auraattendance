"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import {
  SupportedLocale,
  getLocaleDirection,
  isSupportedLocale,
  translate,
} from "./translations";

interface LocaleContextValue {
  locale: SupportedLocale;
  dir: "ltr" | "rtl";
  setLocale: (next: SupportedLocale) => void;
  t: (key: string, fallback?: string) => string;
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: "en",
  dir: "ltr",
  setLocale: () => {},
  t: (key, fallback) => translate("en", key, fallback),
});

export function LocaleProvider({
  initialLocale = "en",
  children,
}: {
  initialLocale?: SupportedLocale;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<SupportedLocale>(
    isSupportedLocale(initialLocale) ? initialLocale : "en"
  );

  const dir = getLocaleDirection(locale);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);

  const setLocale = useCallback((next: SupportedLocale) => {
    if (!isSupportedLocale(next)) return;
    setLocaleState(next);
    try {
      document.cookie = `aura_locale=${next}; path=/; max-age=31536000; samesite=lax`;
      window.localStorage.setItem("aura_locale", next);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, []);

  const t = useCallback(
    (key: string, fallback?: string) => translate(locale, key, fallback),
    [locale]
  );

  return (
    <LocaleContext.Provider value={{ locale, dir, setLocale, t }}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useI18n() {
  return useContext(LocaleContext);
}

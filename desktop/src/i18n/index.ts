import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { en, type Messages } from "./en";
import { vi } from "./vi";

export type Lang = "vi" | "en";
export type { Messages };

type Plural = { one: string; other: string };
type Params = Record<string, string | number>;

type LeafPaths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string | Plural
    ? `${P}${K}`
    : T[K] extends Record<string, unknown>
      ? LeafPaths<T[K], `${P}${K}.`>
      : never;
}[keyof T & string];

export type Key = LeafPaths<Messages>;

const catalogs: Record<Lang, Messages> = { en, vi };

export function detectLanguage(): Lang {
  const tag =
    typeof navigator === "undefined" ? "" : navigator.language || "";
  return tag.toLowerCase().startsWith("vi") ? "vi" : "en";
}

function lookup(catalog: Messages, key: string): string | Plural | undefined {
  let cur: unknown = catalog;
  for (const part of key.split(".")) {
    if (!cur || typeof cur !== "object" || !(part in cur)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  if (typeof cur === "string") return cur;
  if (
    cur &&
    typeof cur === "object" &&
    "one" in cur &&
    "other" in cur &&
    typeof (cur as Plural).one === "string"
  )
    return cur as Plural;
  return undefined;
}

export function leafKeys(catalog: object = en, prefix = ""): string[] {
  return Object.entries(catalog).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") return [path];
    if (value && typeof value === "object" && "one" in value && "other" in value)
      return [path];
    return leafKeys(value, path);
  });
}

function applyParams(text: string, params?: Params) {
  if (!params) return text;
  return Object.entries(params).reduce(
    (out, [name, value]) => out.replaceAll(`{${name}}`, String(value)),
    text,
  );
}

export function translate(lang: Lang, key: Key, params?: Params): string {
  const leaf = lookup(catalogs[lang], key) ?? lookup(en, key);
  if (!leaf) return key;
  if (typeof leaf === "string") return applyParams(leaf, params);
  const n = Number(params?.n ?? 0);
  const form = lang === "en" && n === 1 ? "one" : "other";
  return applyParams(leaf[form], params);
}

export function translateError(
  lang: Lang,
  code: string,
  message: string,
): string {
  const key = `errors.${code}`;
  if (!leafKeys(en).includes(key)) return message;
  return translate(lang, key as Key);
}

type I18nValue = {
  lang: Lang;
  t: (key: Key, params?: Params) => string;
  errorText: (code: string, message: string) => string;
  setLang: (lang: Lang) => Promise<void>;
  syncFromStore: () => Promise<void>;
  resetToSystem: () => void;
};

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({
  children,
  initial,
}: {
  children: ReactNode;
  initial?: Lang;
}) {
  const [lang, setLangState] = useState<Lang>(initial ?? detectLanguage());
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = useCallback(async (next: Lang) => {
    setLangState(next);
    try {
      await invoke("set_setting", { key: "ui.language", value: next });
    } catch {
      /* The choice still applies in this session when the workspace is unavailable. */
    }
  }, []);
  const syncFromStore = useCallback(async () => {
    try {
      const saved = await invoke<{ value?: string | null }>("get_setting", {
        key: "ui.language",
      });
      if (saved?.value === "vi" || saved?.value === "en") setLangState(saved.value);
    } catch {
      /* Signed-out workspaces have no settings row yet. */
    }
  }, []);
  const resetToSystem = useCallback(() => setLangState(detectLanguage()), []);
  const value: I18nValue = {
    lang,
    t: (key, params) => translate(lang, key, params),
    errorText: (code, message) => translateError(lang, code, message),
    setLang,
    syncFromStore,
    resetToSystem,
  };
  return createElement(I18nContext.Provider, { value }, children);
}

const fallback: I18nValue = {
  lang: "en",
  t: (key, params) => translate("en", key, params),
  errorText: (code, message) => translateError("en", code, message),
  setLang: async () => {},
  syncFromStore: async () => {},
  resetToSystem: () => {},
};

export function useT() {
  return useContext(I18nContext) ?? fallback;
}

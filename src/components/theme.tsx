"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "./ui/button";
import { STORAGE_KEYS } from "@/lib/storage-keys";

const KEY = STORAGE_KEYS.theme;
const LEGACY_KEY = "draftdb:theme";

/** Inline script run before paint so the stored theme never flashes. */
export const themeScript = `(function(){try{var t=localStorage.getItem("${KEY}");if(t===null){t=localStorage.getItem("${LEGACY_KEY}");if(t!==null){localStorage.setItem("${KEY}",t);localStorage.removeItem("${LEGACY_KEY}")}}var d=t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

function subscribe(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => obs.disconnect();
}
const isDark = () => document.documentElement.classList.contains("dark");

export function useIsDark() {
  return useSyncExternalStore(subscribe, isDark, () => false);
}

export function ThemeToggle() {
  const dark = useIsDark();
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem(KEY, next ? "dark" : "light");
    } catch {
      // storage unavailable (private mode): theme still applies for this page
    }
  };
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggle}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}

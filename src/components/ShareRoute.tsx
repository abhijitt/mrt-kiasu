"use client";

import { useState } from "react";
import { useT } from "@/i18n/I18nProvider";

/**
 * Sends this journey to someone, with the chosen exit already picked.
 *
 * The phone's own share sheet where there is one, the clipboard where there is
 * not, and the bare address to copy by hand if the browser refuses both.
 */
export function ShareRoute({ title, exit }: { title: string; exit: string | null }) {
  const t = useT();
  const [status, setStatus] = useState<{ copied: boolean; url: string } | null>(null);

  async function share() {
    // Built rather than copied from the address bar, which may be carrying
    // tracking parameters from wherever this reader found the link.
    const url = new URL(window.location.pathname, window.location.origin);
    if (exit) url.searchParams.set("exit", exit);

    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url: url.href });
        return;
      } catch (error) {
        // Closing the sheet is an answer, not a failure to work around.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url.href);
      setStatus({ copied: true, url: url.href });
    } catch {
      setStatus({ copied: false, url: url.href });
    }
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={share}
        className="pixel-btn font-pixel w-full px-4 py-3 text-center text-xs uppercase"
      >
        {t("route.share")}
      </button>
      {/* Always rendered, so the live region exists before it has news. */}
      <p aria-live="polite" className="mt-2 break-all text-sm text-fg-muted empty:hidden">
        {status && (status.copied ? t("route.shareCopied") : status.url)}
      </p>
    </div>
  );
}

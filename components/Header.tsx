"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Logo } from "./Logo";

const THEME_KEY = "article15-theme";

type Theme = "light" | "dark";

function readTheme(): Theme {
  if (typeof document === "undefined") return "light";
  return document.documentElement.getAttribute("data-theme") === "dark"
    ? "dark"
    : "light";
}

/** Header, spec §10.4. Logo + wordmark link home; nav on Upload;
 *  theme toggle (icon button, aria-label) stores the choice in localStorage. */
export function Header() {
  const [theme, setTheme] = useState<Theme>("light");
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    // Sync from the pre-paint theme script (layout.tsx). Lazy state
    // init would read the theme during SSR hydration and mismatch
    // the server render; this effect runs once, client-side only.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTheme(readTheme());
  }, []);

  function toggleTheme() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Private mode etc.: the toggle still works for this session.
    }
    setTheme(next);
  }

  return (
    <header className="border-b border-border bg-bg">
      <div className="mx-auto flex h-[60px] max-w-content items-center justify-between px-5 sm:px-10">
        <Link href="/" className="flex items-center gap-3" aria-label="Article 15 — home">
          <Logo size={32} theme={theme} decorative />
          <span className="font-display text-[19px] font-semibold tracking-[-0.02em] text-ink">
            Article 15
          </span>
        </Link>

        <div className="flex items-center gap-2 sm:gap-6">
          <nav aria-label="Main" className="hidden items-center gap-6 md:flex">
            <a href="#how-it-works" className="text-sm text-text-2 hover:text-ink">
              How it works
            </a>
            <a href="#your-rights" className="text-sm text-text-2 hover:text-ink">
              Your rights
            </a>
            <a href="#privacy" className="text-sm text-text-2 hover:text-ink">
              Privacy
            </a>
          </nav>
          {/* Mobile menu button (spec §10.5 screen 5). */}
          <button
            type="button"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            className="flex h-11 w-11 items-center justify-center rounded-btn border border-border-strong bg-transparent text-ink hover:bg-surface-2 md:hidden"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              {menuOpen ? (
                <path d="M6 6l12 12M18 6 6 18" />
              ) : (
                <path d="M4 7h16M4 12h16M4 17h16" />
              )}
            </svg>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            className="flex h-11 w-11 items-center justify-center rounded-btn border border-border-strong bg-transparent text-ink hover:bg-surface-2"
          >
            {theme === "dark" ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z" />
              </svg>
            )}
          </button>
        </div>
      </div>
      {menuOpen && (
        <nav
          id="mobile-nav"
          aria-label="Mobile"
          className="border-t border-border bg-bg px-5 py-2 md:hidden"
        >
          {[
            ["#how-it-works", "How it works"],
            ["#your-rights", "Your rights"],
            ["#privacy", "Privacy"],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              onClick={() => setMenuOpen(false)}
              className="flex min-h-11 items-center text-[15px] text-text-2 hover:text-ink"
            >
              {label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}

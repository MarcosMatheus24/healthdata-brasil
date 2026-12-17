"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * Cabeçalho das páginas internas: a mesma barra da página inicial (header.nav do kit,
 * fixa, opaca, 72px, uma linha fina embaixo), com a palavra da página atual marcada.
 * O menu do celular reproduz o comportamento do system.js do kit (folha em tela cheia,
 * Esc fecha, um toque em qualquer link fecha).
 */
const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/mapa", label: "Mapa" },
  { href: "/comparar", label: "Comparar" },
  { href: "/integracoes", label: "Integrações" },
  { href: "/metodologia", label: "Metodologia" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.body.classList.toggle("nav-locked", aberto);
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && aberto) {
        setAberto(false);
        botao.current?.focus();
      }
    };
    const largo = window.matchMedia("(min-width: 1024px)");
    const aoMudar = (e: MediaQueryListEvent) => e.matches && setAberto(false);
    document.addEventListener("keydown", esc);
    largo.addEventListener("change", aoMudar);
    return () => {
      document.removeEventListener("keydown", esc);
      largo.removeEventListener("change", aoMudar);
    };
  }, [aberto]);

  useEffect(() => setAberto(false), [pathname]);

  return (
    <header
      className={`nav${aberto ? " is-open" : ""}`}
      onClick={(e) => {
        if (aberto && (e.target as HTMLElement).closest("a[href]")) setAberto(false);
      }}
    >
      <div className="wrap nav__bar">
        <a className="skip-link" href="#top">
          Pular para o conteúdo
        </a>
        <Link className="nav__logo" href="/">
          <img className="mark-logo" src="/logo-mark.png" alt="" width={34} height={34} aria-hidden="true" />
          HealthData Brasil
        </Link>
        <nav className="nav__links" aria-label="Principal">
          {NAV.map((item) => (
            <div className="nav__item" key={item.href}>
              <Link
                className="nav__link"
                href={item.href}
                aria-current={pathname.startsWith(item.href) ? "page" : undefined}
              >
                {item.label}
              </Link>
            </div>
          ))}
        </nav>
        <div className="nav__actions">
          <a className="btn btn--primary" href="/api/export?agravo=srag">
            Baixar o CSV
          </a>
        </div>
        <button
          ref={botao}
          className="nav__toggle"
          type="button"
          aria-expanded={aberto}
          aria-label="Menu"
          onClick={() => setAberto((v) => !v)}
        >
          {aberto ? (
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M2 5h14M2 13h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          )}
        </button>
      </div>
    </header>
  );
}

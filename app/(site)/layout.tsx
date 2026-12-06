import type { Metadata, Viewport } from "next";
// Fontes auto-hospedadas (servidas pelo próprio deploy, sem Google Fonts):
// o par sorteado é Urbanist + DM Mono, com os mesmos nomes de família do :root.
import "@fontsource/urbanist/400.css";
import "@fontsource/urbanist/500.css";
import "@fontsource/urbanist/600.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";

const TITULO = "HealthData Brasil: indicadores de vigilância em saúde por UF";
const DESCRICAO =
  "Portal educacional que transforma os dados abertos do Ministério da Saúde e do IBGE em taxas por estado, com fonte, período e cobertura ao lado de cada número.";

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  icons: { icon: { url: "/favicon.svg", type: "image/svg+xml" } },
  openGraph: {
    type: "website",
    title: TITULO,
    description: "SRAG, dengue, Zika e febre amarela por 100 mil habitantes nas 27 UFs, com a fonte de cada número.",
    images: ["/share.jpg"],
  },
  twitter: { card: "summary_large_image" },
  // canonical: só quando o domínio definitivo existir (hoje, o deploy de teste na Vercel)
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f4f6fa",
};

/* :root exatamente como start.mjs imprimiu (paleta card-pastels, par urbanist) */
const RAIZ = `:root {
  --p-bg: #f4f6fa; --p-surface: #e9edf4; --p-ink: #0b1324; --p-muted: #5a6780;
  --p-accent: #c4461c; --p-accent-ink: #ffffff; --p-action: #2342d6; --p-action-ink: #ffffff;
  --p-inv-bg: #060d1c; --p-inv-surface: #0c1730; --p-inv-ink: #eef2fa; --p-inv-muted: #8693ad;
  --p-inv-accent: #ff8f62; --p-inv-accent-ink: #060d1c; --p-inv-action: #8099ff; --p-inv-action-ink: #060d1c;
  --font-display: "Urbanist", system-ui, sans-serif;
  --font-text: "Urbanist", system-ui, sans-serif;
  --font-mono: "DM Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  --display-weight: 500;
  --display-tracking: -0.03em;
  --display-tracking-xl: -0.04em;
}`;

const FOLHAS = [
  "/assets/system.css",
  "/assets/ui/cards.css",
  "/assets/motion/motion.css",
  "/assets/backgrounds/backgrounds.css",
  "/assets/layout/layout.css",
  "/assets/icons/icon.css",
];

const FRAGMENTOS = ["base", "window/fragment", "stat/fragment", "files/fragment", "terminal-run/fragment", "notify/fragment", "code/fragment"];

/* eslint-disable @next/next/no-css-tags, @next/next/no-sync-scripts -- os arquivos do kit são servidos como estão (public/assets); backgrounds.js precisa rodar antes da primeira pintura */
export default function SiteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="pt-BR"
      data-type="software"
      data-radius="soft"
      data-ground="sage"
      data-buttons="arrow"
      data-motion=""
      suppressHydrationWarning
    >
      <head>
        <meta name="site-kind" content="software" />
        <meta name="page-type" content="software" />
        {FOLHAS.map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
        <style dangerouslySetInnerHTML={{ __html: RAIZ }} />
        {FRAGMENTOS.map((f) => (
          <link key={f} rel="stylesheet" href={`/assets/ui/${f}.css`} />
        ))}
        <link rel="stylesheet" href="/assets/diagrams/diagram.css" />
        <link rel="stylesheet" href="/site/page.css" />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "document.documentElement.classList.add('m-enter');setTimeout(()=>document.documentElement.classList.add('m-enter-done'),700)",
          }}
        />
        <script src="/assets/backgrounds/backgrounds.js" />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "document.documentElement.classList.add('mo-js');setTimeout(()=>document.documentElement.classList.add('mo-safe'),2500)",
          }}
        />
        <link rel="modulepreload" href="/assets/moments/moments.js" />
        <link rel="modulepreload" href="/assets/moments/lib.js" />
        <link rel="modulepreload" href="/assets/moments/word-highlight/moment.js" />
        <link rel="modulepreload" href="/assets/moments/line-carries-colour/moment.js" />
      </head>
      <body>{children}</body>
    </html>
  );
}

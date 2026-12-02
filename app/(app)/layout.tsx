import type { Metadata, Viewport } from "next";
// Mesmo par da página inicial (Urbanist + DM Mono), auto-hospedado.
import "@fontsource/urbanist/400.css";
import "@fontsource/urbanist/500.css";
import "@fontsource/urbanist/600.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "../globals.css";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const metadata: Metadata = {
  title: {
    default: "HealthData Brasil: indicadores de vigilância em saúde por UF",
    template: "%s · HealthData Brasil",
  },
  description:
    "Portal educacional que transforma os dados abertos do Ministério da Saúde e do IBGE em taxas por estado, com fonte, período e cobertura ao lado de cada número.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
    ],
    apple: { url: "/apple-icon.png", sizes: "180x180" },
  },
  authors: [
    { name: "Marcos Matheus Ribeiro Muniz" },
    { name: "Yuri Chaves Cabral" },
    { name: "Luis Gustavo Dantas Estrela" },
    { name: "Gabriel Matos Azevedo" },
  ],
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#021a45",
};

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="pt-BR"
      data-type="software"
      data-radius="soft"
      data-ground="sky"
      data-buttons="arrow"
      data-motion=""
      suppressHydrationWarning
    >
      <body>
        <SiteHeader />
        <main id="top" className="app-main">
          <div>{children}</div>
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}

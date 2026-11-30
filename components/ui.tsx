import type { ReactNode } from "react";
import { AnimatedNumber } from "@/components/animated-number";

/** Rótulo curto acima de um título: 13px, peso 500, em caixa de frase (sem número nem traço). */
export function SectionLabel({
  children,
  className = "",
}: {
  numero?: string;
  children: ReactNode;
  className?: string;
}) {
  return <p className={`kicker ${className}`}>{children}</p>;
}

export function Stat({
  rotulo,
  valor,
  unidade,
  nota,
  destaque = false,
}: {
  rotulo: string;
  valor: ReactNode;
  unidade?: string;
  nota?: ReactNode;
  destaque?: boolean;
}) {
  return (
    <div className={`flex min-h-[11.5rem] flex-col justify-between gap-5 p-6 ${destaque ? "bg-ink text-canvas" : "bg-surface"}`}>
      <p className={`text-[13px] font-medium leading-relaxed ${destaque ? "text-canvas/75" : "text-ink-mute"}`}>{rotulo}</p>
      <div>
        <p className="font-display text-[2.5rem] font-medium leading-none tracking-[-0.03em]">
          {typeof valor === "string" ? <AnimatedNumber value={valor} /> : valor}
          {unidade && (
            <span className={`ml-1.5 font-sans text-[1rem] font-normal tracking-normal ${destaque ? "text-canvas/70" : "text-ink-mute"}`}>
              {unidade}
            </span>
          )}
        </p>
        {nota && (
          <p className={`mt-3 text-[14px] leading-snug ${destaque ? "text-canvas/75" : "text-ink-mute"}`}>{nota}</p>
        )}
      </div>
    </div>
  );
}

export function ProvenanceBar({
  fonte,
  periodo,
  cobertura,
  coleta,
}: {
  fonte: string;
  periodo: string;
  cobertura?: string;
  coleta?: string;
  compacta?: boolean;
}) {
  const itens = [
    { k: "Fonte", v: fonte },
    { k: "Período", v: periodo },
    ...(cobertura ? [{ k: "Cobertura", v: cobertura }] : []),
    ...(coleta ? [{ k: "Coleta", v: coleta }] : []),
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-[var(--r-md)] border border-line bg-surface px-4 py-3 md:grid-cols-4">
      {itens.map((i) => (
        <div key={i.k}>
          <dt className="mono flex items-center gap-1.5 text-[13px] text-ink-mute">
                        {i.k}
          </dt>
          <dd className="mono mt-1 text-[13px] leading-snug text-ink-soft">{i.v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Badge({
  children,
  tone = "neutro",
}: {
  children: ReactNode;
  tone?: "neutro" | "ok" | "alerta" | "erro" | "info";
}) {
  const tons: Record<string, string> = {
    neutro: "border-line-strong bg-surface text-ink-mute",
    ok: "border-ok/30 bg-ok-wash text-ok",
    alerta: "border-accent/30 bg-accent-wash text-accent",
    erro: "border-danger/30 bg-danger-wash text-danger",
    info: "border-brand/20 bg-brand-wash text-brand",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[13px] font-medium transition-colors duration-300 ${tons[tone]}`}
    >
      {children}
    </span>
  );
}

export function Aviso({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-accent/25 bg-accent-wash/70 px-4 py-3.5">
      <svg aria-hidden viewBox="0 0 20 20" className="mt-[1px] h-4 w-4 shrink-0 text-accent" fill="none">
        <path d="M10 2.5 18 17H2L10 2.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M10 8v4M10 14.5v.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <p className="text-[1rem] leading-relaxed text-ink-soft">
        <span className="mono mr-2 text-[13px] font-medium text-accent">
          Atenção
        </span>
        {children}
      </p>
    </div>
  );
}

export function NotaMetodologica({ children }: { children: ReactNode }) {
  return (
    <p className="border-l-2 border-line-strong pl-5 text-[1rem] leading-relaxed text-ink-soft">
      {children}
    </p>
  );
}

"use client";

import { useRef, useState } from "react";

/**
 * Cores dos PERÍODOS (até 4), na ordem fixa da paleta categórica validada
 * (dataviz: slots 1–4, separação CVD ≥ 11,8 entre vizinhos sobre branco).
 * A cor segue o período, nunca o recorte; os recortes ficam no eixo.
 * Os slots 2–4 ficam abaixo de 3:1 sobre branco: a tabela da comparação
 * acompanha sempre os gráficos com os mesmos números.
 */
export const CORES_PERIODO = ["#257de0", "#f47230", "#00b894", "#f2a600"];

export function LegendaPeriodos({ periodos }: { periodos: string[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Legenda dos períodos">
      {periodos.map((p, i) => (
        <li key={p + i} className="flex items-center gap-1.5 text-[13px] text-ink-soft">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: CORES_PERIODO[i] }} />
          {p}
        </li>
      ))}
    </ul>
  );
}

/**
 * Barras horizontais agrupadas: uma linha por recorte, uma barra por período.
 * Valor indisponível ou suprimido vira um traço com o motivo, nunca barra zero.
 */
export function BarrasComparadas({
  linhas,
  periodos,
  formatar,
  unidade = "",
}: {
  linhas: { id: string; rotulo: string; cor?: string; valores: { valor: number | null; motivo?: string }[] }[];
  periodos: string[];
  formatar: (n: number) => string;
  unidade?: string;
}) {
  const [foco, setFoco] = useState<string | null>(null);
  const max = Math.max(1, ...linhas.flatMap((l) => l.valores.map((v) => v.valor ?? 0)));

  if (!linhas.length) {
    return <p className="mono py-10 text-center text-[13px] text-ink-mute">Escolha ao menos um recorte.</p>;
  }

  return (
    <ul className="space-y-1">
      {linhas.map((l) => (
        <li
          key={l.id}
          className={`grid grid-cols-[minmax(0,11rem)_1fr] items-center gap-3 rounded-lg px-2 py-2 transition-colors ${
            foco === l.id ? "bg-brand-wash/70" : "hover:bg-brand-wash/40"
          }`}
          onPointerEnter={() => setFoco(l.id)}
          onPointerLeave={() => setFoco(null)}
        >
          <span className="flex min-w-0 items-center gap-1.5 text-[0.86rem] font-medium text-ink" title={l.rotulo}>
            {l.cor && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: l.cor }} />}
            <span className="truncate">{l.rotulo}</span>
          </span>
          <div className="relative space-y-[2px]">
            {l.valores.map((v, i) => (
              <div key={i} className="flex h-[9px] items-center" title={`${periodos[i]}: ${v.valor === null ? v.motivo ?? "sem dados" : `${formatar(v.valor)}${unidade}`}`}>
                {v.valor === null ? (
                  <span className="mono text-[11px] leading-none text-ink-mute">— {v.motivo ?? "sem dados"}</span>
                ) : (
                  <div
                    className="h-[7px] rounded-r-[4px] transition-[width] duration-500"
                    style={{ width: `${Math.max(0.6, (v.valor / max) * 100)}%`, background: CORES_PERIODO[i] }}
                  />
                )}
              </div>
            ))}
            {foco === l.id && (
              <div className="swap-in pointer-events-none absolute right-0 top-1/2 z-10 -translate-y-1/2 rounded-lg border border-line bg-surface px-3 py-2 shadow-lg">
                {l.valores.map((v, i) => (
                  <p key={i} className="mono flex items-center gap-2 whitespace-nowrap text-[12px] text-ink">
                    <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: CORES_PERIODO[i] }} />
                    <span className="text-ink-mute">{periodos[i]}</span>
                    <span className="font-medium">{v.valor === null ? v.motivo ?? "sem dados" : `${formatar(v.valor)}${unidade}`}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Séries mensais de UM recorte, uma linha por período, alinhadas pelo mês
 * relativo (1º mês de cada período no mesmo x). Serve para comparar a mesma
 * estação em anos diferentes. Mês sem dado quebra a linha (não vira zero).
 */
export function SeriesSobrepostas({
  series,
  formatar,
  altura = 300,
  largura = 860,
}: {
  series: { rotulo: string; pontos: { mes: string; valor: number | null }[] }[];
  formatar: (n: number) => string;
  altura?: number;
  largura?: number;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [foco, setFoco] = useState<number | null>(null);
  const n = Math.max(0, ...series.map((s) => s.pontos.length));
  const max = Math.max(1, ...series.flatMap((s) => s.pontos.map((p) => p.valor ?? 0)));
  const pad = { l: 64, r: 16, t: 14, b: 30 };
  const w = largura;
  const h = altura;
  const iw = w - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const x = (i: number) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / max) * ih;

  if (!n || series.every((s) => s.pontos.every((p) => p.valor === null))) {
    return <p className="mono py-10 text-center text-[13px] text-ink-mute">Sem série no recorte e nos períodos escolhidos.</p>;
  }

  const caminho = (pontos: { valor: number | null }[]) => {
    let d = "";
    let aberto = false;
    pontos.forEach((p, i) => {
      if (p.valor === null) {
        aberto = false;
        return;
      }
      d += `${aberto ? "L" : "M"}${x(i).toFixed(1)},${y(p.valor).toFixed(1)} `;
      aberto = true;
    });
    return d;
  };

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => max * t);
  const passo = Math.max(1, Math.ceil(n / 12));
  const rotuloX = (i: number) => {
    const ref = series[0]?.pontos[i]?.mes;
    return ref ? ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(ref.slice(5, 7)) - 1] : `m${i + 1}`;
  };

  const aoMover = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = svg.current?.getBoundingClientRect();
    if (!r) return;
    const vx = ((e.clientX - r.left) / r.width) * w;
    const i = Math.round(((vx - pad.l) / iw) * (n - 1));
    setFoco(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <div className="relative">
      <svg
        ref={svg}
        viewBox={`0 0 ${w} ${h}`}
        className="h-auto w-full touch-none select-none"
        role="img"
        aria-label={`Série mensal por período: ${series.map((s) => s.rotulo).join(", ")}`}
        onPointerMove={aoMover}
        onPointerLeave={() => setFoco(null)}
      >
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth={1} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="mono" fontSize={12} fill="var(--color-ink-mute)">
              {formatar(t)}
            </text>
          </g>
        ))}
        {Array.from({ length: n }, (_, i) =>
          i % passo === 0 ? (
            <text key={i} x={x(i)} y={h - 8} textAnchor="middle" className="mono" fontSize={12} fill="var(--color-ink-mute)">
              {rotuloX(i)}
            </text>
          ) : null,
        )}
        {foco !== null && <line x1={x(foco)} x2={x(foco)} y1={pad.t} y2={pad.t + ih} stroke="var(--color-ink-mute)" strokeDasharray="3 3" />}
        {series.map((s, k) => (
          <path key={k} d={caminho(s.pontos)} fill="none" stroke={CORES_PERIODO[k]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {foco !== null &&
          series.map((s, k) => {
            const v = s.pontos[foco]?.valor;
            return v === null || v === undefined ? null : (
              <circle key={k} cx={x(foco)} cy={y(v)} r={4} fill={CORES_PERIODO[k]} stroke="var(--color-surface)" strokeWidth={2} />
            );
          })}
      </svg>
      {foco !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded-lg border border-line bg-surface px-3 py-2 shadow-lg"
          style={{ left: `${Math.min(70, (x(foco) / w) * 100)}%` }}
        >
          <p className="kicker mb-1">{foco + 1}º mês</p>
          {series.map((s, k) => {
            const p = s.pontos[foco];
            return (
              <p key={k} className="mono flex items-center gap-2 whitespace-nowrap text-[12px] text-ink">
                <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: CORES_PERIODO[k] }} />
                <span className="text-ink-mute">{p?.mes ?? "—"}</span>
                <span className="font-medium">{p?.valor === null || p?.valor === undefined ? "sem dados" : formatar(p.valor)}</span>
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
}

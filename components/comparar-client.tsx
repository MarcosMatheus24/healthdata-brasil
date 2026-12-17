"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AGRAVOS, LISTA_AGRAVOS, type AgravoId } from "@/lib/agravos";
import { LIMITES, rotuloPeriodo, type LinhaComparacao, type RespostaComparacao, type ValorPeriodo } from "@/lib/comparacao";
import { compacto, int, taxa } from "@/lib/format";
import type { EstadoAgravoResumo } from "@/components/agravo-selector";
import { Aviso, NotaMetodologica } from "@/components/ui";
import { BarrasComparadas, CORES_PERIODO, LegendaPeriodos, SeriesSobrepostas } from "@/components/comparacao-charts";

type Nivel = "regiao" | "uf" | "capital";
type Metrica = "taxa" | "casos" | "taxaMes" | "casosMes";
type PeriodoEdit = { inicio: string; fim: string };

const METRICAS: { id: Metrica; rotulo: string }[] = [
  { id: "taxa", rotulo: "taxa /100 mil no período" },
  { id: "casos", rotulo: "casos no período" },
  { id: "taxaMes", rotulo: "taxa /100 mil por mês" },
  { id: "casosMes", rotulo: "casos por mês" },
];

const valorDe = (v: ValorPeriodo, m: Metrica): number | null =>
  m === "taxa" ? v.taxaPor100Mil : m === "casos" ? v.casosEstimados : m === "taxaMes" ? v.taxaPorMes : v.casosPorMes;

const motivoDe = (v: ValorPeriodo) => (!v.disponivel ? "sem dados" : v.suprimido ? "suprimido (< 5)" : "sem população");

const formatoDe = (m: Metrica) => (m === "taxa" || m === "taxaMes" ? (n: number) => taxa(n) : (n: number) => (n >= 10000 ? compacto(n) : int(n)));

const sinal = (n: number | null, sufixo = "%") => (n === null ? "—" : `${n > 0 ? "+" : ""}${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}${sufixo}`);

function paraParametro(p: PeriodoEdit) {
  if (p.inicio.endsWith("-01") && p.fim.endsWith("-12") && p.inicio.slice(0, 4) === p.fim.slice(0, 4)) return p.inicio.slice(0, 4);
  return p.inicio === p.fim ? p.inicio : `${p.inicio}..${p.fim}`;
}

function anoMes(ano: number, mes: number) {
  return `${ano}-${String(mes).padStart(2, "0")}`;
}

/** Atalhos de período a partir do último mês com dado. */
function atalhos(cobertura: { inicio: string | null; fim: string | null }) {
  // O mês corrente ainda recebe notificações: o último mês "completo" é o anterior a ele.
  const hoje = new Date();
  const mesAnterior = hoje.getMonth() === 0 ? anoMes(hoje.getFullYear() - 1, 12) : anoMes(hoje.getFullYear(), hoje.getMonth());
  const fimDado = cobertura.fim ?? mesAnterior;
  const fim = fimDado < mesAnterior ? fimDado : mesAnterior;
  const anoFim = Number(fim.slice(0, 4));
  const mesFim = Number(fim.slice(5, 7));
  const ultimoAnoCompleto = mesFim === 12 ? anoFim : anoFim - 1;
  const inicioMin = cobertura.inicio ?? "0000-01";
  const valido = (p: PeriodoEdit) => p.inicio >= inicioMin;
  return [
    {
      rotulo: "Dois últimos anos completos",
      periodos: [ultimoAnoCompleto - 1, ultimoAnoCompleto].map((a) => ({ inicio: anoMes(a, 1), fim: anoMes(a, 12) })),
    },
    {
      rotulo: "Ano corrente × anterior (até o mesmo mês)",
      periodos: [anoFim - 1, anoFim].map((a) => ({ inicio: anoMes(a, 1), fim: anoMes(a, mesFim) })),
    },
    {
      rotulo: "1º semestre, 3 últimos anos",
      periodos: [ultimoAnoCompleto - 2, ultimoAnoCompleto - 1, ultimoAnoCompleto].map((a) => ({ inicio: anoMes(a, 1), fim: anoMes(a, 6) })),
    },
    {
      rotulo: "Quatro últimos anos",
      periodos: [3, 2, 1, 0].map((k) => ultimoAnoCompleto - k).map((a) => ({ inicio: anoMes(a, 1), fim: anoMes(a, 12) })),
    },
  ].map((a) => ({ ...a, periodos: a.periodos.filter(valido) })).filter((a) => a.periodos.length >= 2);
}

export function CompararClient({
  inicial,
  estados,
  recortesIniciais,
  periodosIniciais,
}: {
  inicial: RespostaComparacao | null;
  estados: EstadoAgravoResumo[];
  recortesIniciais: string[];
  periodosIniciais: PeriodoEdit[];
}) {
  /** Doenças comparadas ao mesmo tempo (só as que têm coleta publicada podem entrar). */
  const [agravos, setAgravos] = useState<AgravoId[]>(inicial?.agravos ?? ["dengue"]);
  const [nivel, setNivel] = useState<Nivel>(recortesIniciais.some((r) => r.startsWith("CAP:")) ? "capital" : recortesIniciais.some((r) => r.startsWith("UF:")) ? "uf" : "regiao");
  const [regiao, setRegiao] = useState("");
  const [selecionados, setSelecionados] = useState<string[]>(recortesIniciais);
  const [periodos, setPeriodos] = useState<PeriodoEdit[]>(periodosIniciais);
  const [metrica, setMetrica] = useState<Metrica>("taxa");
  const [dados, setDados] = useState<RespostaComparacao | null>(inicial);
  /** Linha (doença + recorte) mostrada na série mensal. */
  const [recorteSerie, setRecorteSerie] = useState<string>(inicial?.linhas[0]?.chave ?? "");
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const nomes = agravos.map((a) => AGRAVOS[a].nome).join(", ");
  const varias = (dados?.agravos.length ?? agravos.length) > 1;
  const coletados = LISTA_AGRAVOS.filter((a) => estados.find((e) => e.id === a.id)?.estado === "coletado").map((a) => a.id);
  const opcoes = dados?.opcoes;

  const buscar = useCallback(async (as: AgravoId[], ids: string[], ps: PeriodoEdit[]) => {
    if (!ps.length || !as.length) return;
    setCarregando(true);
    setErro(null);
    // Sem recorte marcado a consulta continua: ela traz as opções (capitais com série) da doença escolhida.
    // "BR" só serve de recorte de apoio e a linha é descartada abaixo.
    const qs = new URLSearchParams({ agravos: as.join(","), recortes: (ids.length ? ids : ["BR"]).join(","), periodos: ps.map(paraParametro).join(",") });
    try {
      const r = await fetch(`/api/comparar?${qs}`, { cache: "no-store" });
      const corpo = await r.json();
      if (!r.ok) throw new Error(corpo?.mensagem ?? `HTTP ${r.status}`);
      const resposta = corpo as RespostaComparacao;
      setDados(ids.length ? resposta : { ...resposta, linhas: [] });
      const url = new URL(window.location.href);
      url.search = qs.toString();
      window.history.replaceState(null, "", url);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao consultar a API.");
    } finally {
      setCarregando(false);
    }
  }, []);

  // consulta com pequeno atraso: editar um mês não dispara uma requisição por tecla
  const primeira = useRef(true);
  useEffect(() => {
    if (primeira.current && inicial) {
      primeira.current = false;
      return;
    }
    const incompletos = periodos.some((p) => !p.inicio || !p.fim || p.inicio > p.fim);
    if (incompletos) return;
    const t = setTimeout(() => void buscar(agravos, selecionados, periodos), 300);
    return () => clearTimeout(t);
  }, [agravos, selecionados, periodos, buscar, inicial]);

  useEffect(() => {
    const chaves = dados?.linhas.map((l) => l.chave) ?? [];
    if (chaves.length && !chaves.includes(recorteSerie)) setRecorteSerie(chaves[0]);
  }, [dados, recorteSerie]);

  /* ---------------------------------------------------------------- opções por nível e região */
  const lista = useMemo(() => {
    if (!opcoes) return [];
    if (nivel === "regiao") {
      return [{ id: "BR", rotulo: "Brasil", sub: "27 UFs", ok: true }, ...opcoes.regioes.map((r) => ({ id: `R:${r}`, rotulo: r, sub: "região", ok: true }))];
    }
    if (nivel === "uf") {
      return opcoes.ufs.filter((u) => !regiao || u.regiao === regiao).map((u) => ({ id: `UF:${u.sigla}`, rotulo: u.nome, sub: u.sigla, ok: true }));
    }
    return opcoes.capitais
      .filter((c) => !regiao || c.regiao === regiao)
      .map((c) => ({ id: `CAP:${c.codigo}`, rotulo: c.nome, sub: c.ufSigla, ok: c.disponivel }));
  }, [opcoes, nivel, regiao]);

  const rotuloDe = useCallback(
    (id: string) => {
      if (id === "BR") return "Brasil";
      if (id.startsWith("R:")) return id.slice(2);
      if (id.startsWith("UF:")) return opcoes?.ufs.find((u) => `UF:${u.sigla}` === id)?.nome ?? id.slice(3);
      const c = opcoes?.capitais.find((x) => `CAP:${x.codigo}` === id);
      return c ? `${c.nome} (${c.ufSigla})` : id;
    },
    [opcoes],
  );

  const alternar = (id: string) =>
    setSelecionados((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= LIMITES.recortes ? s : [...s, id]));

  const selecionarVisiveis = () =>
    setSelecionados((s) => [...new Set([...s, ...lista.filter((o) => o.ok).map((o) => o.id)])].slice(0, LIMITES.recortes));

  // liga/desliga uma doença; pelo menos uma fica marcada
  const alternarAgravo = (id: AgravoId) =>
    setAgravos((as) =>
      as.includes(id) ? (as.length > 1 ? as.filter((x) => x !== id) : as) : LISTA_AGRAVOS.map((a) => a.id).filter((x) => x === id || as.includes(x)),
    );
  const todasDoencas = coletados.length > 1 && coletados.every((id) => agravos.includes(id));

  /* ---------------------------------------------------------------- períodos */
  const alterarPeriodo = (i: number, campo: keyof PeriodoEdit, valor: string) =>
    setPeriodos((ps) => ps.map((p, k) => (k === i ? { ...p, [campo]: valor } : p)));
  const removerPeriodo = (i: number) => setPeriodos((ps) => (ps.length > 1 ? ps.filter((_, k) => k !== i) : ps));
  const adicionarPeriodo = () =>
    setPeriodos((ps) => {
      if (ps.length >= LIMITES.periodos) return ps;
      const ult = ps[ps.length - 1];
      const a = Number(ult.inicio.slice(0, 4)) - 1;
      return [...ps, { inicio: `${a}${ult.inicio.slice(4)}`, fim: `${Number(ult.fim.slice(0, 4)) - 1}${ult.fim.slice(4)}` }];
    });

  const cobertura = dados?.cobertura ?? { inicio: null, fim: null };
  const listaAtalhos = atalhos(cobertura);
  const tamanhosDiferentes = new Set((dados?.periodos ?? []).map((p) => p.meses)).size > 1;
  useEffect(() => {
    // períodos de tamanhos diferentes: a métrica "no período" engana; muda para "por mês"
    if (tamanhosDiferentes) setMetrica((m) => (m === "taxa" ? "taxaMes" : m === "casos" ? "casosMes" : m));
  }, [tamanhosDiferentes]);

  /* ---------------------------------------------------------------- saída */
  const rotulosPeriodos = (dados?.periodos ?? []).map((p) => p.rotulo);
  const formatar = formatoDe(metrica);
  const rotuloLinha = (l: LinhaComparacao) => (varias ? `${l.rotulo} · ${AGRAVOS[l.agravo].nome}` : l.rotulo);
  const linhasGrafico = (dados?.linhas ?? []).map((l) => ({
    id: l.chave,
    rotulo: rotuloLinha(l),
    // ponto com a cor de identificação da doença (a cor da barra continua sendo a do período)
    cor: varias ? AGRAVOS[l.agravo].cor : undefined,
    valores: l.valores.map((v) => ({ valor: valorDe(v, metrica), motivo: motivoDe(v) })),
  }));
  const linhaSerie: LinhaComparacao | undefined = dados?.linhas.find((l) => l.chave === recorteSerie) ?? dados?.linhas[0];

  const baixarCsv = () => {
    if (!dados) return;
    const cab = ["doenca", "recorte", "nivel", "tipo", ...dados.periodos.flatMap((p) => [`casos_${p.rotulo}`, `taxa100mil_${p.rotulo}`, `populacao_media_${p.rotulo}`]), ...dados.periodos.slice(1).map((p) => `var_taxa_mes_pct_${p.rotulo}_vs_${dados.periodos[0].rotulo}`)];
    const linhas = dados.linhas.map((l) =>
      [
        AGRAVOS[l.agravo].nome,
        `"${l.rotulo}"`,
        l.nivel,
        l.tipo,
        ...l.valores.flatMap((v) => [v.casosEstimados ?? "", v.taxaPor100Mil ?? "", v.populacaoMedia ?? ""]),
        ...l.variacoes.map((x) => x.taxaPorMesPct ?? ""),
      ].join(";"),
    );
    const texto = [
      `# HealthData Brasil — comparacao de ${dados.porAgravo.map((a) => a.nome).join(", ")}`,
      ...dados.porAgravo.map(
        (a) => `# ${a.nome}: ${a.definicao}; fonte ${a.fonte} + IBGE (populacao); ${a.metodoColeta === "amostragem" ? "estimado por amostragem" : "contagem censitaria"}`,
      ),
      `# Celulas com < 5 registros na amostra suprimidas`,
      "",
      cab.join(";"),
      ...linhas,
    ].join("\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${texto}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `healthdata-comparacao-${agravos.join("-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const algumaColetada = agravos.some((a) => coletados.includes(a));

  return (
    <>
      {/* ------------------------------------------------------------ filtros */}
      <div className="relative z-30 border-b border-line bg-canvas/80 backdrop-blur-xl lg:sticky lg:top-16">
        <div className="wrap flex flex-wrap items-center gap-x-5 gap-y-3 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="kicker hidden shrink-0 sm:inline">Doenças</span>
            <div role="group" aria-label="Doenças na comparação" className="flex flex-wrap items-center gap-1 rounded-full border border-line-strong bg-surface p-1">
              {LISTA_AGRAVOS.map((a) => {
                const ativo = agravos.includes(a.id);
                const ok = coletados.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={ativo}
                    disabled={!ok}
                    title={ok ? undefined : `${a.nome}: sem coleta publicada`}
                    onClick={() => alternarAgravo(a.id)}
                    className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      ativo ? "bg-ink text-canvas" : "text-ink-soft hover:text-ink"
                    }`}
                  >
                    <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: a.cor }} />
                    {a.nome}
                  </button>
                );
              })}
              {coletados.length > 1 && (
                <button
                  type="button"
                  aria-pressed={todasDoencas}
                  onClick={() => setAgravos(todasDoencas ? [coletados[0]] : coletados)}
                  className="mono rounded-full px-3 py-1 text-[12px] text-brand hover:text-ink"
                >
                  {todasDoencas ? "só uma" : "todas"}
                </button>
              )}
            </div>
          </div>
          <div className="relative grid grid-cols-3 rounded-full border border-line-strong bg-surface p-0.5" role="group" aria-label="Nível territorial">
            {(["regiao", "uf", "capital"] as const).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={nivel === n}
                onClick={() => setNivel(n)}
                className={`mono rounded-full px-3 py-1 text-[13px] transition-colors ${nivel === n ? "bg-ink text-canvas" : "text-ink-mute hover:text-ink"}`}
              >
                {n === "regiao" ? "regiões" : n === "uf" ? "UFs" : "capitais"}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="regiao" className="kicker">
              Região
            </label>
            <select
              id="regiao"
              value={regiao}
              disabled={nivel === "regiao"}
              onChange={(e) => setRegiao(e.target.value)}
              className="mono border border-line-strong px-3 py-1.5 text-[13px] transition-colors hover:border-brand focus:border-brand focus:outline-none disabled:opacity-40"
            >
              <option value="">Todas</option>
              {(opcoes?.regioes ?? []).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="ml-auto flex items-center gap-3">
            {carregando && (
              <span className="swap-in mono flex items-center gap-2 rounded-full bg-accent-wash px-2.5 py-1 text-[13px] text-accent">
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent/30 border-t-accent" />
                consultando API
              </span>
            )}
            <button type="button" onClick={baixarCsv} disabled={!dados?.linhas.length} className="btn btn--secondary px-3 py-1.5 text-[13px] disabled:opacity-40">
              Exportar CSV
            </button>
          </div>
        </div>
      </div>

      <div className="wrap py-10">
        {!algumaColetada ? (
          <Aviso>{nomes} ainda sem coleta publicada: não há o que comparar.</Aviso>
        ) : (
          <div className="grid gap-8 lg:grid-cols-[22rem_1fr]">
            {/* -------------------------------------------------------- painel de escolha */}
            <aside className="space-y-6">
              <section className="box p-5">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-display text-lg">Recortes</h2>
                  <span className="mono text-[13px] text-ink-mute">
                    {selecionados.length}/{LIMITES.recortes}
                  </span>
                </div>
                {selecionados.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {selecionados.map((id) => (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => alternar(id)}
                          className="mono flex items-center gap-1.5 rounded-full bg-brand-wash px-2.5 py-1 text-[12px] text-ink hover:bg-danger-wash"
                          aria-label={`Remover ${rotuloDe(id)}`}
                        >
                          {rotuloDe(id)} <span aria-hidden>×</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-4 flex gap-2">
                  <button type="button" onClick={selecionarVisiveis} className="btn btn--secondary px-2.5 py-1 text-[12px]">
                    {nivel === "regiao" ? "Todas as regiões" : regiao ? `Todas do ${regiao}` : "Todas da lista"}
                  </button>
                  <button type="button" onClick={() => setSelecionados([])} className="btn btn--secondary px-2.5 py-1 text-[12px]">
                    Limpar
                  </button>
                </div>
                <ul className="mt-4 max-h-[22rem] space-y-0.5 overflow-y-auto pr-1">
                  {lista.map((o) => {
                    const marcado = selecionados.includes(o.id);
                    const cheio = !marcado && selecionados.length >= LIMITES.recortes;
                    return (
                      <li key={o.id}>
                        <label
                          className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-[0.86rem] hover:bg-brand-wash/50 ${!o.ok || cheio ? "opacity-50" : ""}`}
                          title={!o.ok ? `A coleta atual de ${nomes} não traz a série desta capital.` : undefined}
                        >
                          <input type="checkbox" checked={marcado} disabled={(!o.ok && !marcado) || cheio} onChange={() => alternar(o.id)} className="accent-[var(--color-brand)]" />
                          <span className="flex-1 truncate">{o.rotulo}</span>
                          <span className="mono text-[12px] text-ink-mute">{o.ok ? o.sub : "sem série"}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                {nivel === "capital" && !dados?.capitaisDisponiveis && (
                  <p className="mt-3 text-[13px] leading-relaxed text-ink-mute">
                    A coleta atual de {nomes} não guarda a série por capital. Ela entra na próxima coleta do ETL.
                  </p>
                )}
              </section>

              <section className="box p-5">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-display text-lg">Períodos</h2>
                  <span className="mono text-[13px] text-ink-mute">
                    {periodos.length}/{LIMITES.periodos}
                  </span>
                </div>
                <p className="mt-1 text-[13px] text-ink-mute">
                  O 1º período é a base das variações. Dados de {cobertura.inicio ? rotuloPeriodo(cobertura.inicio, cobertura.inicio) : "—"} a{" "}
                  {cobertura.fim ? rotuloPeriodo(cobertura.fim, cobertura.fim) : "—"}.
                </p>
                <ol className="mt-4 space-y-3">
                  {periodos.map((p, i) => (
                    <li key={i} className="rounded-lg border border-line p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-2 text-[13px] font-medium text-ink">
                          <span aria-hidden className="h-3 w-3 rounded-[3px]" style={{ background: CORES_PERIODO[i] }} />
                          {p.inicio && p.fim && p.inicio <= p.fim ? rotuloPeriodo(p.inicio, p.fim) : `Período ${i + 1}`}
                        </span>
                        <button
                          type="button"
                          onClick={() => removerPeriodo(i)}
                          disabled={periodos.length === 1}
                          aria-label={`Remover período ${i + 1}`}
                          className="px-1 text-ink-mute hover:text-danger disabled:opacity-30"
                        >
                          ×
                        </button>
                      </div>
                      <div className="mt-2 grid grid-cols-[2.2rem_1fr] items-center gap-x-2 gap-y-1.5">
                        <span className="mono text-[12px] text-ink-mute">de</span>
                        <input
                          type="month"
                          aria-label={`Início do período ${i + 1}`}
                          value={p.inicio}
                          min={cobertura.inicio ?? undefined}
                          max={cobertura.fim ?? undefined}
                          onChange={(e) => alterarPeriodo(i, "inicio", e.target.value)}
                          className="mono w-full min-w-0 border border-line-strong px-2 py-1 text-[12px] focus:border-brand focus:outline-none"
                        />
                        <span className="mono text-[12px] text-ink-mute">até</span>
                        <input
                          type="month"
                          aria-label={`Fim do período ${i + 1}`}
                          value={p.fim}
                          min={cobertura.inicio ?? undefined}
                          max={cobertura.fim ?? undefined}
                          onChange={(e) => alterarPeriodo(i, "fim", e.target.value)}
                          className="mono w-full min-w-0 border border-line-strong px-2 py-1 text-[12px] focus:border-brand focus:outline-none"
                        />
                      </div>
                    </li>
                  ))}
                </ol>
                {periodos.some((p) => p.inicio > p.fim) && <p className="mt-2 text-[13px] text-danger">Há período com início depois do fim.</p>}
                <button
                  type="button"
                  onClick={adicionarPeriodo}
                  disabled={periodos.length >= LIMITES.periodos}
                  className="btn btn--secondary mt-4 px-2.5 py-1 text-[12px] disabled:opacity-40"
                >
                  + período (ano anterior)
                </button>
                <div className="mt-5 border-t border-line pt-4">
                  <p className="kicker">Atalhos</p>
                  <ul className="mt-2 space-y-1">
                    {listaAtalhos.map((a) => (
                      <li key={a.rotulo}>
                        <button type="button" onClick={() => setPeriodos(a.periodos)} className="text-left text-[13px] text-brand link-underline">
                          {a.rotulo}
                          <span className="mono ml-1.5 text-[12px] text-ink-mute">{a.periodos.map((p) => rotuloPeriodo(p.inicio, p.fim)).join(" × ")}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            </aside>

            {/* -------------------------------------------------------- resultados */}
            <div className="min-w-0 space-y-8">
              {erro && (
                <div className="rounded-xl border border-danger/30 bg-danger-wash px-5 py-4 text-[0.85rem] text-danger">{erro}</div>
              )}
              {dados && (
                <>
                  <ul className="space-y-1">
                    {dados.porAgravo.map((a) => (
                      <li key={a.agravo} className="flex items-baseline gap-2 text-[13px] text-ink-mute">
                        <span aria-hidden className="h-2 w-2 shrink-0 translate-y-[-1px] rounded-full" style={{ background: AGRAVOS[a.agravo].cor }} />
                        <span>
                          <span className="font-medium text-ink">{a.nome}</span> · {a.definicao} · fonte {a.fonte}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {[...dados.avisos, ...dados.periodos.flatMap((p) => p.avisos.map((a) => `${p.rotulo}: ${a}`))].map((a) => (
                    <Aviso key={a}>{a}</Aviso>
                  ))}

                  <section className={`box p-6 transition-opacity ${carregando ? "opacity-60" : ""}`} aria-labelledby="barras">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 id="barras" className="font-display text-xl">
                        Recortes × períodos
                      </h2>
                      <select
                        aria-label="Métrica"
                        value={metrica}
                        onChange={(e) => setMetrica(e.target.value as Metrica)}
                        className="mono border border-line-strong px-3 py-1.5 text-[13px] focus:border-brand focus:outline-none"
                      >
                        {METRICAS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.rotulo}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="mt-3">
                      <LegendaPeriodos periodos={rotulosPeriodos} />
                    </div>
                    <div className="mt-4">
                      <BarrasComparadas linhas={linhasGrafico} periodos={rotulosPeriodos} formatar={formatar} />
                    </div>
                  </section>

                  <section className={`box p-6 transition-opacity ${carregando ? "opacity-60" : ""}`} aria-labelledby="serie">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 id="serie" className="font-display text-xl">
                        Série mensal por período
                      </h2>
                      <select
                        aria-label="Recorte da série"
                        value={linhaSerie?.chave ?? ""}
                        onChange={(e) => setRecorteSerie(e.target.value)}
                        className="mono border border-line-strong px-3 py-1.5 text-[13px] focus:border-brand focus:outline-none"
                      >
                        {dados.linhas.map((l) => (
                          <option key={l.chave} value={l.chave}>
                            {rotuloLinha(l)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="mt-1 text-[13px] text-ink-mute">
                      {linhaSerie ? AGRAVOS[linhaSerie.agravo].unidadeContagem : "casos"} {linhaSerie?.tipo === "observado" ? "observados" : "estimados"} por mês, alinhados pelo mês relativo de cada período.
                    </p>
                    <div className="mt-3">
                      <LegendaPeriodos periodos={rotulosPeriodos} />
                    </div>
                    <div className="mt-4">
                      <SeriesSobrepostas
                        series={(linhaSerie?.series ?? []).map((pontos, i) => ({ rotulo: rotulosPeriodos[i], pontos }))}
                        formatar={(n) => (n >= 10000 ? compacto(n) : int(n))}
                      />
                    </div>
                  </section>

                  <section aria-labelledby="tabela">
                    <h2 id="tabela" className="font-display text-xl">
                      Tabela da comparação
                    </h2>
                    <p className="kicker mt-1">Casos e taxa no período · variação da taxa por mês contra {rotulosPeriodos[0]}</p>
                    <div className="table-shell mt-4 overflow-x-auto border border-line">
                      <table className="w-full min-w-[720px] border-collapse text-[0.8rem]">
                        <thead>
                          <tr className="bg-canvas-deep text-left">
                            <th className="px-3 py-2 font-medium">Recorte</th>
                            {dados.periodos.map((p, i) => (
                              <th key={p.rotulo + i} className="px-3 py-2 text-right font-medium">
                                <span className="inline-flex items-center gap-1.5">
                                  <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: CORES_PERIODO[i] }} />
                                  {p.rotulo}
                                </span>
                              </th>
                            ))}
                            {dados.periodos.slice(1).map((p, i) => (
                              <th key={`v${i}`} className="px-3 py-2 text-right font-medium">
                                Δ {p.rotulo}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {dados.linhas.map((l) => (
                            <tr key={l.chave} className="border-t border-line">
                              <td className="px-3 py-2">
                                <span className="font-medium">{l.rotulo}</span>
                                {varias && (
                                  <span className="ml-2 inline-flex items-center gap-1 text-[12px] text-ink-soft">
                                    <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: AGRAVOS[l.agravo].cor }} />
                                    {AGRAVOS[l.agravo].nome}
                                  </span>
                                )}
                                <span className="mono ml-2 text-[11px] text-ink-mute">{l.tipo}</span>
                              </td>
                              {l.valores.map((v, i) => (
                                <td key={i} className="mono px-3 py-2 text-right">
                                  {v.casosEstimados === null ? (
                                    <span className="text-ink-mute">{motivoDe(v)}</span>
                                  ) : (
                                    <>
                                      {int(v.casosEstimados)}
                                      <span className="block text-[11px] text-ink-mute">{v.taxaPor100Mil === null ? "taxa n/d" : `${taxa(v.taxaPor100Mil)} /100k`}</span>
                                    </>
                                  )}
                                </td>
                              ))}
                              {l.variacoes.map((x, i) => (
                                <td
                                  key={i}
                                  className={`mono px-3 py-2 text-right ${x.taxaPorMesPct === null ? "text-ink-mute" : x.taxaPorMesPct > 0 ? "text-danger" : "text-ok"}`}
                                >
                                  {sinal(x.taxaPorMesPct)}
                                  <span className="block text-[11px] text-ink-mute">{x.taxaDiferenca === null ? "" : `${sinal(x.taxaDiferenca, "")} /100k`}</span>
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <NotaMetodologica>
                    Taxa no período = casos ÷ população média dos meses (IBGE) × 100 mil. As variações comparam a taxa por mês, então
                    períodos de tamanhos diferentes não distorcem a diferença. Recortes “estimado” vêm da amostra de cada doença; “observado”
                    são séries coletadas inteiras (as capitais, na dengue). Células com menos de 5 registros na amostra ficam suprimidas.
                  </NotaMetodologica>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

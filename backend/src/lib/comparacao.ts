import { AGRAVOS, type AgravoId } from "./agravos";
import type { AgravoUF, PopulacaoMunicipio, SerieCapital } from "./types";
import { dadosAgravo, populacaoDaUf, type Base } from "./data";

/**
 * Comparação entre recortes territoriais (Brasil, regiões, UFs e capitais) em
 * vários períodos. Função pura sobre a Base: a mesma conta serve a /api/comparar
 * e a qualquer teste.
 *
 * Regras
 *  - Período = intervalo fechado de meses (AAAA-MM..AAAA-MM). Casos = soma dos
 *    meses (estimados quando a doença é amostrada; observados nas capitais
 *    coletadas inteiras).
 *  - Taxa no período = casos ÷ população média dos meses × 100 mil (cada mês
 *    usa a população do seu ano).
 *  - Variação entre períodos é calculada por MÊS (casos/mês e taxa/mês): assim
 *    comparar um trimestre com um ano inteiro não infla a diferença.
 *  - Célula com menos de 5 registros na amostra é suprimida (mesma regra de
 *    minimização do painel), e a variação dela não é calculada.
 *  - Meses fora da cobertura da coleta geram aviso; período sem nenhum mês
 *    coberto fica "sem dados", nunca zero.
 */

export const LIMITES = { recortes: 12, periodos: 4, mesesPorPeriodo: 240, agravos: 4 };
const SUPRESSAO = 5;

export type NivelRecorte = "brasil" | "regiao" | "uf" | "capital";

export type Periodo = { inicio: string; fim: string; rotulo: string };

export type ValorPeriodo = {
  disponivel: boolean;
  suprimido: boolean;
  casosEstimados: number | null;
  casosAmostra: number | null;
  /** Meses do período com dado na série do recorte. */
  mesesComDado: number;
  populacaoMedia: number | null;
  taxaPor100Mil: number | null;
  casosPorMes: number | null;
  taxaPorMes: number | null;
};

export type Variacao = {
  de: number;
  para: number;
  /** Variação % de casos por mês (null se algum lado indisponível/suprimido ou base zero). */
  casosPorMesPct: number | null;
  /** Variação % da taxa por mês. */
  taxaPorMesPct: number | null;
  /** Diferença absoluta da taxa no período (pontos por 100 mil). */
  taxaDiferenca: number | null;
};

export type LinhaComparacao = {
  /** Chave única da linha: doença + recorte (várias doenças podem ter o mesmo recorte). */
  chave: string;
  agravo: AgravoId;
  id: string;
  nivel: NivelRecorte;
  rotulo: string;
  ufSigla: string | null;
  regiao: string | null;
  valores: ValorPeriodo[];
  variacoes: Variacao[];
  /** Série mensal de cada período, alinhada pelo mês relativo (1º mês, 2º mês…). */
  series: { mes: string; valor: number | null }[][];
  /** Recorte medido por amostra (estimado) ou observado inteiro. */
  tipo: "estimado" | "observado";
  /** A coleta da doença não tem série para este recorte (capital em coleta antiga). */
  semSerie: boolean;
};

export type OpcoesComparacao = {
  regioes: string[];
  ufs: { sigla: string; nome: string; regiao: string | null }[];
  capitais: { codigo: string; nome: string; ufSigla: string; regiao: string | null; disponivel: boolean; agravosComSerie: AgravoId[] }[];
};

/** O que vale para cada doença da comparação (definição, fonte e cobertura da coleta). */
export type ResumoAgravoComparacao = {
  agravo: AgravoId;
  nome: string;
  definicao: string;
  unidadeContagem: string;
  fonte: string;
  metodoColeta: "amostragem" | "censo";
  cobertura: { inicio: string | null; fim: string | null };
  capitaisDisponiveis: boolean;
};

export type RespostaComparacao = {
  /** Doenças comparadas, na ordem pedida. `agravo` e os campos abaixo dele repetem a 1ª (compatibilidade). */
  agravos: AgravoId[];
  porAgravo: ResumoAgravoComparacao[];
  agravo: AgravoId;
  definicao: string;
  unidadeContagem: string;
  fonte: string;
  metodoColeta: "amostragem" | "censo";
  cobertura: { inicio: string | null; fim: string | null };
  capitaisDisponiveis: boolean;
  periodos: (Periodo & { meses: number; avisos: string[] })[];
  linhas: LinhaComparacao[];
  avisos: string[];
  opcoes: OpcoesComparacao;
};

/* ------------------------------------------------------------------ períodos */

const RE_MES = /^(\d{4})-(0[1-9]|1[0-2])$/;
const RE_ANO = /^\d{4}$/;

/** "2024" → ano inteiro; "2024-03" → um mês; "2024-01..2024-06" → intervalo. Devolve null se inválido. */
export function lerPeriodo(texto: string): Periodo | null {
  const t = texto.trim();
  let inicio: string;
  let fim: string;
  if (RE_ANO.test(t)) {
    inicio = `${t}-01`;
    fim = `${t}-12`;
  } else if (RE_MES.test(t)) {
    inicio = fim = t;
  } else {
    const partes = t.split("..");
    if (partes.length !== 2) return null;
    const [a, b] = partes.map((p) => p.trim());
    inicio = RE_ANO.test(a) ? `${a}-01` : a;
    fim = RE_ANO.test(b) ? `${b}-12` : b;
    if (!RE_MES.test(inicio) || !RE_MES.test(fim)) return null;
  }
  if (inicio > fim) return null;
  if (mesesEntre(inicio, fim).length > LIMITES.mesesPorPeriodo) return null;
  return { inicio, fim, rotulo: rotuloPeriodo(inicio, fim) };
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const nomeMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;

export function rotuloPeriodo(inicio: string, fim: string): string {
  if (inicio === fim) return nomeMes(inicio);
  if (inicio.endsWith("-01") && fim.endsWith("-12")) {
    return inicio.slice(0, 4) === fim.slice(0, 4) ? inicio.slice(0, 4) : `${inicio.slice(0, 4)}–${fim.slice(0, 4)}`;
  }
  return `${nomeMes(inicio)}–${nomeMes(fim)}`;
}

export function mesesEntre(inicio: string, fim: string): string[] {
  const saida: string[] = [];
  let a = Number(inicio.slice(0, 4));
  let m = Number(inicio.slice(5, 7));
  const fimN = Number(fim.slice(0, 4)) * 12 + Number(fim.slice(5, 7));
  while (a * 12 + m <= fimN && saida.length <= LIMITES.mesesPorPeriodo) {
    saida.push(`${a}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      a++;
    }
  }
  return saida;
}

/* ------------------------------------------------------------------ séries */

/** Série mensal de um recorte: estimado, amostra e população por ano. */
type Serie = {
  estimado: Record<string, number>;
  amostra: Record<string, number>;
  populacao: (ano: number) => number | null;
  tipo: "estimado" | "observado";
};

function somarSeries(ufs: AgravoUF[]) {
  const estimado: Record<string, number> = {};
  const amostra: Record<string, number> = {};
  for (const u of ufs) {
    for (const [k, v] of Object.entries(u.porMesEstimado ?? {})) estimado[k] = (estimado[k] ?? 0) + v;
    for (const [k, v] of Object.entries(u.porMes ?? {})) amostra[k] = (amostra[k] ?? 0) + v;
  }
  return { estimado, amostra };
}

/** Soma da população das UFs no ano; null se faltar alguma (evita taxa com denominador parcial). */
function populacaoDeUfs(base: Base, ufCodigos: (string | null)[], ano: number): number | null {
  let total = 0;
  for (const c of ufCodigos) {
    const p = populacaoDaUf(base, c, ano).valor;
    if (p === null) return null;
    total += p;
  }
  return total;
}

function populacaoCapital(pop: PopulacaoMunicipio[], codigo: string, ano: number): number | null {
  const serie = pop.filter((p) => p.municipioCodigo === codigo);
  if (!serie.length) return null;
  const maisProxima = [...serie].sort((a, b) => Math.abs(a.ano - ano) - Math.abs(b.ano - ano) || b.ano - a.ano)[0];
  return Math.abs(maisProxima.ano - ano) > 3 ? null : maisProxima.populacao;
}

function capitaisDoAgravo(base: Base, agravo: AgravoId): SerieCapital[] {
  return dadosAgravo(base, agravo).capitais ?? [];
}

type Recorte = { id: string; nivel: NivelRecorte; rotulo: string; ufSigla: string | null; regiao: string | null; serie: Serie | null };

function montarRecorte(base: Base, agravo: AgravoId, id: string): Recorte | null {
  const dados = dadosAgravo(base, agravo);
  const tipoAgravo = AGRAVOS[agravo].metodoColeta === "censo" ? "observado" : "estimado";

  if (id === "BR") {
    const { estimado, amostra } = somarSeries(dados.ufs);
    const codigos = base.ufs.map((u) => u.codigo);
    return {
      id,
      nivel: "brasil",
      rotulo: "Brasil",
      ufSigla: null,
      regiao: null,
      serie: { estimado, amostra, populacao: (ano) => populacaoDeUfs(base, codigos, ano), tipo: tipoAgravo },
    };
  }

  if (id.startsWith("R:")) {
    const regiao = id.slice(2);
    const ufsRegiao = base.ufs.filter((u) => u.regiao === regiao);
    if (!ufsRegiao.length) return null;
    const siglas = new Set(ufsRegiao.map((u) => u.sigla));
    const { estimado, amostra } = somarSeries(dados.ufs.filter((u) => siglas.has(u.ufSigla)));
    const codigos = ufsRegiao.map((u) => u.codigo);
    return {
      id,
      nivel: "regiao",
      rotulo: regiao,
      ufSigla: null,
      regiao,
      serie: { estimado, amostra, populacao: (ano) => populacaoDeUfs(base, codigos, ano), tipo: tipoAgravo },
    };
  }

  if (id.startsWith("UF:")) {
    const sigla = id.slice(3).toUpperCase();
    const uf = base.ufs.find((u) => u.sigla === sigla);
    if (!uf) return null;
    const d = dados.ufs.find((u) => u.ufSigla === sigla);
    return {
      id: `UF:${sigla}`,
      nivel: "uf",
      rotulo: uf.nome,
      ufSigla: sigla,
      regiao: uf.regiao,
      serie: d
        ? { estimado: d.porMesEstimado ?? {}, amostra: d.porMes ?? {}, populacao: (ano) => populacaoDaUf(base, uf.codigo, ano).valor, tipo: tipoAgravo }
        : { estimado: {}, amostra: {}, populacao: (ano) => populacaoDaUf(base, uf.codigo, ano).valor, tipo: tipoAgravo },
    };
  }

  if (id.startsWith("CAP:")) {
    const codigo = id.slice(4);
    const cap = capitaisDoAgravo(base, agravo).find((c) => c.codigo === codigo || c.codigo.slice(0, 6) === codigo.slice(0, 6));
    const info = OPCOES_CAPITAIS.find((c) => c.codigo === codigo);
    if (!info) return null;
    const uf = base.ufs.find((u) => u.sigla === info.ufSigla);
    // Capital observada inteira (porMes == porMesEstimado) é "observado"; senão, estimada pela amostra da doença.
    const tipoCapital = cap && JSON.stringify(cap.porMes) === JSON.stringify(cap.porMesEstimado) ? "observado" : "estimado";
    return {
      id: `CAP:${codigo}`,
      nivel: "capital",
      rotulo: `${info.nome} (${info.ufSigla})`,
      ufSigla: info.ufSigla,
      regiao: uf?.regiao ?? null,
      serie: cap
        ? {
            estimado: cap.porMesEstimado,
            amostra: cap.porMes,
            populacao: (ano) => populacaoCapital(base.populacaoCapitais ?? [], codigo, ano),
            tipo: tipoCapital,
          }
        : null,
    };
  }
  return null;
}

/* ------------------------------------------------------------------ cálculo */

const arred = (v: number, casas = 2) => Number(v.toFixed(casas));

function valorNoPeriodo(serie: Serie | null, periodo: Periodo, ultimoMes: string | null, primeiroMes: string | null): ValorPeriodo {
  const vazio: ValorPeriodo = {
    disponivel: false,
    suprimido: false,
    casosEstimados: null,
    casosAmostra: null,
    mesesComDado: 0,
    populacaoMedia: null,
    taxaPor100Mil: null,
    casosPorMes: null,
    taxaPorMes: null,
  };
  if (!serie) return vazio;
  const meses = mesesEntre(periodo.inicio, periodo.fim);
  // Mês coberto = dentro da janela observada da coleta. Dentro dela, ausência de registro é zero real.
  const cobertos = meses.filter((m) => (!primeiroMes || m >= primeiroMes) && (!ultimoMes || m <= ultimoMes));
  if (!cobertos.length) return vazio;

  let estimado = 0;
  let amostra = 0;
  let somaPop = 0;
  let mesesPop = 0;
  let mesesComDado = 0;
  for (const m of cobertos) {
    if (m in serie.estimado || m in serie.amostra) mesesComDado++;
    estimado += serie.estimado[m] ?? 0;
    amostra += serie.amostra[m] ?? 0;
    const p = serie.populacao(Number(m.slice(0, 4)));
    if (p !== null) {
      somaPop += p;
      mesesPop++;
    }
  }
  const populacaoMedia = mesesPop === cobertos.length ? Math.round(somaPop / mesesPop) : null;
  const suprimido = amostra > 0 && amostra < SUPRESSAO;
  const taxa = !suprimido && populacaoMedia ? (estimado / populacaoMedia) * 100000 : null;
  return {
    disponivel: true,
    suprimido,
    casosEstimados: suprimido ? null : Math.round(estimado),
    casosAmostra: suprimido ? null : Math.round(amostra),
    mesesComDado,
    populacaoMedia,
    taxaPor100Mil: taxa === null ? null : arred(taxa),
    casosPorMes: suprimido ? null : arred(estimado / cobertos.length, 1),
    taxaPorMes: taxa === null ? null : arred(taxa / cobertos.length, 3),
  };
}

function variacao(a: ValorPeriodo, b: ValorPeriodo, de: number, para: number): Variacao {
  const pct = (x: number | null, y: number | null) => (x !== null && y !== null && x > 0 ? arred(((y - x) / x) * 100, 1) : null);
  return {
    de,
    para,
    casosPorMesPct: pct(a.casosPorMes, b.casosPorMes),
    taxaPorMesPct: pct(a.taxaPorMes, b.taxaPorMes),
    taxaDiferenca: a.taxaPor100Mil !== null && b.taxaPor100Mil !== null ? arred(b.taxaPor100Mil - a.taxaPor100Mil) : null,
  };
}

/** Capitais conhecidas (código IBGE de 7 dígitos). */
const OPCOES_CAPITAIS: { codigo: string; nome: string; ufSigla: string }[] = [
  { codigo: "1200401", nome: "Rio Branco", ufSigla: "AC" },
  { codigo: "2704302", nome: "Maceió", ufSigla: "AL" },
  { codigo: "1600303", nome: "Macapá", ufSigla: "AP" },
  { codigo: "1302603", nome: "Manaus", ufSigla: "AM" },
  { codigo: "2927408", nome: "Salvador", ufSigla: "BA" },
  { codigo: "2304400", nome: "Fortaleza", ufSigla: "CE" },
  { codigo: "5300108", nome: "Brasília", ufSigla: "DF" },
  { codigo: "3205309", nome: "Vitória", ufSigla: "ES" },
  { codigo: "5208707", nome: "Goiânia", ufSigla: "GO" },
  { codigo: "2111300", nome: "São Luís", ufSigla: "MA" },
  { codigo: "5103403", nome: "Cuiabá", ufSigla: "MT" },
  { codigo: "5002704", nome: "Campo Grande", ufSigla: "MS" },
  { codigo: "3106200", nome: "Belo Horizonte", ufSigla: "MG" },
  { codigo: "1501402", nome: "Belém", ufSigla: "PA" },
  { codigo: "2507507", nome: "João Pessoa", ufSigla: "PB" },
  { codigo: "4106902", nome: "Curitiba", ufSigla: "PR" },
  { codigo: "2611606", nome: "Recife", ufSigla: "PE" },
  { codigo: "2211001", nome: "Teresina", ufSigla: "PI" },
  { codigo: "3304557", nome: "Rio de Janeiro", ufSigla: "RJ" },
  { codigo: "2408102", nome: "Natal", ufSigla: "RN" },
  { codigo: "4314902", nome: "Porto Alegre", ufSigla: "RS" },
  { codigo: "1100205", nome: "Porto Velho", ufSigla: "RO" },
  { codigo: "1400100", nome: "Boa Vista", ufSigla: "RR" },
  { codigo: "4205407", nome: "Florianópolis", ufSigla: "SC" },
  { codigo: "3550308", nome: "São Paulo", ufSigla: "SP" },
  { codigo: "2800308", nome: "Aracaju", ufSigla: "SE" },
  { codigo: "1721000", nome: "Palmas", ufSigla: "TO" },
];

export function opcoesComparacao(base: Base, agravo: AgravoId): OpcoesComparacao {
  const regiaoDe = new Map(base.ufs.map((u) => [u.sigla, u.regiao]));
  const comSerie = new Set(capitaisDoAgravo(base, agravo).map((c) => c.codigo.slice(0, 6)));
  return {
    regioes: [...new Set(base.ufs.map((u) => u.regiao).filter((r): r is string => Boolean(r)))].sort(),
    ufs: [...base.ufs].sort((a, b) => a.nome.localeCompare(b.nome)).map((u) => ({ sigla: u.sigla, nome: u.nome, regiao: u.regiao })),
    capitais: [...OPCOES_CAPITAIS]
      .sort((a, b) => a.nome.localeCompare(b.nome))
      .map((c) => {
        const tem = comSerie.has(c.codigo.slice(0, 6));
        return { ...c, regiao: regiaoDe.get(c.ufSigla) ?? null, disponivel: tem, agravosComSerie: tem ? [agravo] : [] };
      }),
  };
}

export function comparar(base: Base, agravo: AgravoId, ids: string[], periodos: Periodo[]): RespostaComparacao {
  const def = AGRAVOS[agravo];
  const dados = dadosAgravo(base, agravo);
  const obs = dados.metodologia?.periodoObservado;
  // Cobertura da coleta em meses; anoInicial do catálogo corta o começo exibido.
  const inicioCatalogo = `${def.anoInicial}-01`;
  const inicioCob = obs?.min ? (obs.min.slice(0, 7) > inicioCatalogo ? obs.min.slice(0, 7) : inicioCatalogo) : inicioCatalogo;
  const fimCob = obs?.max ? obs.max.slice(0, 7) : null;
  const capitais = capitaisDoAgravo(base, agravo);
  const avisos: string[] = [];

  const periodosSaida = periodos.map((p) => {
    const meses = mesesEntre(p.inicio, p.fim);
    const av: string[] = [];
    const antes = meses.filter((m) => m < inicioCob).length;
    const depois = fimCob ? meses.filter((m) => m > fimCob).length : 0;
    if (antes) av.push(`${antes} ${antes === 1 ? "mês" : "meses"} antes do início da série (${nomeMes(inicioCob)}) ficam fora da conta.`);
    if (depois) av.push(`${depois} ${depois === 1 ? "mês" : "meses"} depois do último dado coletado (${fimCob ? nomeMes(fimCob) : "—"}) ficam fora da conta.`);
    const anoAtual = new Date().getFullYear();
    if (meses.some((m) => Number(m.slice(0, 4)) === anoAtual)) av.push("Inclui o ano corrente: as últimas semanas ainda recebem notificações atrasadas.");
    return { ...p, meses: meses.length, avisos: av };
  });

  const tamanhos = new Set(periodosSaida.map((p) => p.meses));
  if (tamanhos.size > 1) avisos.push("Os períodos têm tamanhos diferentes: as variações usam casos por mês e taxa por mês.");

  const linhas: LinhaComparacao[] = [];
  for (const id of ids) {
    const r = montarRecorte(base, agravo, id);
    if (!r) continue;
    if (r.nivel === "capital" && !r.serie) {
      avisos.push(`${r.rotulo}: sem série por capital na coleta atual (vem na próxima coleta).`);
    }
    const valores = periodos.map((p) => valorNoPeriodo(r.serie, p, fimCob, inicioCob));
    const variacoes = periodos.slice(1).map((_, i) => variacao(valores[0], valores[i + 1], 0, i + 1));
    const series = periodos.map((p) =>
      mesesEntre(p.inicio, p.fim).map((m) => {
        const coberto = m >= inicioCob && (!fimCob || m <= fimCob);
        return { mes: m, valor: r.serie && coberto ? Math.round(r.serie.estimado[m] ?? 0) : null };
      }),
    );
    linhas.push({ chave: `${agravo}|${r.id}`, agravo, id: r.id, nivel: r.nivel, rotulo: r.rotulo, ufSigla: r.ufSigla, regiao: r.regiao, valores, variacoes, series, tipo: r.serie?.tipo ?? "estimado", semSerie: !r.serie });
  }

  if (def.metodoColeta === "amostragem") {
    avisos.push("Valores estimados por amostragem: diferenças pequenas entre recortes ou períodos podem estar dentro do erro amostral.");
  }

  const resumo: ResumoAgravoComparacao = {
    agravo,
    nome: def.nome,
    definicao: def.rotuloContagem,
    unidadeContagem: def.unidadeContagem,
    fonte: def.fonte.curta,
    metodoColeta: def.metodoColeta,
    cobertura: { inicio: inicioCob, fim: fimCob },
    capitaisDisponiveis: capitais.length > 0,
  };
  return {
    agravos: [agravo],
    porAgravo: [resumo],
    agravo,
    definicao: def.rotuloContagem,
    unidadeContagem: def.unidadeContagem,
    fonte: def.fonte.curta,
    metodoColeta: def.metodoColeta,
    cobertura: { inicio: inicioCob, fim: fimCob },
    capitaisDisponiveis: capitais.length > 0,
    periodos: periodosSaida,
    linhas,
    avisos,
    opcoes: opcoesComparacao(base, agravo),
  };
}

/**
 * Várias doenças na mesma comparação: roda `comparar` para cada uma e junta as
 * linhas agrupadas por recorte (Bahia·Dengue, Bahia·Zika…). Avisos que valem
 * para todas as doenças aparecem uma vez; os de uma doença só levam o nome dela.
 */
export function compararVarios(base: Base, agravos: AgravoId[], ids: string[], periodos: Periodo[]): RespostaComparacao {
  const partes = agravos.map((a) => comparar(base, a, ids, periodos));
  if (partes.length === 1) return partes[0];

  // aviso de todas as doenças: uma vez; de algumas: "Zika, SRAG: aviso"
  const juntarAvisos = (listas: string[][]) => {
    const doencas = new Map<string, string[]>();
    listas.forEach((lista, i) => {
      for (const t of lista) doencas.set(t, [...(doencas.get(t) ?? []), AGRAVOS[agravos[i]].nome]);
    });
    return [...doencas.entries()].map(([t, nomes]) => (nomes.length === listas.length ? t : `${nomes.join(", ")}: ${t}`));
  };

  const primeira = partes[0];
  const avisos = [
    "Doenças diferentes têm definição de caso, fonte e cobertura próprias: compare taxas e tendências, não só valores absolutos.",
    ...juntarAvisos(partes.map((p) => p.avisos)),
  ];
  const periodosSaida = primeira.periodos.map((p, i) => ({ ...p, avisos: juntarAvisos(partes.map((x) => x.periodos[i].avisos)) }));

  // agrupa por recorte, na ordem pedida; dentro do recorte, na ordem das doenças
  const linhas = ids.flatMap((id) => partes.flatMap((p) => p.linhas.filter((l) => l.id === id || l.id === `UF:${id.slice(3).toUpperCase()}`)));
  const vistas = new Set<string>();
  // combinação que não existe (capital sem série naquela doença) sai da tabela; o aviso explica
  const unicas = linhas.filter((l) => !l.semSerie && (vistas.has(l.chave) ? false : (vistas.add(l.chave), true)));

  const capitais = primeira.opcoes.capitais.map((c, i) => {
    const com = partes.flatMap((p) => p.opcoes.capitais[i].agravosComSerie);
    return { ...c, disponivel: com.length > 0, agravosComSerie: com };
  });
  const inicios = partes.map((p) => p.cobertura.inicio).filter((x): x is string => Boolean(x)).sort();
  const fins = partes.map((p) => p.cobertura.fim).filter((x): x is string => Boolean(x)).sort();

  return {
    ...primeira,
    agravos,
    porAgravo: partes.flatMap((p) => p.porAgravo),
    cobertura: { inicio: inicios[0] ?? null, fim: fins[fins.length - 1] ?? null },
    capitaisDisponiveis: partes.some((p) => p.capitaisDisponiveis),
    periodos: periodosSaida,
    linhas: unicas,
    avisos,
    opcoes: { ...primeira.opcoes, capitais },
  };
}

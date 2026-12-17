import type { RespostaComparacao } from "@/lib/comparacao";
import { AGRAVOS, AGRAVO_IDS, FONTE_INFODENGUE, type AgravoId } from "@/lib/agravos";
import type {
  DadosAgravo,
  LinhaIndicador,
  Meta,
  PerfilUF,
  PopulacaoUF,
  SragUF,
  StatusFonte,
  UF,
} from "@/lib/types";

/**
 * Front-end (Vercel): NÃO acessa banco nem arquivos de dados. Toda a leitura vem
 * do back-end (Render) em GET /api/base; as funções abaixo só organizam esse
 * conteúdo para a primeira renderização das páginas.
 */

export type OrigemDados = "postgres" | "snapshot";

export type Base = {
  origem: OrigemDados;
  meta: Meta;
  ufs: UF[];
  populacao: PopulacaoUF[];
  /** Atalho para agravos.srag.ufs (mantido por compatibilidade). */
  srag: SragUF[];
  /** Um snapshot por agravo; SRAG é montado a partir de meta.json + srag.json. */
  agravos: Record<AgravoId, DadosAgravo>;
  erroBanco?: string;
};

const PERFIL_VAZIO: PerfilUF = {
  classificacao: {},
  evolucao: {},
  uti: {},
  hospitalizacao: {},
  vacinaGripe: {},
  sexo: {},
  faixaEtaria: {},
};

/** URL do back-end no Render (variável API_URL, definida na Vercel). */
function urlApi(): string {
  const url = process.env.API_URL ?? (process.env.NODE_ENV === "production" ? "" : "http://localhost:4000");
  if (!url) {
    throw new Error("API_URL não definida: configure a URL do back-end (Render) nas variáveis de ambiente da Vercel.");
  }
  return url.replace(/\/+$/, "");
}

/**
 * Carrega a base consolidada do back-end (o cache de 60 s fica lá, no Render).
 * O timeout longo cobre o "acordar" do plano gratuito do Render.
 */
export async function getBase(): Promise<Base> {
  const url = `${urlApi()}/api/base`;
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(55_000),
    });
  } catch (err) {
    const motivo = err instanceof Error ? err.message : String(err);
    throw new Error(`Não foi possível falar com o back-end em ${url}: ${motivo}`);
  }
  if (!resposta.ok) throw new Error(`O back-end respondeu HTTP ${resposta.status} em ${url}`);
  return (await resposta.json()) as Base;
}

/**
 * Comparação calculada no back-end (GET /api/comparar). Usada na primeira
 * renderização de /comparar; depois o navegador consulta a mesma rota via proxy.
 */
export async function buscarComparacao(qs: URLSearchParams): Promise<RespostaComparacao> {
  const url = `${urlApi()}/api/comparar?${qs}`;
  const resposta = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(55_000) });
  if (!resposta.ok) {
    const corpo = (await resposta.json().catch(() => null)) as { mensagem?: string } | null;
    throw new Error(corpo?.mensagem ?? `O back-end respondeu HTTP ${resposta.status} em ${url}`);
  }
  return (await resposta.json()) as RespostaComparacao;
}

/* ------------------------------------------------------------------ helpers */

/** Snapshot do agravo (nunca undefined: agravos desconhecidos caem em SRAG). */
export function dadosAgravo(base: Base, agravo: AgravoId = "srag"): DadosAgravo {
  return base.agravos[agravo] ?? base.agravos.srag;
}

export function agravoDisponivel(base: Base, agravo: AgravoId): boolean {
  const d = dadosAgravo(base, agravo);
  return d.estado === "coletado" && d.ufs.length > 0;
}

/**
 * População da UF: usa o ano exato; se ausente, o ano mais próximo em até
 * 3 anos (o IBGE não publica estimativa em anos de censo/contagem, como 2007
 * e 2010). Fora disso não há denominador: a taxa fica "não calculável", em vez
 * de dividir casos de 1999 pela população de 2019.
 */
export function populacaoDaUf(base: Base, ufCodigo: string | null, ano: number): { valor: number | null; ano: number | null } {
  if (!ufCodigo) return { valor: null, ano: null };
  const serie = base.populacao.filter((p) => p.ufCodigo === ufCodigo);
  if (!serie.length) return { valor: null, ano: null };
  const maisProxima = [...serie].sort((a, b) => Math.abs(a.ano - ano) - Math.abs(b.ano - ano) || b.ano - a.ano)[0];
  if (Math.abs(maisProxima.ano - ano) > 3) return { valor: null, ano: null };
  return { valor: maisProxima.populacao, ano: maisProxima.ano };
}

export function anosDisponiveis(base: Base, agravo: AgravoId = "srag"): number[] {
  const limite = new Date().getFullYear();
  const inicio = AGRAVOS[agravo].anoInicial;
  const set = new Set<number>();
  for (const u of dadosAgravo(base, agravo).ufs) for (const a of Object.keys(u.porAno)) set.add(Number(a));
  return [...set].filter((a) => a >= inicio && a <= limite).sort((a, b) => b - a);
}

/**
 * Ano de referência para a visão inicial: o ano COMPLETO mais recente com dados
 * (anterior ao ano corrente), para não abrir num ano ainda em digitação.
 * Uma regra proporcional ao maior ano falharia em doenças de surto: a febre
 * amarela abriria em 2018 e esconderia os casos de 2025.
 */
export function anoReferencia(base: Base, agravo: AgravoId = "srag"): number {
  const anos = anosDisponiveis(base, agravo);
  const atual = new Date().getFullYear();
  return anos.find((a) => a < atual) ?? anos[0] ?? atual - 1;
}

export function regioes(base: Base): string[] {
  return [...new Set(base.ufs.map((u) => u.regiao).filter(Boolean) as string[])].sort();
}

export function linhasIndicadores(
  base: Base,
  opts: { uf?: string; ano?: number; agravo?: AgravoId } = {},
): LinhaIndicador[] {
  const agravo = opts.agravo ?? "srag";
  const dados = dadosAgravo(base, agravo);
  const ano = opts.ano ?? anosDisponiveis(base, agravo)[0] ?? 2025;
  const fracao = dados.metodologia?.fracaoAmostral || 1;

  return dados.ufs
    .filter((u) => !opts.uf || opts.uf === "BR" || u.ufSigla === opts.uf)
    .map((u) => {
      const notificacoesAmostra = u.porAno[String(ano)] ?? 0;
      const notificacoesEstimadas = u.porAnoEstimado[String(ano)] ?? Math.round(notificacoesAmostra / fracao);
      const pop = populacaoDaUf(base, u.ufCodigo, ano);
      // Regra de minimização (LGPD): células com menos de 5 registros na amostra não são publicadas.
      const suprimido = notificacoesAmostra < 5;
      // Coletas novas trazem óbitos por ano; snapshots antigos só o total do período
      // (nesse caso o total é rateado proporcionalmente às notificações do ano).
      // Com óbitos por ano disponíveis, ano ausente = zero óbitos (não rateio).
      const temObitosPorAno = u.obitosPorAno !== undefined;
      const obitosAno = temObitosPorAno ? u.obitosPorAno?.[String(ano)] ?? 0 : undefined;
      const obitosEstimados = temObitosPorAno
        ? u.obitosPorAnoEstimado?.[String(ano)] ?? obitosAno ?? 0
        : notificacoesEstimadas > 0
          ? Math.round(u.obitosEstimado * (notificacoesEstimadas / Math.max(1, u.estimado)))
          : 0;
      const taxa =
        !suprimido && pop.valor && pop.valor > 0 ? Number(((notificacoesEstimadas / pop.valor) * 100000).toFixed(2)) : null;
      // Fonte sem óbitos (InfoDengue): taxa de óbitos e letalidade "não se aplicam" — nunca 0%.
      const semObitos = !AGRAVOS[agravo].temObitos;
      const taxaObitos =
        !semObitos && !suprimido && pop.valor && pop.valor > 0 ? Number(((obitosEstimados / pop.valor) * 100000).toFixed(2)) : null;
      return {
        ufSigla: u.ufSigla,
        ufNome: u.ufNome,
        ufCodigo: u.ufCodigo,
        regiao: u.regiao,
        ano,
        populacao: pop.valor,
        populacaoAno: pop.ano,
        suprimido,
        notificacoesAmostra,
        notificacoesEstimadas,
        obitosAmostra: obitosAno ?? u.obitosAmostra,
        obitosEstimados,
        utiAmostra: u.utiAmostra,
        taxaPor100Mil: taxa,
        taxaObitosPor100Mil: taxaObitos,
        letalidadePct:
          !semObitos && !suprimido && notificacoesEstimadas > 0 ? Number(((obitosEstimados / notificacoesEstimadas) * 100).toFixed(2)) : null,
        coberturaPct: Number(((u.amostra / Math.max(1, u.estimado)) * 100).toFixed(2)),
      };
    })
    .filter((l) => l.notificacoesEstimadas > 0)
    .sort((a, b) => (b.taxaPor100Mil ?? 0) - (a.taxaPor100Mil ?? 0));
}

/** Siglas das UFs de uma região (null = sem filtro de região). */
export function ufsDaRegiao(base: Base, regiao?: string | null): Set<string> | null {
  if (!regiao) return null;
  return new Set(base.ufs.filter((u) => u.regiao === regiao).map((u) => u.sigla));
}

/** UF fora do recorte? (UF explícita vence a região; "BR" sem região = todas.) */
function foraDoRecorte(ufSigla: string, uf: string | undefined, regiao: Set<string> | null): boolean {
  if (uf && uf !== "BR") return ufSigla !== uf;
  return regiao !== null && !regiao.has(ufSigla);
}

export function serieMensal(
  base: Base,
  ufSigla?: string,
  agravo: AgravoId = "srag",
  regiao?: string | null,
): { mes: string; valor: number; amostra: number }[] {
  const mapa = new Map<string, { valor: number; amostra: number }>();
  const daRegiao = ufsDaRegiao(base, regiao);
  for (const u of dadosAgravo(base, agravo).ufs) {
    if (foraDoRecorte(u.ufSigla, ufSigla, daRegiao)) continue;
    for (const [mes, amostra] of Object.entries(u.porMes)) {
      const atual = mapa.get(mes) ?? { valor: 0, amostra: 0 };
      mapa.set(mes, {
        valor: atual.valor + (u.porMesEstimado[mes] ?? 0),
        amostra: atual.amostra + amostra,
      });
    }
  }
  return [...mapa.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([mes, v]) => ({ mes, valor: v.valor, amostra: v.amostra }))
    .filter((d) => d.mes >= `${AGRAVOS[agravo].anoInicial}-01`);
}

export function perfilAgregado(
  base: Base,
  dimensao: keyof PerfilUF,
  ufSigla?: string,
  agravo: AgravoId = "srag",
  regiao?: string | null,
): { categoria: string; contagem: number }[] {
  const mapa = new Map<string, number>();
  const daRegiao = ufsDaRegiao(base, regiao);
  for (const u of dadosAgravo(base, agravo).ufs) {
    if (foraDoRecorte(u.ufSigla, ufSigla, daRegiao)) continue;
    for (const [cat, n] of Object.entries((u.perfil ?? PERFIL_VAZIO)[dimensao] ?? {})) {
      mapa.set(cat, (mapa.get(cat) ?? 0) + n);
    }
  }
  return [...mapa.entries()]
    .map(([categoria, contagem]) => ({ categoria, contagem }))
    .sort((a, b) => b.contagem - a.contagem);
}

export function statusFontes(base: Base): StatusFonte[] {
  const coleta = base.meta.coletas?.[0];
  const fonteMs = base.meta.fontes.find((f) => f.id === "MS_DADOS_ABERTOS");
  const fonteIbge = base.meta.fontes.find((f) => f.id === "IBGE");
  const fonteEsus = base.meta.fontes.find((f) => f.id === "ESUS_NOTIFICA");

  // Agravos do Ministério da Saúde (a dengue vem do InfoDengue e tem a sua própria linha de status).
  const doMs = AGRAVO_IDS.filter((id) => AGRAVOS[id].fonte.id === "MS_DADOS_ABERTOS");
  const coletados = doMs.filter((id) => agravoDisponivel(base, id)).map((id) => AGRAVOS[id].nome);
  const pendentes = doMs.filter((id) => !agravoDisponivel(base, id)).map((id) => AGRAVOS[id].nome);
  const dengue = dadosAgravo(base, "dengue");
  const coletaDengue = dengue.coleta;
  const dengueOk = agravoDisponivel(base, "dengue");

  const status: StatusFonte[] = [
    {
      id: "MS_DADOS_ABERTOS",
      nome: fonteMs?.nome ?? "API de Dados Abertos do Ministério da Saúde",
      orgao: fonteMs?.orgao ?? "Ministério da Saúde",
      urlBase: fonteMs?.urlBase ?? "https://apidadosabertos.saude.gov.br",
      estado: coleta && coleta.status !== "erro" ? "conectado" : "erro",
      requerAutenticacao: false,
      ultimaColeta: coleta?.finalizadoEm ?? null,
      httpStatus: coleta?.httpStatus ?? null,
      registros: coleta?.registros ?? null,
      totalFonte: coleta?.totalFonte ?? null,
      observacao: [
        coleta
          ? `SRAG: amostra sistemática de ${coleta.registros.toLocaleString("pt-BR")} registros de ${coleta.totalFonte.toLocaleString("pt-BR")} (${(coleta.fracaoAmostral * 100).toFixed(2)}%).`
          : "Nenhuma coleta registrada.",
        `Agravos com dados: ${coletados.join(", ") || "nenhum"}.`,
        pendentes.length ? `Aguardando coleta: ${pendentes.join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    },
    {
      id: "INFODENGUE",
      nome: FONTE_INFODENGUE.nome,
      orgao: "Fiocruz / FGV",
      urlBase: FONTE_INFODENGUE.urlBase,
      estado: dengueOk && coletaDengue?.status !== "erro" ? "conectado" : dengue.estado === "erro" ? "erro" : "nao_configurada",
      requerAutenticacao: false,
      ultimaColeta: coletaDengue?.finalizadoEm ?? dengue.geradoEm ?? null,
      httpStatus: coletaDengue?.httpStatus ?? null,
      registros: coletaDengue?.registros ?? null,
      totalFonte: coletaDengue?.totalFonte ?? null,
      observacao: dengueOk && coletaDengue
        ? `Dengue: amostra de ${coletaDengue.registros.toLocaleString("pt-BR")} municípios de ${coletaDengue.totalFonte.toLocaleString("pt-BR")} (capital + amostragem sistemática por UF), séries semanais desde 2015.`
        : dengue.mensagem ?? "Dengue aguardando a primeira coleta.",
    },
    {
      id: "IBGE",
      nome: fonteIbge?.nome ?? "API de Localidades e Agregados do IBGE",
      orgao: "IBGE",
      urlBase: fonteIbge?.urlBase ?? "https://servicodados.ibge.gov.br/api",
      estado: "conectado",
      requerAutenticacao: false,
      ultimaColeta: base.meta.geradoEm,
      httpStatus: 200,
      registros: base.ufs.length,
      totalFonte: base.ufs.length,
      observacao: `Territórios (${base.ufs.length} UFs) e população residente estimada por ano.`,
    },
    {
      id: "ESUS_NOTIFICA",
      nome: fonteEsus?.nome ?? "e-SUS Notifica",
      orgao: "Ministério da Saúde",
      urlBase: fonteEsus?.urlBase ?? "https://esusnotifica.saude.gov.br",
      estado: "requer_autorizacao",
      requerAutenticacao: true,
      ultimaColeta: null,
      httpStatus: null,
      registros: null,
      totalFonte: null,
      observacao:
        "Acesso mediante autorização, IP liberado e credenciais mantidas exclusivamente no servidor. Adaptador implementado, integração não habilitada.",
    },
  ];

  return status;
}

/** Estado resumido de cada agravo — usado em /api/agravos, na home e nos filtros. */
export function statusAgravos(base: Base) {
  return AGRAVO_IDS.map((id) => {
    const d = dadosAgravo(base, id);
    const def = AGRAVOS[id];
    const disponivel = agravoDisponivel(base, id);
    const anos = disponivel ? anosDisponiveis(base, id) : [];
    const ano = disponivel ? anoReferencia(base, id) : null;
    const resumo = disponivel && ano ? resumoNacional(base, ano, id) : null;
    return {
      id,
      nome: def.nome,
      nomeCompleto: def.nomeCompleto,
      rotuloContagem: def.rotuloContagem,
      sistema: def.sistema,
      recurso: def.recurso,
      metodoColeta: def.metodoColeta,
      estado: disponivel ? ("coletado" as const) : d.estado === "erro" ? ("erro" as const) : ("pendente" as const),
      mensagem: disponivel ? null : d.mensagem ?? "Aguardando a primeira coleta.",
      ultimaColeta: d.coleta?.finalizadoEm ?? d.geradoEm ?? null,
      anosDisponiveis: anos,
      anoReferencia: ano,
      resumo,
      coberturaPct: disponivel ? coberturaAgravo(base, id) : null,
    };
  });
}

export function coberturaAgravo(base: Base, agravo: AgravoId = "srag"): number {
  const m = dadosAgravo(base, agravo).metodologia;
  if (!m) return 0;
  return m.universoFonte > 0 ? (m.registrosColetados / m.universoFonte) * 100 : 0;
}

/** Mantida por compatibilidade: cobertura da coleta de SRAG. */
export function coberturaGlobal(base: Base): number {
  return coberturaAgravo(base, "srag");
}

export function resumoNacional(base: Base, ano: number, agravo: AgravoId = "srag", regiao?: string | null) {
  const daRegiao = ufsDaRegiao(base, regiao);
  const linhas = linhasIndicadores(base, { ano, agravo }).filter((l) => !daRegiao || daRegiao.has(l.ufSigla));
  const notificacoes = linhas.reduce((s, l) => s + l.notificacoesEstimadas, 0);
  const obitos = linhas.reduce((s, l) => s + l.obitosEstimados, 0);
  // Denominador nacional = população de TODAS as UFs, não só das que tiveram casos
  // (em doenças raras, somar só as UFs com casos inflaria a taxa "Brasil").
  // Com região: população de todas as UFs da região, pelo mesmo motivo.
  const pops = base.ufs.filter((u) => !daRegiao || daRegiao.has(u.sigla)).map((u) => populacaoDaUf(base, u.codigo, ano).valor);
  const populacao = pops.every((v) => v !== null) ? pops.reduce<number>((s, v) => s + (v ?? 0), 0) : 0;
  return {
    notificacoes,
    obitos,
    populacao,
    taxaPor100Mil: populacao > 0 ? Number(((notificacoes / populacao) * 100000).toFixed(2)) : null,
    letalidadePct: AGRAVOS[agravo].temObitos && notificacoes > 0 ? Number(((obitos / notificacoes) * 100).toFixed(2)) : null,
    ufs: linhas.length,
  };
}

export function proveniencia(base: Base, agravo: AgravoId = "srag") {
  const d = dadosAgravo(base, agravo);
  const def = AGRAVOS[agravo];
  return {
    fonte: `${def.fonte.nome} — ${def.sistema} (${def.recurso})`,
    fonteCurta: def.fonte.curta,
    fonteDocumentacao: def.fonte.documentacao,
    /** O que conta como "registro" na fração amostral (municípios no InfoDengue). */
    unidadeAmostral: String((d.metodologia as { unidadeAmostral?: string } | null)?.unidadeAmostral ?? "registros"),
    definicao: def.rotuloContagem,
    fonteTerritorial: "IBGE — localidades e população residente estimada",
    coleta: d.coleta?.finalizadoEm ?? d.geradoEm ?? "",
    registrosColetados: d.metodologia?.registrosColetados ?? 0,
    universoFonte: d.metodologia?.universoFonte ?? 0,
    fracaoAmostral: d.metodologia?.fracaoAmostral ?? 0,
    metodo: d.metodologia?.tipo ?? "sem coleta",
    origemDados: base.origem,
  };
}

/**
 * Resposta completa de /api/indicadores — também usada pelas páginas no
 * servidor para a primeira renderização (mesmo contrato, zero divergência).
 */
export function montarIndicadores(base: Base, agravo: AgravoId, opts: { ano?: number; uf?: string; regiao?: string | null } = {}) {
  const uf = (opts.uf ?? "BR").toUpperCase();
  // Região só vale para "Brasil": com UF escolhida, a UF manda.
  const regiao = uf === "BR" && opts.regiao && base.ufs.some((u) => u.regiao === opts.regiao) ? opts.regiao : null;
  const daRegiao = ufsDaRegiao(base, regiao);
  const disponivel = agravoDisponivel(base, agravo);
  const anos = disponivel ? anosDisponiveis(base, agravo) : [];
  const ano = opts.ano ?? (disponivel ? anoReferencia(base, agravo) : new Date().getFullYear() - 1);
  const linhas = disponivel ? linhasIndicadores(base, { ano, agravo }) : [];
  const filtradas = uf === "BR" ? linhas.filter((l) => !daRegiao || daRegiao.has(l.ufSigla)) : linhas.filter((l) => l.ufSigla === uf);
  const d = dadosAgravo(base, agravo);

  return {
    parametros: { ano, uf, agravo, regiao },
    disponivel,
    estado: disponivel ? ("coletado" as const) : d.estado === "erro" ? ("erro" as const) : ("pendente" as const),
    mensagem: disponivel ? null : d.mensagem ?? "Aguardando a primeira coleta.",
    anosDisponiveis: anos,
    resumo: resumoNacional(base, ano, agravo, regiao),
    ufSelecionada: uf === "BR" ? null : filtradas[0] ?? null,
    linhas: filtradas,
    serieMensal: disponivel ? serieMensal(base, uf, agravo, regiao) : [],
    perfil: {
      classificacao: perfilAgregado(base, "classificacao", uf, agravo, regiao),
      evolucao: perfilAgregado(base, "evolucao", uf, agravo, regiao),
      uti: perfilAgregado(base, "uti", uf, agravo, regiao),
      faixaEtaria: perfilAgregado(base, "faixaEtaria", uf, agravo, regiao),
    },
    proveniencia: proveniencia(base, agravo),
  };
}

export type RespostaIndicadores = ReturnType<typeof montarIndicadores>;

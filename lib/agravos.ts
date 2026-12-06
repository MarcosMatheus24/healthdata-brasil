/**
 * Catálogo de agravos monitorados.
 *
 * Cada agravo declara, de forma explícita, O QUE está sendo contado. Esse é o
 * ponto central da metodologia: cada doença tem a sua definição de caso, e a
 * interface mostra * esse rótulo em todo cartão, tabela e CSV.
 * "Febre amarela", por exemplo, é "caso humano confirmado por local provável de
 * infecção" — não notificação suspeita nem local de residência.
 *
 * Arquivo compartilhado entre servidor e cliente: não importe nada de Node aqui.
 */

export const AGRAVO_IDS = ["srag", "dengue", "zika", "febreamarela"] as const;
export type AgravoId = (typeof AGRAVO_IDS)[number];

export const AGRAVO_PADRAO: AgravoId = "srag";

export type DefinicaoAgravo = {
  id: AgravoId;
  /** Nome curto para chips e filtros. */
  nome: string;
  /** Nome completo para títulos. */
  nomeCompleto: string;
  /** O que exatamente é contado como "caso" na métrica principal. */
  rotuloContagem: string;
  /** Versão curta do rótulo para cartões ("notificações", "casos prováveis"). */
  unidadeContagem: string;
  /** Rótulo do desfecho óbito usado na letalidade. */
  rotuloObito: string;
  definicao: string;
  sistema: string;
  recurso: string;
  metodoColeta: "amostragem" | "censo";
  /** Primeiro ano exibido. A maioria começa em 2019; febre amarela é série histórica. */
  anoInicial: number;
  referenciaTemporal: string;
  limitacoes: string[];
  /** Cor de identificação (chips e legendas). Não é escala de risco. */
  cor: string;
  rotulosPerfil: {
    classificacao: string;
    faixaEtaria: string;
  };
  /** Fonte dos dados do agravo (a maioria vem do Ministério da Saúde; a dengue, do InfoDengue). */
  fonte: FonteAgravo;
  /** A fonte informa óbitos? Sem óbitos, a letalidade fica "não se aplica" (nunca 0%). */
  temObitos: boolean;
  /** Os dois quadros de perfil do dashboard: qual dimensão mostrar e como explicá-la. */
  perfis: [QuadroPerfil, QuadroPerfil];
};

export type FonteAgravo = {
  id: "MS_DADOS_ABERTOS" | "INFODENGUE";
  /** Nome por extenso (proveniência e CSV). */
  nome: string;
  /** Rótulo curto para barras de proveniência. */
  curta: string;
  urlBase: string;
  documentacao: string;
};

export type QuadroPerfil = {
  dimensao: "classificacao" | "evolucao" | "uti" | "faixaEtaria";
  titulo: string;
  nota: string;
};

const FONTE_MS: FonteAgravo = {
  id: "MS_DADOS_ABERTOS",
  nome: "API de Dados Abertos do Ministério da Saúde",
  curta: "MS Dados Abertos",
  urlBase: "https://apidadosabertos.saude.gov.br",
  documentacao: "https://apidadosabertos.saude.gov.br/v1/",
};

export const FONTE_INFODENGUE: FonteAgravo = {
  id: "INFODENGUE",
  nome: "InfoDengue (Fiocruz/FGV)",
  curta: "InfoDengue",
  urlBase: "https://info.dengue.mat.br/api/alertcity",
  documentacao: "https://info.dengue.mat.br/services/api/doc",
};

export const AGRAVOS: Record<AgravoId, DefinicaoAgravo> = {
  srag: {
    id: "srag",
    nome: "SRAG",
    nomeCompleto: "Síndrome respiratória aguda grave",
    rotuloContagem: "Notificações de SRAG hospitalizada",
    unidadeContagem: "notificações",
    rotuloObito: "Óbito por SRAG",
    definicao:
      "Toda notificação de SRAG hospitalizada no SIVEP-Gripe, independentemente do agente etiológico.",
    sistema: "SIVEP-Gripe",
    recurso: "/vigilancia-e-meio-ambiente/srag-2019-2026",
    metodoColeta: "amostragem",
    anoInicial: 2019,
    referenciaTemporal: "dt_sin_pri (primeiros sintomas), com fallback para dt_notific",
    limitacoes: [
      "Notificação não é caso confirmado: inclui SRAG por qualquer causa.",
      "O arquivo de origem tem data de notificação anterior à de sintomas em grande parte dos registros.",
    ],
    cor: "#0066bd",
    rotulosPerfil: {
      classificacao: "Classificação final",
      faixaEtaria: "Faixa etária",
    },
    fonte: FONTE_MS,
    temObitos: true,
    perfis: [
      { dimensao: "classificacao", titulo: "Classificação final", nota: "Categoria encerrada na ficha de notificação" },
      { dimensao: "faixaEtaria", titulo: "Faixa etária", nota: "Agrupamento calculado a partir de nu_idade_n e tp_idade" },
    ],
  },
  dengue: {
    id: "dengue",
    nome: "Dengue",
    nomeCompleto: "Dengue (InfoDengue)",
    rotuloContagem:
      "Casos prováveis de dengue (notificações exceto descartadas), por semana epidemiológica — InfoDengue, estimados por UF a partir de municípios amostrados",
    unidadeContagem: "casos prováveis",
    rotuloObito: "Óbito por dengue",
    definicao:
      "Soma do campo `casprov` do InfoDengue (casos prováveis do SINAN — notificações exceto descartadas —, agregados por semana epidemiológica e município) nos municípios amostrados de cada UF (capital + 10 por amostragem sistemática), expandida para a UF pela razão entre a população da UF (IBGE) e a população dos municípios amostrados.",
    sistema: "SINAN agregado por município e semana",
    recurso: "/api/alertcity",
    metodoColeta: "amostragem",
    anoInicial: 2015,
    referenciaTemporal: "semana epidemiológica (SE) do InfoDengue; mês = mês de início da semana (data_iniSE)",
    limitacoes: [
      "A API do InfoDengue responde por município: a UF é estimada a partir de uma amostra (capital + municípios sorteados), não somada inteira.",
      "Estimador de razão pela população: supõe que a incidência fora da amostra se parece com a dos municípios amostrados — e a capital pesa muito.",
      "As semanas mais recentes ainda recebem notificações e encerramentos atrasados: o ano corrente tende a subir nas próximas coletas.",
      "A fonte não publica óbitos nem perfil individual (idade, sexo): a letalidade não se aplica.",
    ],
    cor: "#d4380d",
    rotulosPerfil: {
      classificacao: "Nível de alerta",
      faixaEtaria: "Transmissão",
    },
    fonte: FONTE_INFODENGUE,
    temObitos: false,
    perfis: [
      {
        dimensao: "classificacao",
        titulo: "Nível de alerta",
        nota: "Semanas-município da amostra por nível do InfoDengue (1 verde … 4 vermelho)",
      },
      {
        dimensao: "evolucao",
        titulo: "Transmissão e clima",
        nota: "Semanas-município com transmissão sustentada e com clima receptivo ao vetor",
      },
    ],
  },
  zika: {
    id: "zika",
    nome: "Zika",
    nomeCompleto: "Zika vírus",
    rotuloContagem: "Casos prováveis de Zika (notificações exceto descartadas)",
    unidadeContagem: "casos prováveis",
    rotuloObito: "Óbito por Zika",
    definicao:
      "Notificações do SINAN Zika excluindo as descartadas (classi_fin = 2) — mesma definição de 'caso provável' usada nos boletins de arboviroses do Ministério da Saúde.",
    sistema: "SINAN Zika",
    recurso: "/arboviroses/zikavirus",
    metodoColeta: "censo",
    anoInicial: 2019,
    referenciaTemporal: "dt_sin_pri (primeiros sintomas), com fallback para dt_notific; estratos por nu_ano",
    limitacoes: [
      "Casos prováveis incluem notificações ainda sem classificação final.",
      "Contagens baixas desde 2018: muitas UFs ficam abaixo do limite de supressão (5 registros).",
      "Diagnóstico clínico se confunde com dengue e chikungunya; parte das notificações migra de agravo após investigação.",
    ],
    cor: "#7c4dff",
    rotulosPerfil: {
      classificacao: "Classificação final",
      faixaEtaria: "Faixa etária",
    },
    fonte: FONTE_MS,
    temObitos: true,
    perfis: [
      {
        dimensao: "classificacao",
        titulo: "Classificação final",
        nota: "Todas as notificações lidas, inclusive as fora da definição de caso",
      },
      { dimensao: "faixaEtaria", titulo: "Faixa etária", nota: "Idade decodificada do campo do SINAN (unidade + valor)" },
    ],
  },
  febreamarela: {
    id: "febreamarela",
    nome: "Febre amarela",
    nomeCompleto: "Febre amarela (casos humanos)",
    rotuloContagem: "Casos humanos confirmados de febre amarela, por local provável de infecção",
    unidadeContagem: "casos confirmados",
    rotuloObito: "Óbito por febre amarela",
    definicao:
      "Registros do conjunto de febre amarela em humanos do Ministério da Saúde (casos confirmados). A UF é a do local provável de infecção (uf_lpi), não a de residência.",
    sistema: "Vigilância da febre amarela (SVSA)",
    recurso: "/arboviroses/febre-amarela-humanos-primatas-nao-humanos",
    metodoColeta: "censo",
    anoInicial: 2001,
    referenciaTemporal: "dt_is (início dos sintomas); ano_is/mes_is como fallback",
    limitacoes: [
      "Território = local provável de infecção: a taxa por 100 mil usa a população da UF onde a pessoa se infectou.",
      "Doença rara e concentrada em surtos (2017–2018, 2025): anos sem casos são esperados, não falha de coleta.",
      "Série exibida a partir de 2001 (primeiro ano da estimativa populacional IBGE 6579 por UF); a fonte tem registros desde 1994.",
      "Epizootias (morte de macacos) ficam em outro recurso e não entram nesta contagem.",
    ],
    cor: "#d9a400",
    rotulosPerfil: {
      classificacao: "Desfecho",
      faixaEtaria: "Faixa etária",
    },
    fonte: FONTE_MS,
    temObitos: true,
    perfis: [
      { dimensao: "evolucao", titulo: "Desfecho", nota: "Evolução dos casos confirmados (campo obito da fonte)" },
      { dimensao: "faixaEtaria", titulo: "Faixa etária", nota: "Idade em anos (campo idade da fonte)" },
    ],
  },
};

export const LISTA_AGRAVOS = AGRAVO_IDS.map((id) => AGRAVOS[id]);

export function ehAgravo(valor: unknown): valor is AgravoId {
  return typeof valor === "string" && (AGRAVO_IDS as readonly string[]).includes(valor);
}

/** Normaliza o parâmetro de URL: aceita "COVID-19", "covid", "Zika vírus"… */
export function lerAgravo(valor: string | null | undefined): AgravoId | null {
  if (!valor) return AGRAVO_PADRAO;
  const v = valor.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (v === "zikavirus") return "zika";
  if (v === "fa" || v === "febreamarelahumanos") return "febreamarela";
  if (v === "infodengue") return "dengue";
  return ehAgravo(v) ? v : null;
}

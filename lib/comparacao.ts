import type { AgravoId } from "@/lib/agravos";

/**
 * Tipos e utilitários da comparação (o cálculo roda no back-end, em
 * backend/src/lib/comparacao.ts; este arquivo espelha o contrato de /api/comparar).
 */

export const LIMITES = { recortes: 12, periodos: 4, mesesPorPeriodo: 240, agravos: 4 };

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


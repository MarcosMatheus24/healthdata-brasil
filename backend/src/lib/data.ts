import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { AGRAVOS, AGRAVO_IDS, FONTE_INFODENGUE, type AgravoId } from "./agravos";
import type {
  AgravoUF,
  Coleta,
  DadosAgravo,
  LinhaIndicador,
  Meta,
  Municipio,
  PerfilUF,
  PopulacaoMunicipio,
  PopulacaoUF,
  SragUF,
  StatusFonte,
  UF,
} from "./types";


/* ------------------------------------------------------------------ snapshot */

type Snapshot = {
  meta: Meta;
  ufs: UF[];
  populacao: PopulacaoUF[];
  srag: SragUF[];
  municipios: Municipio[];
  populacaoCapitais: PopulacaoMunicipio[];
  dengue: DadosAgravo;
  zika: DadosAgravo;
  febreamarela: DadosAgravo;
};

/** backend/data/snapshot (gerado pelo ETL). Funciona igual em src/ (tsx) e em dist/ (build). */
const SNAP_DIR = process.env.SNAPSHOT_DIR
  ? path.resolve(process.env.SNAPSHOT_DIR)
  : path.resolve(__dirname, "..", "..", "data", "snapshot");

let snapshotMemo: Snapshot | null = null;

function lerJson<T>(arquivo: string): T {
  return JSON.parse(fs.readFileSync(path.join(SNAP_DIR, arquivo), "utf8")) as T;
}

/** Arquivo opcional (gerado por versões mais novas do ETL): ausente vira `padrao`. */
function lerJsonOuVazio<T>(arquivo: string, padrao: T): T {
  try {
    return lerJson<T>(arquivo);
  } catch {
    return padrao;
  }
}

/** Snapshot de um agravo; se o arquivo ainda não existe (ETL nunca rodou), vira "pendente" em vez de derrubar o serviço. */
function lerAgravoOuPendente(id: AgravoId): DadosAgravo {
  try {
    return lerJson<DadosAgravo>(path.join("agravos", `${id}.json`));
  } catch {
    return { agravo: id, estado: "pendente", mensagem: "Aguardando a primeira coleta.", geradoEm: null, metodologia: null, coleta: null, ufs: [] };
  }
}

/** Lê os JSONs do disco uma única vez (o conteúdo só muda quando o ETL roda e o serviço reinicia). */
function snap(): Snapshot {
  if (!snapshotMemo) {
    snapshotMemo = {
      meta: lerJson<Meta>("meta.json"),
      ufs: lerJson<UF[]>("ufs.json"),
      populacao: lerJson<PopulacaoUF[]>("populacao.json"),
      srag: lerJson<SragUF[]>("srag.json"),
      municipios: lerJson<Municipio[]>("municipios.json"),
      populacaoCapitais: lerJsonOuVazio<PopulacaoMunicipio[]>("populacao-capitais.json", []),
      dengue: lerAgravoOuPendente("dengue"),
      zika: lerJson<DadosAgravo>(path.join("agravos", "zika.json")),
      febreamarela: lerJson<DadosAgravo>(path.join("agravos", "febreamarela.json")),
    };
  }
  return snapshotMemo;
}

export type OrigemDados = "postgres" | "snapshot";

export type Base = {
  origem: OrigemDados;
  meta: Meta;
  ufs: UF[];
  populacao: PopulacaoUF[];
  /** Atalho para agravos.srag.ufs (mantido por compatibilidade). */
  srag: SragUF[];
  municipios: Municipio[];
  /** População das capitais por ano (IBGE 6579, nível N6): denominador da comparação entre capitais. */
  populacaoCapitais: PopulacaoMunicipio[];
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

/** SRAG continua no formato original (meta.json + srag.json) e vira um DadosAgravo aqui. */
function sragComoAgravo(meta: Meta, ufs: SragUF[]): DadosAgravo {
  const coleta = meta.coletas?.[0] ?? null;
  return {
    agravo: "srag",
    estado: ufs.length ? "coletado" : "pendente",
    mensagem: null,
    geradoEm: meta.geradoEm,
    metodologia: meta.metodologia,
    coleta: coleta ? { ...coleta, agravo: "srag" } : null,
    registrosLidos: meta.metodologia.registrosColetados,
    perfilGlobal: meta.perfilGlobal ?? null,
    ufs,
    capitais: meta.capitais,
  };
}

function snapshotsAgravos(meta: Meta, srag: SragUF[]): Record<AgravoId, DadosAgravo> {
  return {
    srag: sragComoAgravo(meta, srag),
    dengue: snap().dengue,
    zika: snap().zika,
    febreamarela: snap().febreamarela,
  };
}

const TTL_MS = 60_000;
let cache: { base: Base; ts: number } | null = null;

function carregarDoSnapshot(): Base {
  const s = snap();
  return {
    origem: "snapshot",
    meta: s.meta,
    ufs: s.ufs,
    populacao: s.populacao,
    srag: s.srag,
    municipios: s.municipios,
    populacaoCapitais: s.populacaoCapitais,
    agravos: snapshotsAgravos(s.meta, s.srag),
  };
}


/* ------------------------------------------------------------------ banco */

let pool: Pool | null = null;

/** Um único pool por processo: o servidor fica de pé, então a conexão é reaproveitada. */
function obterPool(): Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    // mesma regra do script de envio: SSL sempre, exceto em localhost ou com PGSSL=disable
    const ssl =
      process.env.PGSSL === "disable" || /localhost|127\.0\.0\.1/.test(url ?? "") ? undefined : { rejectUnauthorized: false };
    pool = new Pool({
      connectionString: url,
      max: 5,
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 30_000,
      ssl,
    });
    pool.on("error", (err) => console.error("[pg] erro em conexão ociosa:", err.message));
  }
  return pool;
}

/** Usado no desligamento do serviço (SIGTERM do Render). */
export async function fecharPool(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end().catch(() => undefined);
  }
}

/**
 * Quando DATABASE_URL está definida, a aplicação lê os agregados do PostgreSQL
 * (Supabase). Sem banco, usa o snapshot versionado gerado pelo ETL — a mesma
 * estrutura, com a mesma trilha de proveniência.
 */
async function carregarDoBanco(): Promise<Base> {
  const pool = obterPool();

  const [ufs, populacao, indicadores, perfis, coletas, municipios, indiceMunicipios] = await Promise.all([
    pool.query("SELECT codigo_ibge, sigla, nome, regiao FROM uf ORDER BY nome"),
    pool.query("SELECT uf_codigo, ano, populacao FROM populacao"),
    pool.query("SELECT agravo, uf_codigo, ano, mes, metrica, valor_amostra, valor_estimado FROM indicador"),
    pool.query("SELECT agravo, uf_codigo, dimensao, categoria, contagem FROM perfil"),
    pool.query("SELECT * FROM coleta ORDER BY id DESC"),
    pool.query(
      "SELECT COALESCE(agravo, 'SRAG') AS agravo, uf_codigo, municipio_codigo, municipio_nome, amostra, estimado FROM municipio_amostra",
    ),
    // índice IBGE de municípios (tabela criada em db/schema.sql v3); sem ela, usa lista vazia
    pool
      .query("SELECT m.codigo_ibge, m.nome, m.uf_codigo, u.sigla FROM municipio m JOIN uf u ON u.codigo_ibge = m.uf_codigo")
      .catch(() => ({ rows: [] as { codigo_ibge: string; nome: string; uf_codigo: string; sigla: string }[] })),
  ]);

  const ufList: UF[] = ufs.rows.map((r) => ({
    codigo: String(r.codigo_ibge),
    sigla: r.sigla,
    nome: r.nome,
    regiao: r.regiao,
    regiaoSigla: null,
  }));

  const popList: PopulacaoUF[] = populacao.rows.map((r) => ({
    ufCodigo: String(r.uf_codigo),
    ano: Number(r.ano),
    populacao: Number(r.populacao),
  }));

  type Bucket = {
    obitosPorAno: Record<string, number>;
    obitosPorAnoEstimado: Record<string, number>;
    porAno: Record<string, number>;
    porAnoEstimado: Record<string, number>;
    porMes: Record<string, number>;
    porMesEstimado: Record<string, number>;
    obitosAmostra: number;
    obitosEstimado: number;
    utiAmostra: number;
    internadosAmostra: number;
    amostra: number;
    perfil: Record<string, Record<string, number>>;
  };

  // chave = "<AGRAVO>|<uf_codigo>"
  const buckets = new Map<string, Bucket>();
  const bucket = (codigo: string) => {
    if (!buckets.has(codigo)) {
      buckets.set(codigo, {
        obitosPorAno: {},
        obitosPorAnoEstimado: {},
        porAno: {},
        porAnoEstimado: {},
        porMes: {},
        porMesEstimado: {},
        obitosAmostra: 0,
        obitosEstimado: 0,
        utiAmostra: 0,
        internadosAmostra: 0,
        amostra: 0,
        perfil: {},
      });
    }
    return buckets.get(codigo)!;
  };

  const chave = (agravo: string, uf: string) => `${String(agravo).toUpperCase()}|${uf}`;

  for (const r of indicadores.rows) {
    const b = bucket(chave(r.agravo, String(r.uf_codigo)));
    const amostra = Number(r.valor_amostra);
    const estimado = Number(r.valor_estimado);
    if (r.metrica === "notificacoes" && r.ano && !r.mes) {
      b.porAno[String(r.ano)] = amostra;
      b.porAnoEstimado[String(r.ano)] = estimado;
    } else if (r.metrica === "notificacoes" && r.ano && r.mes) {
      const chave = `${r.ano}-${String(r.mes).padStart(2, "0")}`;
      b.porMes[chave] = amostra;
      b.porMesEstimado[chave] = estimado;
    } else if (r.metrica === "obitos" && !r.ano) {
      b.obitosAmostra = amostra;
      b.obitosEstimado = estimado;
    } else if (r.metrica === "obitos" && r.ano && !r.mes) {
      b.obitosPorAno[String(r.ano)] = amostra;
      b.obitosPorAnoEstimado[String(r.ano)] = estimado;
    }
  }

  for (const r of perfis.rows) {
    const b = bucket(chave(r.agravo, String(r.uf_codigo)));
    b.perfil[r.dimensao] = b.perfil[r.dimensao] ?? {};
    b.perfil[r.dimensao][r.categoria] = Number(r.contagem);
  }

  const municipiosPorUf = new Map<string, { codigo: string; nome: string | null; amostra: number; estimado: number }[]>();
  for (const r of municipios.rows) {
    const k = chave(r.agravo, String(r.uf_codigo));
    const lista = municipiosPorUf.get(k) ?? [];
    lista.push({
      codigo: String(r.municipio_codigo),
      nome: r.municipio_nome,
      amostra: Number(r.amostra),
      estimado: Number(r.estimado ?? 0),
    });
    municipiosPorUf.set(k, lista);
  }

  const snapshots = snapshotsAgravos(snap().meta, snap().srag);

  const montarUfs = (agravo: AgravoId): AgravoUF[] =>
    ufList
      .map((u) => {
    const k = chave(agravo, u.codigo);
    const b = buckets.get(k) ?? bucket(k);
    const amostra = Object.values(b.porAno).reduce((s, v) => s + v, 0);
    const fracao = amostra > 0 ? Number(snapshots[agravo].metodologia?.fracaoAmostral ?? 0) : 0;
    return {
      ufSigla: u.sigla,
      ufCodigo: u.codigo,
      ufNome: u.nome,
      regiao: u.regiao,
      amostra,
      estimado: Object.values(b.porAnoEstimado).reduce((s, v) => s + v, 0),
      fracaoAmostral: fracao,
      obitosAmostra: b.obitosAmostra,
      obitosEstimado: b.obitosEstimado,
      utiAmostra: b.utiAmostra,
      internadosAmostra: b.internadosAmostra,
      porAno: b.porAno,
      porAnoEstimado: b.porAnoEstimado,
      porMes: b.porMes,
      porMesEstimado: b.porMesEstimado,
      obitosPorAno: b.obitosPorAno,
      obitosPorAnoEstimado: b.obitosPorAnoEstimado,
      perfil: {
        classificacao: b.perfil.classificacao ?? {},
        evolucao: b.perfil.evolucao ?? {},
        uti: b.perfil.uti ?? {},
        hospitalizacao: b.perfil.hospitalizacao ?? {},
        vacinaGripe: b.perfil.vacinaGripe ?? {},
        sexo: b.perfil.sexo ?? {},
        faixaEtaria: b.perfil.faixaEtaria ?? {},
      } as PerfilUF,
      municipiosAmostra: (municipiosPorUf.get(k) ?? []).sort((a, z) => z.amostra - a.amostra).slice(0, 10),
    };
      })
      .filter((u) => u.amostra > 0);

  const srag = montarUfs("srag");
  const coletaDoAgravo = (agravo: AgravoId) =>
    coletas.rows.find((c) => String(c.agravo ?? "SRAG").toUpperCase() === agravo.toUpperCase());
  const coleta = coletaDoAgravo("srag") ?? coletas.rows[0];
  const metaBase = snap().meta;
  const meta: Meta = {
    ...metaBase,
    geradoEm: coleta?.finalizado_em ? new Date(coleta.finalizado_em).toISOString() : metaBase.geradoEm,
    coletas: coleta
      ? [
          {
            fonte: coleta.fonte,
            recurso: coleta.recurso,
            parametros: coleta.parametros ?? {},
            iniciadoEm: new Date(coleta.iniciado_em).toISOString(),
            finalizadoEm: coleta.finalizado_em ? new Date(coleta.finalizado_em).toISOString() : "",
            httpStatus: coleta.http_status,
            paginas: (coleta.paginas ?? []) as Coleta["paginas"],
            registros: coleta.registros ?? 0,
            totalFonte: coleta.total_fonte ?? 0,
            fracaoAmostral: Number(coleta.fracao_amostral ?? 0),
            status: coleta.status,
          },
        ]
      : metaBase.coletas,
  };

  const agravos = Object.fromEntries(
    AGRAVO_IDS.map((id) => {
      if (id === "srag") return [id, sragComoAgravo(meta, srag)];
      const doBanco = montarUfs(id);
      const snap = snapshots[id];
      const c = coletaDoAgravo(id);
      return [
        id,
        doBanco.length
          ? {
              ...snap,
              estado: "coletado",
              geradoEm: c?.finalizado_em ? new Date(c.finalizado_em).toISOString() : snap.geradoEm,
              ufs: doBanco,
            }
          : { ...snap, ufs: [], estado: snap.estado === "coletado" ? "pendente" : snap.estado,
              mensagem: snap.estado === "coletado" ? "Snapshot existe, mas o banco ainda não recebeu o seed deste agravo." : snap.mensagem },
      ];
    }),
  ) as Record<AgravoId, DadosAgravo>;

  return {
    origem: "postgres",
    meta,
    // séries e população das capitais ainda não têm tabela: vêm do snapshot versionado
    populacaoCapitais: snap().populacaoCapitais,
    ufs: ufList,
    populacao: popList,
    srag,
    municipios: indiceMunicipios.rows.length
      ? indiceMunicipios.rows.map((r) => ({
          codigo: String(r.codigo_ibge),
          nome: r.nome,
          ufCodigo: String(r.uf_codigo),
          ufSigla: r.sigla,
        }))
      : snap().municipios,
    agravos,
  };
}

async function montarBase(): Promise<Base> {
  if (process.env.DATABASE_URL) {
    try {
      return await carregarDoBanco();
    } catch (err) {
      return {
        ...carregarDoSnapshot(),
        erroBanco: err instanceof Error ? err.message : String(err),
      };
    }
  }
  return carregarDoSnapshot();
}

let emAndamento: Promise<Base> | null = null;

/** Base em memória (TTL de 60 s). Chamadas simultâneas compartilham a mesma consulta ao banco. */
export async function getBase(): Promise<Base> {
  if (cache && Date.now() - cache.ts < TTL_MS) return cache.base;
  if (!emAndamento) {
    emAndamento = montarBase()
      .then((base) => {
        cache = { base, ts: Date.now() };
        return base;
      })
      .finally(() => {
        emAndamento = null;
      });
  }
  return emAndamento;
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

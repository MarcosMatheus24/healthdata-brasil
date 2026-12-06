/**
 * HealthData Brasil — coleta de dengue pelo InfoDengue (sem dependências de Node).
 * ---------------------------------------------------------------------------
 * Fonte: https://info.dengue.mat.br/services/api/doc
 *   GET /api/alertcity?geocode=<IBGE 7>&disease=dengue&format=json
 *                     &ew_start=1&ew_end=53&ey_start=<ano>&ey_end=<ano>
 * A API devolve UMA série semanal por município (não há consulta por UF ou
 * nacional). Campos usados: SE (AAAASS), data_iniSE (início da semana, epoch ms),
 * casprov (casos prováveis) e casos (notificações).
 *
 * Desenho amostral (estratificado por UF)
 *  - Estrato certo: capital + municípios com população ≥ `corteCerto`
 *    (padrão 100 mil). Consultados todos, peso 1.
 *  - Estrato amostrado: os demais municípios da UF, ordenados por população,
 *    em amostra sistemática com fração `fracao` (padrão 50%, mínimo `minimo`
 *    por UF). Ordenar por população antes do passo sistemático espalha a
 *    amostra entre portes de município (estratificação implícita).
 *  - Estimador de razão pela população, por UF:
 *      total_amostrado_estimado = soma_amostra × (pop. do estrato ÷ pop. dos municípios consultados)
 *    O peso é recalculado só com os municípios que responderam: uma falha
 *    reduz a amostra, mas não vira zero.
 */

/** Capitais das 27 UFs (código IBGE de 7 dígitos). */
export const CAPITAIS = new Set([
  "1100205", "1200401", "1302603", "1400100", "1501402", "1600303", "1721000",
  "2111300", "2211001", "2304400", "2408102", "2507507", "2611606", "2704302", "2800308", "2927408",
  "3106200", "3205309", "3304557", "3550308",
  "4106902", "4205407", "4314902",
  "5002704", "5103403", "5208707", "5300108",
]);

export const INFODENGUE_BASE = "https://info.dengue.mat.br";
export const INFODENGUE_ROTA = "/api/alertcity";

/**
 * Plano amostral determinístico.
 * @param municipios [{ codigo, nome, ufSigla, populacao }]
 * @returns [{ ufSigla, certos, amostra, naoAmostrados, popCertos, popAmostrado }]
 */
export function planoAmostral(municipios, { corteCerto = 100000, fracao = 0.1, minimo = 5 } = {}) {
  const porUf = new Map();
  for (const m of municipios) {
    if (!m.ufSigla || !(m.populacao > 0)) continue;
    if (!porUf.has(m.ufSigla)) porUf.set(m.ufSigla, []);
    porUf.get(m.ufSigla).push(m);
  }
  const plano = [];
  for (const [ufSigla, lista] of [...porUf.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const certos = lista.filter((m) => CAPITAIS.has(String(m.codigo)) || m.populacao >= corteCerto);
    const resto = lista
      .filter((m) => !certos.includes(m))
      .sort((a, b) => b.populacao - a.populacao || String(a.codigo).localeCompare(String(b.codigo)));
    const n = Math.min(resto.length, Math.max(minimo, Math.ceil(resto.length * fracao)));
    // passo sistemático com início no meio do primeiro intervalo (determinístico)
    const passo = resto.length / Math.max(1, n);
    const indices = new Set(Array.from({ length: n }, (_, i) => Math.min(resto.length - 1, Math.floor(passo / 2 + i * passo))));
    const amostra = [...indices].map((i) => resto[i]);
    plano.push({
      ufSigla,
      certos,
      amostra,
      naoAmostrados: resto.length - amostra.length,
      popCertos: certos.reduce((s, m) => s + m.populacao, 0),
      popEstrato: resto.reduce((s, m) => s + m.populacao, 0),
      totalMunicipios: lista.length,
    });
  }
  return plano;
}

export const urlAlertcity = (base, geocode, anoIni, anoFim, doenca = "dengue") =>
  `${base}${INFODENGUE_ROTA}?geocode=${geocode}&disease=${doenca}&format=json&ew_start=1&ew_end=53&ey_start=${anoIni}&ey_end=${anoFim}`;

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function obterSerie(url, { tentativas = 3, timeoutMs = 90000 } = {}) {
  let ultimo;
  for (let i = 0; i < tentativas; i++) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const r = await fetch(url, { signal: ac.signal, headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      clearTimeout(t);
      // erros da API vêm como texto/objeto ("[EE] error_message: ...")
      if (!Array.isArray(j)) throw new Error(`resposta inesperada: ${JSON.stringify(j).slice(0, 120)}`);
      return j;
    } catch (e) {
      clearTimeout(t);
      ultimo = e;
      if (i < tentativas - 1) await espera(1500 * (i + 1));
    }
  }
  throw ultimo;
}

/**
 * Consulta as séries dos municípios do plano.
 * @returns Map<codigo, { linhas } | { erro }>
 */
export async function coletarSeries(codigos, { base = INFODENGUE_BASE, anoIni, anoFim, concorrencia = 4, log = () => {} }) {
  const fila = [...codigos];
  const resultado = new Map();
  let feitos = 0;
  await Promise.all(
    Array.from({ length: Math.min(concorrencia, fila.length) }, async () => {
      while (fila.length) {
        const cod = fila.shift();
        try {
          resultado.set(cod, { linhas: await obterSerie(urlAlertcity(base, cod, anoIni, anoFim)) });
        } catch (e) {
          resultado.set(cod, { erro: String(e?.message ?? e) });
        }
        if (++feitos % 100 === 0 || feitos === codigos.length) log(`${feitos}/${codigos.length} municípios consultados`);
      }
    }),
  );
  return resultado;
}

const DIA = 86400000;

/** Semana → { ano, mes (0-11) }. Ano pela SE; mês pelo meio da semana (quarta-feira). */
export function anoMesDaSemana(linha) {
  const ano = Math.floor(Number(linha.SE) / 100);
  const inicio = Number(linha.data_iniSE);
  let mes = Number.isFinite(inicio) ? new Date(inicio + 3 * DIA).getUTCMonth() : null;
  // borda de ano: a quarta-feira da SE 1 já está em janeiro e a da última SE em dezembro
  if (mes === null) return { ano, mes: null };
  const anoMeio = new Date(inicio + 3 * DIA).getUTCFullYear();
  if (anoMeio < ano) mes = 0;
  else if (anoMeio > ano) mes = 11;
  return { ano, mes };
}

/**
 * Agrega as séries no formato compacto do projeto (o mesmo de coleta-nucleo.mjs:
 * `expandir()` transforma em AgravoUF[]).
 * `m` = casos prováveis observados nos municípios consultados;
 * `me` = estimativa da UF (estrato certo + estrato amostrado × peso de razão).
 */
export function agregar(plano, series, { anoMinimo, anoMaximo }) {
  const q = { lidos: 0, contados: 0, semUf: 0, semData: 0, foraDoPeriodo: 0, casprovNulo: 0, min: null, max: null };
  const ufs = {};
  const estratos = [];
  for (const p of plano) {
    const ok = (m) => series.get(String(m.codigo))?.linhas;
    const certosOk = p.certos.filter(ok);
    const amostraOk = p.amostra.filter(ok);
    const popAmostraOk = amostraOk.reduce((s, m) => s + m.populacao, 0);
    const peso = popAmostraOk > 0 ? p.popEstrato / popAmostraOk : 0;
    const u = { m: {}, me: {}, o: {}, oe: {}, p: {}, mun: [], uti: 0, int: 0 };
    const totaisMun = [];
    for (const [lista, w] of [[certosOk, 1], [amostraOk, peso]]) {
      for (const mun of lista) {
        let totalMun = 0;
        for (const linha of ok(mun)) {
          q.lidos++;
          const { ano, mes } = anoMesDaSemana(linha);
          if (mes === null || !Number.isFinite(ano)) {
            q.semData++;
            continue;
          }
          if (ano < anoMinimo || ano > anoMaximo) {
            q.foraDoPeriodo++;
            continue;
          }
          if (linha.casprov === null || linha.casprov === undefined) q.casprovNulo++;
          const v = Number(linha.casprov) || 0;
          q.contados++;
          (u.m[ano] ??= Array(12).fill(0))[mes] += v;
          (u.me[ano] ??= Array(12).fill(0))[mes] += v * w;
          totalMun += v;
          const d = new Date(Number(linha.data_iniSE)).toISOString().slice(0, 10);
          if (!q.min || d < q.min) q.min = d;
          if (!q.max || d > q.max) q.max = d;
        }
        totaisMun.push([String(mun.codigo).slice(0, 6), totalMun]);
      }
    }
    for (const k of Object.keys(u.me)) u.me[k] = u.me[k].map((x) => Math.round(x));
    u.mun = totaisMun.sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (Object.keys(u.m).length) ufs[p.ufSigla] = u;
    const erros = p.certos.length - certosOk.length + p.amostra.length - amostraOk.length;
    estratos.push({
      rotulo: p.ufSigla,
      universo: p.totalMunicipios,
      coletados: certosOk.length + amostraOk.length,
      certos: p.certos.length,
      amostrados: p.amostra.length,
      naoAmostrados: p.naoAmostrados,
      paginas: p.certos.length + p.amostra.length,
      totalPaginas: p.totalMunicipios,
      erros,
      // municípios do estrato certo que falharam não têm substituto: a UF fica subestimada
      errosEstratoCerto: p.certos.length - certosOk.length,
      peso: Number(peso.toFixed(4)),
      censo: p.naoAmostrados === 0 && erros === 0,
    });
  }
  return { compacto: { q, ufs }, estratos };
}

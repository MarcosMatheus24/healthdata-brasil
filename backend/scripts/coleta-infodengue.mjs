/**
 * HealthData Brasil — coleta da dengue na API do InfoDengue (Fiocruz/FGV)
 * ---------------------------------------------------------------------------
 * Documentação: https://info.dengue.mat.br/services/api/doc
 * Rota:         GET https://info.dengue.mat.br/api/alertcity
 *               ?geocode=<IBGE 7 dígitos>&disease=dengue&format=json
 *               &ew_start=1&ew_end=53&ey_start=<ano>&ey_end=<ano>
 *
 * Por que amostragem: a API do InfoDengue responde UM município por requisição
 * (5.570 municípios × 1 requisição cada seria uma coleta de horas e um peso
 * desnecessário para um serviço público). A rota de dengue do Ministério da
 * Saúde (/arboviroses/dengue) não alcança os anos recentes por offset — por
 * isso a dengue tinha sido retirada do portal.
 *
 * Desenho amostral (estratificado por UF, determinístico e reprodutível):
 *  - Estrato certo: a capital de cada UF entra sempre (concentra população e
 *    casos; sem ela a variância da estimativa explode).
 *  - Estrato sorteado: dos demais municípios da UF, ordenados pelo código IBGE,
 *    tira-se uma amostra sistemática de k municípios (passo = N/k, início no
 *    meio do primeiro intervalo). Sem semente aleatória: a mesma lista de
 *    municípios gera sempre a mesma amostra.
 *  - DF tem um único município (Brasília): é censo.
 *
 * Estimador (razão pela população, por UF e ano):
 *    casos_estimados(UF, ano) = casos_amostra(UF, ano) × pop_UF(ano) / pop_amostra(UF, ano)
 *  - pop_UF   = IBGE 6579/9324 (mesma população usada na taxa por 100 mil);
 *  - pop_amostra = soma do campo `pop` que o próprio InfoDengue devolve para
 *    cada município amostrado naquele ano.
 *  Consequência: a taxa por 100 mil estimada da UF é igual à taxa observada no
 *  conjunto de municípios amostrados.
 *
 * Contagem: campo `casprov` (casos PROVÁVEIS na semana = notificações exceto
 * descartadas — a mesma definição dos boletins de arboviroses do Ministério da
 * Saúde e a usada aqui para Zika). `casos` (todas as notificações) fica só como
 * auditoria em `qualidade.notificados`; `casos_est` (nowcasting) não é usado.
 *
 * Arquivo sem dependências: usa só fetch (Node 18+).
 */

export const INFODENGUE_BASE = process.env.INFODENGUE_BASE || "https://info.dengue.mat.br";
export const INFODENGUE_ROTA = "/api/alertcity";

/** Capitais por código IBGE (UF → município). */
export const CAPITAIS = {
  AC: "1200401", AL: "2704302", AP: "1600303", AM: "1302603", BA: "2927408", CE: "2304400",
  DF: "5300108", ES: "3205309", GO: "5208707", MA: "2111300", MT: "5103403", MS: "5002704",
  MG: "3106200", PA: "1501402", PB: "2507507", PR: "4106902", PE: "2611606", PI: "2211001",
  RJ: "3304557", RN: "2408102", RS: "4314902", RO: "1100205", RR: "1400100", SC: "4205407",
  SP: "3550308", SE: "2800308", TO: "1721000",
};

const NIVEIS = { 1: "Nível 1 · verde", 2: "Nível 2 · amarelo", 3: "Nível 3 · laranja", 4: "Nível 4 · vermelho" };

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Amostra sistemática de municípios por UF (capital + k sorteados).
 * Devolve [{ uf, ufCodigo, universo, municipios: [{ codigo, nome, capital }] }].
 */
export function sortearMunicipios(municipios, ufs, porUf = 10) {
  const estratos = [];
  for (const uf of ufs) {
    const daUf = municipios.filter((m) => m.ufSigla === uf.sigla).sort((a, b) => a.codigo.localeCompare(b.codigo));
    if (!daUf.length) continue;
    const capitalCod = CAPITAIS[uf.sigla];
    const capital = daUf.find((m) => m.codigo === capitalCod);
    const resto = daUf.filter((m) => m.codigo !== capitalCod);
    const k = Math.min(porUf, resto.length);
    const escolhidos = [];
    if (k > 0) {
      const passo = resto.length / k;
      for (let i = 0; i < k; i++) escolhidos.push(resto[Math.floor(passo / 2 + i * passo)]);
    }
    estratos.push({
      uf: uf.sigla,
      ufCodigo: uf.codigo,
      ufNome: uf.nome,
      regiao: uf.regiao ?? null,
      universo: daUf.length,
      municipios: [
        ...(capital ? [{ codigo: capital.codigo, nome: capital.nome, capital: true }] : []),
        ...escolhidos.map((m) => ({ codigo: m.codigo, nome: m.nome, capital: false })),
      ],
    });
  }
  return estratos;
}

/** Uma requisição à rota alertcity, com timeout e novas tentativas com espera crescente. */
async function buscarMunicipio(geocode, { anoInicial, anoFinal, tentativas = 3, timeoutMs = 60000, fetchImpl = fetch }) {
  const params = new URLSearchParams({
    geocode,
    disease: "dengue",
    format: "json",
    ew_start: "1",
    ew_end: "53",
    ey_start: String(anoInicial),
    ey_end: String(anoFinal),
  });
  const url = `${INFODENGUE_BASE}${INFODENGUE_ROTA}?${params}`;
  let ultimoErro = null;
  let httpStatus = null;
  const t0 = Date.now();
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await fetchImpl(url, {
        headers: { Accept: "application/json", "User-Agent": "HealthDataBrasil/1.0 (projeto educacional)" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      httpStatus = r.status;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const texto = await r.text();
      // A API devolve erros como texto "[EE] error_message: ..." com HTTP 200.
      if (texto.includes("[EE]")) throw new Error(texto.slice(0, 200));
      const dados = JSON.parse(texto);
      if (!Array.isArray(dados)) throw new Error("resposta não é uma lista de semanas");
      return { dados, httpStatus, ms: Date.now() - t0, erro: null };
    } catch (err) {
      ultimoErro = err;
      if (i < tentativas - 1) await esperar(1500 * (i + 1));
    }
  }
  return { dados: null, httpStatus, ms: Date.now() - t0, erro: String(ultimoErro?.message ?? ultimoErro) };
}

/** Executa `tarefa` sobre `itens` com no máximo `n` chamadas simultâneas. */
async function emParalelo(itens, n, tarefa) {
  const saida = new Array(itens.length);
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < itens.length) {
      const i = proximo++;
      saida[i] = await tarefa(itens[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhador));
  return saida;
}

const numero = (v) => {
  if (v === null || v === undefined || v === "" || v === "nan") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Resume as semanas de um município: casos e população por ano, casos por mês,
 * e as contagens de semanas por nível de alerta / transmissão.
 */
export function resumirMunicipio(semanas, { anoInicial, anoFinal }) {
  const porAno = {};
  const porMes = {};
  const popAno = {};
  const nivel = {};
  const transmissao = {};
  let lidas = 0;
  let validas = 0;
  let semCasos = 0;
  let totalNotificados = 0;
  let min = null;
  let max = null;

  for (const s of semanas) {
    lidas++;
    const se = numero(s.SE ?? s.se);
    const casos = numero(s.casprov);
    const notificados = numero(s.casos);
    if (se === null) continue;
    const ano = Math.floor(se / 100);
    if (ano < anoInicial || ano > anoFinal) continue;
    if (casos === null) {
      semCasos++;
      continue;
    }
    validas++;
    if (notificados !== null) totalNotificados += notificados;

    // data_iniSE: epoch em ms no JSON (ISO no CSV). A semana 1 pode começar em dezembro do ano anterior.
    const bruta = s.data_iniSE ?? s.data;
    const data = typeof bruta === "number" ? new Date(bruta) : bruta ? new Date(bruta) : null;
    let mes = `${ano}-01`;
    if (data && !Number.isNaN(data.getTime())) {
      const iso = data.toISOString().slice(0, 10);
      mes = Number(iso.slice(0, 4)) === ano ? iso.slice(0, 7) : `${ano}-01`;
      if (!min || iso < min) min = iso;
      if (!max || iso > max) max = iso;
    }

    porAno[ano] = (porAno[ano] ?? 0) + casos;
    porMes[mes] = (porMes[mes] ?? 0) + casos;
    const pop = numero(s.pop);
    if (pop) popAno[ano] = Math.max(popAno[ano] ?? 0, pop);

    const n = numero(s.nivel);
    const rotulo = NIVEIS[n] ?? "Sem nível";
    nivel[rotulo] = (nivel[rotulo] ?? 0) + 1;

    const t = numero(s.transmissao) === 1
      ? "Transmissão sustentada"
      : numero(s.receptivo) === 1
        ? "Clima receptivo, sem transmissão"
        : "Clima não receptivo";
    transmissao[t] = (transmissao[t] ?? 0) + 1;
  }
  return { porAno, porMes, popAno, nivel, transmissao, lidas, validas, semCasos, totalNotificados, min, max };
}

/** População da UF no ano (o mais próximo disponível: o IBGE não publica todos os anos). */
function populacaoUf(populacao, ufCodigo, ano) {
  const serie = populacao.filter((p) => p.ufCodigo === ufCodigo);
  if (!serie.length) return null;
  return [...serie].sort((a, b) => Math.abs(a.ano - ano) - Math.abs(b.ano - ano) || b.ano - a.ano)[0].populacao;
}

const somar = (alvo, origem) => {
  for (const [k, v] of Object.entries(origem)) alvo[k] = (alvo[k] ?? 0) + v;
  return alvo;
};

/**
 * Coleta completa. Devolve o snapshot pronto para data/snapshot/agravos/dengue.json
 * (mesmo formato de Zika e Febre amarela: DadosAgravo).
 */
export async function coletarDengueInfoDengue({
  ufs,
  municipios,
  populacao,
  anoInicial = 2015,
  anoFinal = new Date().getFullYear(),
  porUf = Number(process.env.DENGUE_MUN_POR_UF || 10),
  concorrencia = Number(process.env.DENGUE_CONCURRENCY || 4),
  log = () => {},
  fetchImpl = fetch,
} = {}) {
  if (!ufs?.length || !municipios?.length) throw new Error("dengue: faltam UFs ou índice de municípios do IBGE");
  const iniciadoEm = new Date().toISOString();
  const estratos = sortearMunicipios(municipios, ufs, porUf);
  const fila = estratos.flatMap((e) => e.municipios.map((m) => ({ ...m, uf: e.uf })));
  log(`InfoDengue: ${fila.length} municípios amostrados em ${estratos.length} UFs (capital + até ${porUf} por UF), ${anoInicial}–${anoFinal}`);

  let feitos = 0;
  const respostas = await emParalelo(fila, concorrencia, async (m) => {
    const r = await buscarMunicipio(m.codigo, { anoInicial, anoFinal, fetchImpl });
    feitos++;
    if (feitos % 20 === 0 || feitos === fila.length) log(`  ${feitos}/${fila.length} municípios`);
    return { ...m, ...r };
  });

  const falhas = respostas.filter((r) => r.erro);
  if (falhas.length > fila.length / 2) {
    throw new Error(`InfoDengue: ${falhas.length} de ${fila.length} municípios falharam (ex.: ${falhas[0].codigo} — ${falhas[0].erro})`);
  }

  // Auditoria de schema: se os campos essenciais sumirem, a coleta é recusada (nada de zeros inventados).
  const exemplo = respostas.find((r) => r.dados?.length)?.dados?.[0];
  const camposFonte = exemplo ? Object.keys(exemplo).sort() : [];
  if (exemplo && !(("SE" in exemplo || "se" in exemplo) && "casprov" in exemplo)) {
    throw new Error(`InfoDengue: schema não reconhecido (campos: ${camposFonte.join(", ")})`);
  }

  const porCodigo = new Map(respostas.map((r) => [r.codigo, r]));
  // semCasos = semanas sem casprov; notificados = soma de `casos` (todas as notificações) só para auditoria.
  const qualidade = { lidos: 0, contados: 0, semCasos: 0, notificados: 0, provaveis: 0, municipiosSemDados: 0, min: null, max: null };
  const perfilGlobal = { classificacao: {}, evolucao: {}, uti: {}, hospitalizacao: {}, vacinaGripe: {}, sexo: {}, faixaEtaria: {} };
  const ufsSaida = [];
  const estratosMet = [];
  // A capital entra sempre (estrato certo): a série dela é observada, não estimada.
  const capitais = [];

  for (const e of estratos) {
    const resumos = e.municipios
      .map((m) => ({ m, r: porCodigo.get(m.codigo) }))
      .filter(({ r }) => r?.dados)
      .map(({ m, r }) => ({ m, s: resumirMunicipio(r.dados, { anoInicial, anoFinal }) }));

    for (const { m, s } of resumos) {
      if (!m.capital) continue;
      capitais.push({ codigo: m.codigo, nome: m.nome, ufSigla: e.uf, porMes: s.porMes, porMesEstimado: s.porMes });
    }

    const porAno = {};
    const porMes = {};
    const popAmostra = {};
    const nivel = {};
    const transmissao = {};
    for (const { s } of resumos) {
      qualidade.lidos += s.lidas;
      qualidade.contados += s.validas;
      qualidade.semCasos += s.semCasos;
      qualidade.notificados += s.totalNotificados;
      qualidade.provaveis += Object.values(s.porAno).reduce((a, v) => a + v, 0);
      if (!s.validas) qualidade.municipiosSemDados++;
      if (s.min && (!qualidade.min || s.min < qualidade.min)) qualidade.min = s.min;
      if (s.max && (!qualidade.max || s.max > qualidade.max)) qualidade.max = s.max;
      // Só entra no estimador o município-ano com população conhecida (numerador e denominador juntos).
      for (const [ano, casos] of Object.entries(s.porAno)) {
        if (!s.popAno[ano]) continue;
        porAno[ano] = (porAno[ano] ?? 0) + casos;
        popAmostra[ano] = (popAmostra[ano] ?? 0) + s.popAno[ano];
      }
      for (const [mes, casos] of Object.entries(s.porMes)) {
        if (!s.popAno[mes.slice(0, 4)]) continue;
        porMes[mes] = (porMes[mes] ?? 0) + casos;
      }
      somar(nivel, s.nivel);
      somar(transmissao, s.transmissao);
    }

    const peso = {};
    for (const ano of Object.keys(porAno)) {
      const popUf = populacaoUf(populacao, e.ufCodigo, Number(ano));
      peso[ano] = popUf && popAmostra[ano] ? Math.max(1, popUf / popAmostra[ano]) : 1;
    }
    const porAnoEstimado = Object.fromEntries(Object.entries(porAno).map(([a, v]) => [a, Math.round(v * peso[a])]));
    const porMesEstimado = Object.fromEntries(Object.entries(porMes).map(([m, v]) => [m, Math.round(v * (peso[m.slice(0, 4)] ?? 1))]));

    const amostra = Object.values(porAno).reduce((s, v) => s + v, 0);
    const estimado = Object.values(porAnoEstimado).reduce((s, v) => s + v, 0);
    const anos = Object.keys(peso).sort();
    const ultimoAno = anos[anos.length - 1];
    const erros = e.municipios.filter((m) => porCodigo.get(m.codigo)?.erro).length;

    estratosMet.push({
      rotulo: `UF=${e.uf}`,
      universo: e.universo,
      coletados: resumos.length,
      paginas: e.municipios.length,
      totalPaginas: e.universo,
      erros,
      peso: ultimoAno ? Number(peso[ultimoAno].toFixed(4)) : null,
      censo: resumos.length >= e.universo,
      municipios: e.municipios.map((m) => m.codigo),
      fracaoPopulacional: ultimoAno ? Number((1 / peso[ultimoAno]).toFixed(4)) : null,
    });

    somar(perfilGlobal.classificacao, nivel);
    somar(perfilGlobal.evolucao, transmissao);
    if (amostra <= 0) continue;

    ufsSaida.push({
      ufSigla: e.uf,
      ufCodigo: e.ufCodigo,
      ufNome: e.ufNome,
      regiao: e.regiao,
      amostra,
      estimado,
      fracaoAmostral: estimado > 0 ? Number((amostra / estimado).toFixed(6)) : 0,
      obitosAmostra: 0,
      obitosEstimado: 0,
      utiAmostra: 0,
      internadosAmostra: 0,
      porAno,
      porAnoEstimado,
      porMes,
      porMesEstimado,
      // A fonte não publica óbitos: objeto vazio (= sem óbitos por ano), e a interface mostra "não se aplica".
      obitosPorAno: {},
      obitosPorAnoEstimado: {},
      perfil: { classificacao: nivel, evolucao: transmissao, uti: {}, hospitalizacao: {}, vacinaGripe: {}, sexo: {}, faixaEtaria: {} },
      municipiosAmostra: resumos
        .map(({ m, s }) => {
          const total = Object.values(s.porAno).reduce((a, v) => a + v, 0);
          return { codigo: m.codigo, nome: m.nome, amostra: total, estimado: total };
        })
        .sort((a, b) => b.amostra - a.amostra),
    });
  }

  if (!ufsSaida.length) throw new Error("InfoDengue: nenhuma UF com casos no período");

  const amostrados = respostas.filter((r) => r.dados).length;
  const finalizadoEm = new Date().toISOString();
  const universo = municipios.length;
  const fracao = Number((amostrados / universo).toFixed(6));

  log(`  dengue: ${qualidade.contados.toLocaleString("pt-BR")} semanas-município de ${amostrados} municípios · ${ufsSaida.length} UFs${falhas.length ? ` · ${falhas.length} falhas` : ""}`);

  return {
    agravo: "dengue",
    estado: "coletado",
    mensagem: null,
    geradoEm: finalizadoEm,
    metodologia: {
      tipo: "amostragem estratificada de municípios por UF (capital + sistemática)",
      unidadeAmostral: "municípios",
      limitePorPagina: 53 * (anoFinal - anoInicial + 1),
      paginasSolicitadas: fila.length,
      paginasTotais: universo,
      passo: Math.max(1, Math.round(universo / Math.max(1, fila.length))),
      registrosColetados: amostrados,
      universoFonte: universo,
      fracaoAmostral: fracao,
      estimativa: "estimador de razão por UF e ano: casos da amostra × população da UF (IBGE) ÷ população dos municípios amostrados (InfoDengue)",
      estratos: estratosMet,
      periodoObservado: { min: qualidade.min, max: qualidade.max },
      referenciaTemporal: "semana epidemiológica (SE); mês = mês de início da semana (data_iniSE)",
      universoMedidoPor: "índice de municípios do IBGE (uma requisição por município na API do InfoDengue)",
      municipiosPorUf: porUf,
    },
    coleta: {
      agravo: "dengue",
      fonte: "INFODENGUE",
      recurso: INFODENGUE_ROTA,
      parametros: { disease: "dengue", format: "json", ew_start: 1, ew_end: 53, ey_start: anoInicial, ey_end: anoFinal, municipiosPorUf: porUf, campo: "casprov" },
      iniciadoEm,
      finalizadoEm,
      httpStatus: falhas.length ? 207 : 200,
      paginas: respostas.map((r) => ({
        page: Number(r.codigo),
        httpStatus: r.httpStatus,
        ms: r.ms,
        registros: r.dados?.length ?? 0,
        erro: r.erro,
      })),
      registros: amostrados,
      totalFonte: universo,
      fracaoAmostral: fracao,
      status: falhas.length ? "parcial" : "sucesso",
      origemColeta: "etl",
    },
    registrosLidos: qualidade.lidos,
    camposFonte,
    qualidade,
    perfilGlobal,
    ufs: ufsSaida,
    capitais: capitais.sort((a, b) => a.codigo.localeCompare(b.codigo)),
  };
}

#!/usr/bin/env node
/**
 * Testes de fumaça da API própria.
 *
 * Uso:
 *   npm run teste                                  # testa http://localhost:4000 (back-end local)
 *   BASE=https://SEU-BACKEND.onrender.com npm run teste     # back-end no Render
 *   BASE=https://healthdata-brasil.vercel.app npm run teste # front (Vercel) → proxy para o Render
 *
 * Verifica contrato, estados de erro e proveniência — sem alterar dados.
 */

const BASE = process.env.BASE ?? "http://localhost:4000";
let passou = 0;
let falhou = 0;

function ok(nome, condicao, detalhe = "") {
  if (condicao) {
    passou++;
    console.log(`  ok   ${nome}`);
  } else {
    falhou++;
    console.log(`  FALHA ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
  }
}

async function json(caminho, init) {
  const r = await fetch(`${BASE}${caminho}`, init);
  let corpo = null;
  try {
    corpo = await r.json();
  } catch {
    corpo = null;
  }
  return { status: r.status, corpo };
}

console.log(`\nHealthData Brasil — testes de fumaça em ${BASE}\n`);

// 1. saúde
{
  const { status, corpo } = await json("/api/saude");
  ok("GET /api/saude responde 200", status === 200, `status ${status}`);
  ok("saúde informa a origem dos dados", ["snapshot", "postgres"].includes(corpo?.origemDados), String(corpo?.origemDados));
  ok("saúde informa 27 UFs", corpo?.ufs === 27, String(corpo?.ufs));
}

// 2. status das fontes
{
  const { status, corpo } = await json("/api/fontes/status");
  ok("GET /api/fontes/status responde 200", status === 200, `status ${status}`);
  ok("lista quatro fontes (MS, InfoDengue, IBGE, e-SUS)", Array.isArray(corpo?.fontes) && corpo.fontes.length === 4, String(corpo?.fontes?.length));
  const eSUS = corpo?.fontes?.find((f) => f.id === "ESUS_NOTIFICA");
  ok("e-SUS aparece como restrito", eSUS?.estado === "requer_autorizacao", eSUS?.estado);
  ok("nenhuma credencial é exposta", !JSON.stringify(corpo).match(/token|secret|password/i));
}

// 3. indicadores
{
  const { status, corpo } = await json("/api/indicadores?ano=2025");
  ok("GET /api/indicadores responde 200", status === 200, `status ${status}`);
  ok("traz linhas por UF", Array.isArray(corpo?.linhas) && corpo.linhas.length > 0, String(corpo?.linhas?.length));
  ok("declara proveniência", Boolean(corpo?.proveniencia?.fonte), JSON.stringify(corpo?.proveniencia ?? {}).slice(0, 60));
  const linha = corpo?.linhas?.[0];
  ok("linha tem taxa ou supressão", linha && ("taxaPor100Mil" in linha), "campo ausente");
  ok("fração amostral declarada", typeof corpo?.proveniencia?.fracaoAmostral === "number", String(corpo?.proveniencia?.fracaoAmostral));
}

// 4. territórios
{
  const { status, corpo } = await json("/api/territorios?uf=SP");
  ok("GET /api/territorios responde 200", status === 200, `status ${status}`);
  const sp = corpo?.ufs?.[0];
  ok("valida código IBGE de SP", sp?.codigo === "35", String(sp?.codigo));
  const invalido = await json("/api/territorios?uf=ZZ");
  ok("UF inexistente retorna 404 com erro tratado", invalido.status === 404 && Boolean(invalido.corpo?.erro), `status ${invalido.status}`);
}

// 5. validação de integração (allowlist)
{
  const valido = await json("/api/integracoes/validar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recurso: "esus_notifica" }),
  });
  ok("e-SUS não é consultado sem autorização", valido.corpo?.estado === "nao_autorizado", valido.corpo?.estado);
  ok("nenhum segredo é enviado", valido.corpo?.segredosEnviados === false, String(valido.corpo?.segredosEnviados));

  const bloqueado = await json("/api/integracoes/validar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recurso: "http://169.254.169.254/latest/meta-data" }),
  });
  ok("URL fora da allowlist é recusada", bloqueado.status === 400, `status ${bloqueado.status}`);
}

// 6. exportação CSV
{
  const r = await fetch(`${BASE}/api/export?ano=2025&uf=BR`);
  const texto = await r.text();
  ok("GET /api/export responde 200", r.status === 200, `status ${r.status}`);
  ok("CSV declara a fonte no cabeçalho", texto.includes("Fonte:") && texto.includes("IBGE"));
  ok("CSV informa a fração amostral", texto.includes("Fracao amostral"));
  ok("CSV tem linhas de UF", texto.trim().split("\n").length >= 28, String(texto.trim().split("\n").length));
}

// 7. agravos (multidoença)
{
  const { status, corpo } = await json("/api/agravos");
  ok("GET /api/agravos responde 200", status === 200, `status ${status}`);
  const ids = (corpo?.agravos ?? []).map((a) => a.id).sort().join(",");
  ok("catálogo tem SRAG, Dengue, Zika e Febre amarela", ids === "dengue,febreamarela,srag,zika", ids);
  ok("cada agravo declara definição de caso", (corpo?.agravos ?? []).every((a) => a.rotuloContagem && a.definicao));

  const invalido = await json("/api/indicadores?agravo=sarampo");
  ok("agravo inexistente retorna 400", invalido.status === 400 && invalido.corpo?.erro === "agravo_invalido", `status ${invalido.status}`);

  for (const a of corpo?.agravos ?? []) {
    const r = await json(`/api/indicadores?agravo=${a.id}`);
    ok(`/api/indicadores?agravo=${a.id} responde 200`, r.status === 200, `status ${r.status}`);
    if (a.estado === "coletado") {
      ok(`${a.id}: traz linhas e proveniência`, r.corpo?.disponivel === true && r.corpo?.linhas?.length > 0 && Boolean(r.corpo?.proveniencia?.definicao));
    } else {
      ok(`${a.id}: sem coleta não vira zero`, r.corpo?.disponivel === false && r.corpo?.linhas?.length === 0 && r.corpo?.estado !== "coletado");
      const csv = await fetch(`${BASE}/api/export?agravo=${a.id}`);
      ok(`${a.id}: CSV recusado sem coleta (409)`, csv.status === 409, `status ${csv.status}`);
    }
  }
}

// 8. filtro por região (indicadores e CSV)
{
  const br = await json("/api/indicadores?agravo=dengue&ano=2024");
  const ne = await json("/api/indicadores?agravo=dengue&ano=2024&regiao=Nordeste");
  ok("região: só UFs do Nordeste", ne.status === 200 && ne.corpo?.linhas?.length > 0 && ne.corpo.linhas.every((l) => l.regiao === "Nordeste"), `status ${ne.status}`);
  ok("região: total menor que o do Brasil", ne.corpo?.resumo?.notificacoes > 0 && ne.corpo.resumo.notificacoes < br.corpo?.resumo?.notificacoes);
  ok("região: população = soma das 9 UFs do Nordeste", ne.corpo?.resumo?.populacao > 50e6 && ne.corpo.resumo.populacao < 65e6, String(ne.corpo?.resumo?.populacao));
  const invalida = await json("/api/indicadores?agravo=dengue&regiao=Atlantida");
  ok("região inexistente retorna 400", invalida.status === 400 && invalida.corpo?.erro === "regiao_invalida", `status ${invalida.status}`);
  const csv = await (await fetch(`${BASE}/api/export?agravo=dengue&ano=2024&uf=BR&regiao=Sul`)).text();
  const ufsCsv = csv.split("\n").filter((l) => /^[A-Z]{2};/.test(l)).map((l) => l.slice(0, 2)).sort().join(",");
  ok("CSV com região traz só PR, RS, SC", ufsCsv === "PR,RS,SC", ufsCsv);
}

// 9. comparação entre recortes e períodos
{
  const q = "/api/comparar?agravo=dengue&recortes=BR,R:Nordeste,UF:BA,CAP:2927408&periodos=2023,2024,2025-01..2025-06";
  const { status, corpo } = await json(q);
  ok("GET /api/comparar responde 200", status === 200, `status ${status}`);
  ok("comparar: 4 recortes × 3 períodos", corpo?.linhas?.length === 4 && corpo.linhas.every((l) => l.valores.length === 3 && l.variacoes.length === 2));
  const br = corpo?.linhas?.find((l) => l.id === "BR");
  const ne = corpo?.linhas?.find((l) => l.id === "R:Nordeste");
  const ba = corpo?.linhas?.find((l) => l.id === "UF:BA");
  const ssa = corpo?.linhas?.find((l) => l.id === "CAP:2927408");
  ok("comparar: UF ≤ região ≤ Brasil", ba?.valores[1].casosEstimados <= ne?.valores[1].casosEstimados && ne?.valores[1].casosEstimados <= br?.valores[1].casosEstimados);
  ok("comparar: capital observada, com taxa", ssa?.tipo === "observado" && ssa.valores[0].taxaPor100Mil > 0);
  const anual = await json("/api/indicadores?agravo=dengue&ano=2024&uf=BA");
  // o snapshot arredonda o estimado por mês e por ano separadamente: tolera 0,1%
  const anualUf = anual.corpo?.linhas?.[0]?.notificacoesEstimadas ?? 0;
  ok("comparar: ano inteiro ≈ indicador anual da UF", Math.abs((ba?.valores[1].casosEstimados ?? -1e9) - anualUf) <= Math.max(2, anualUf * 0.001), `${ba?.valores[1].casosEstimados} vs ${anual.corpo?.linhas?.[0]?.notificacoesEstimadas}`);
  ok("comparar: períodos de tamanhos diferentes avisam", corpo?.avisos?.some((a) => a.includes("tamanhos diferentes")));
  ok("comparar: série alinhada por período", ssa?.series?.[2]?.length === 6 && ssa.series[0].length === 12);
  const ruim = await json("/api/comparar?agravo=dengue&periodos=2024-13");
  ok("comparar: período inválido retorna 400", ruim.status === 400 && ruim.corpo?.erro === "periodo_invalido", `status ${ruim.status}`);
  const zika = await json("/api/comparar?agravo=zika&recortes=CAP:2927408&periodos=2019");
  ok("comparar: capital sem série não vira zero", zika.corpo?.linhas?.[0]?.valores?.[0]?.casosEstimados === null);
}

// 10. várias doenças na mesma comparação
{
  const { status, corpo } = await json("/api/comparar?agravos=dengue,zika,srag,febreamarela&recortes=UF:BA,CAP:2927408&periodos=2023,2024");
  ok("várias doenças: 200 com as 4 doenças", status === 200 && corpo?.agravos?.length === 4 && corpo?.porAgravo?.length === 4, `status ${status}`);
  const chaves = (corpo?.linhas ?? []).map((l) => l.chave);
  ok("várias doenças: uma linha por doença na UF", ["dengue|UF:BA", "zika|UF:BA", "srag|UF:BA", "febreamarela|UF:BA"].every((c) => chaves.includes(c)), chaves.join(","));
  ok("várias doenças: capital só onde há série (dengue)", chaves.filter((c) => c.endsWith("CAP:2927408")).join(",") === "dengue|CAP:2927408", chaves.join(","));
  const so = await json("/api/comparar?agravo=zika&recortes=UF:BA&periodos=2023,2024");
  const junto = corpo?.linhas?.find((l) => l.chave === "zika|UF:BA");
  ok("várias doenças: mesmos números da comparação individual", JSON.stringify(junto?.valores) === JSON.stringify(so.corpo?.linhas?.[0]?.valores));
  ok("várias doenças: aviso de definições diferentes", corpo?.avisos?.some((t) => t.includes("Doenças diferentes")));
  const invalida = await json("/api/comparar?agravos=dengue,sarampo");
  ok("várias doenças: doença inexistente retorna 400", invalida.status === 400, `status ${invalida.status}`);
}

console.log(`\n${passou} verificações ok, ${falhou} falha(s)\n`);
process.exit(falhou === 0 ? 0 : 1);

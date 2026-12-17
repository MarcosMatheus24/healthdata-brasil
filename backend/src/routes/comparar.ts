import type { Request, Response } from "express";
import { AGRAVO_IDS, lerAgravo } from "../lib/agravos";
import { LIMITES, compararVarios, lerPeriodo, type Periodo } from "../lib/comparacao";
import type { AgravoId } from "../lib/agravos";
import { agravoDisponivel, getBase } from "../lib/data";
import { CACHE_60S, param } from "../util";

/**
 * GET /api/comparar?agravo=dengue&recortes=UF:BA,UF:PE,CAP:2927408,R:Nordeste&periodos=2023,2024
 * GET /api/comparar?agravos=dengue,zika,srag&recortes=UF:BA&periodos=2024
 *
 * agravos (até 4, separados por vírgula) ou agravo: doenças sem coleta publicada são ignoradas
 * (e citadas em `avisos`); se nenhuma tiver coleta, 409.
 *
 * recortes (até 12, separados por vírgula):
 *   BR · R:<Região> (Norte, Nordeste, Sudeste, Sul, Centro-Oeste) · UF:<sigla> · CAP:<código IBGE da capital>
 * periodos (até 4, separados por vírgula; o 1º é a base das variações):
 *   AAAA (ano) · AAAA-MM (mês) · AAAA-MM..AAAA-MM (intervalo de meses)
 *
 * Sem `recortes`: Brasil e as cinco regiões. Sem `periodos`: os dois últimos anos completos.
 */
export async function compararRota(req: Request, res: Response) {
  const textosAgravo = (param(req, "agravos") ?? param(req, "agravo") ?? "dengue").split(",").map((t) => t.trim()).filter(Boolean);
  const lidos = textosAgravo.map((t) => ({ t, a: lerAgravo(t) }));
  const invalido = lidos.find((x) => !x.a);
  if (invalido) {
    return res.status(400).json({ erro: "agravo_invalido", mensagem: `Agravo "${invalido.t}" não é monitorado.`, agravosDisponiveis: AGRAVO_IDS });
  }
  const pedidos = [...new Set(lidos.map((x) => x.a as AgravoId))].slice(0, LIMITES.agravos);

  const base = await getBase();
  const agravos = pedidos.filter((a) => agravoDisponivel(base, a));
  const semColeta = pedidos.filter((a) => !agravoDisponivel(base, a));
  if (!agravos.length) {
    return res.status(409).json({ erro: "sem_coleta", mensagem: `${pedidos.join(", ")}: ainda sem coleta publicada.` });
  }

  const lista = (nome: string) =>
    (param(req, nome) ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const regioes = [...new Set(base.ufs.map((u) => u.regiao).filter((r): r is string => Boolean(r)))].sort();
  const recortes = lista("recortes");
  const ids = (recortes.length ? recortes : ["BR", ...regioes.map((r) => `R:${r}`)]).slice(0, LIMITES.recortes);

  const textos = lista("periodos");
  let periodos: Periodo[];
  if (textos.length) {
    const lidos = textos.slice(0, LIMITES.periodos).map((t) => ({ t, p: lerPeriodo(t) }));
    const invalido = lidos.find((x) => !x.p);
    if (invalido) {
      return res.status(400).json({
        erro: "periodo_invalido",
        mensagem: `Período "${invalido.t}" inválido. Use AAAA, AAAA-MM ou AAAA-MM..AAAA-MM (até ${LIMITES.mesesPorPeriodo} meses).`,
      });
    }
    periodos = lidos.map((x) => x.p as Periodo);
  } else {
    const ano = new Date().getFullYear();
    periodos = [lerPeriodo(String(ano - 2)) as Periodo, lerPeriodo(String(ano - 1)) as Periodo];
  }

  const resposta = compararVarios(base, agravos, ids, periodos);
  if (semColeta.length) resposta.avisos.unshift(`Sem coleta publicada, fora da comparação: ${semColeta.join(", ")}.`);
  return res.set("Cache-Control", CACHE_60S).json(resposta);
}

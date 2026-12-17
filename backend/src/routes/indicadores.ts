import type { Request, Response } from "express";
import { AGRAVO_IDS, lerAgravo } from "../lib/agravos";
import { agravoDisponivel, anosDisponiveis, getBase, montarIndicadores } from "../lib/data";
import { CACHE_60S, param } from "../util";

/**
 * GET /api/indicadores?agravo=zika&ano=2025&uf=BA
 * GET /api/indicadores?agravo=dengue&ano=2024&regiao=Nordeste  (região: só com uf=BR)
 *
 * agravo: srag (padrão) | dengue | zika | febreamarela
 * Agregados normalizados e validados: casos (pela definição do agravo), óbitos,
 * taxa por 100 mil, letalidade e cobertura amostral por UF.
 *
 * Agravo ainda sem coleta → 200 com `disponivel: false` e `estado: "pendente"`
 * (a interface mostra "aguardando primeira coleta", nunca zeros).
 */
export async function indicadores(req: Request, res: Response) {
  const agravoParam = param(req, "agravo");
  const agravo = lerAgravo(agravoParam);

  if (!agravo) {
    return res.status(400).json({
      erro: "agravo_invalido",
      mensagem: `Agravo "${agravoParam}" não é monitorado.`,
      agravosDisponiveis: AGRAVO_IDS,
    });
  }

  const base = await getBase();
  const uf = (param(req, "uf") ?? "BR").toUpperCase();
  const regiao = param(req, "regiao") ?? null;
  if (regiao && !base.ufs.some((u) => u.regiao === regiao)) {
    return res.status(400).json({ erro: "regiao_invalida", mensagem: `Região "${regiao}" não existe.`, regioes: [...new Set(base.ufs.map((u) => u.regiao))] });
  }
  const anoParam = param(req, "ano");

  if (!agravoDisponivel(base, agravo)) {
    return res.set("Cache-Control", CACHE_60S).json(montarIndicadores(base, agravo, { uf, regiao }));
  }

  const anos = anosDisponiveis(base, agravo);
  const ano = anoParam ? Number(anoParam) : undefined;

  if (ano !== undefined && !anos.includes(ano)) {
    return res.status(400).json({
      erro: "periodo_invalido",
      mensagem: `Ano ${anoParam} fora do recorte disponível para ${agravo}.`,
      anosDisponiveis: anos,
    });
  }

  const resposta = montarIndicadores(base, agravo, { ano, uf, regiao });

  if (uf !== "BR" && resposta.linhas.length === 0) {
    return res.status(404).json({
      erro: "sem_dados",
      mensagem: `Nenhum registro de ${agravo} na amostra para ${uf} em ${resposta.parametros.ano}.`,
      anosDisponiveis: anos,
    });
  }

  return res.set("Cache-Control", CACHE_60S).json(resposta);
}

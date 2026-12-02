import type { Request, Response } from "express";
import { AGRAVOS } from "../lib/agravos";
import { getBase, statusAgravos } from "../lib/data";
import { CACHE_60S } from "../util";

/**
 * GET /api/agravos
 * Catálogo dos agravos monitorados com a definição de caso, a fonte e o estado
 * da última coleta de cada um (coletado | pendente | erro).
 */
export async function agravos(_req: Request, res: Response) {
  const base = await getBase();
  const lista = statusAgravos(base).map((a) => ({
    ...a,
    definicao: AGRAVOS[a.id].definicao,
    limitacoes: AGRAVOS[a.id].limitacoes,
    referenciaTemporal: AGRAVOS[a.id].referenciaTemporal,
  }));

  res.set("Cache-Control", CACHE_60S).json({
    geradoEm: new Date().toISOString(),
    origemDados: base.origem,
    total: lista.length,
    coletados: lista.filter((a) => a.estado === "coletado").length,
    agravos: lista,
  });
}

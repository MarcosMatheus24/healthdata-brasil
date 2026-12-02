import type { Request, Response } from "express";
import { getBase } from "../lib/data";

/** GET /api/saude — verificação de saúde usada pelo Render e por monitoramento externo. */
export async function saude(_req: Request, res: Response) {
  const inicio = Date.now();
  res.set("Cache-Control", "no-store");
  try {
    const base = await getBase();
    res.json({
      status: "ok",
      origemDados: base.origem,
      bancoConfigurado: Boolean(process.env.DATABASE_URL),
      ...(base.erroBanco ? { erroBanco: base.erroBanco } : {}),
      ufs: base.ufs.length,
      coleta: base.meta.coletas?.[0]?.finalizadoEm ?? base.meta.geradoEm,
      latenciaMs: Date.now() - inicio,
      versao: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? "local",
    });
  } catch (err) {
    res.status(503).json({
      status: "degradado",
      erro: err instanceof Error ? err.message : "falha desconhecida",
      latenciaMs: Date.now() - inicio,
    });
  }
}

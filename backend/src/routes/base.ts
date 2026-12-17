import type { Request, Response } from "express";
import { getBase } from "../lib/data";

/**
 * GET /api/base
 * Base consolidada que o front-end (Vercel) usa para renderizar as páginas no servidor.
 * O índice de municípios (≈400 KB) e as séries das capitais não são enviados: só
 * /api/territorios e /api/comparar precisam deles, e esses endpoints rodam aqui, no back-end.
 */
export async function base(_req: Request, res: Response) {
  // Séries e população das capitais só servem a /api/comparar, que roda aqui: ficam fora do payload.
  const { municipios: _omitido, populacaoCapitais: _pop, agravos, meta, ...resto } = await getBase();
  const { capitais: _capMeta, ...metaSemCapitais } = meta;
  const agravosLeves = Object.fromEntries(
    Object.entries(agravos).map(([id, d]) => {
      const { capitais: _cap, ...semCapitais } = d;
      return [id, semCapitais];
    }),
  );
  res.set("Cache-Control", "public, max-age=30");
  res.json({ ...resto, meta: metaSemCapitais, agravos: agravosLeves });
}

import type { Request, Response } from "express";
import { getBase } from "../lib/data";

/**
 * GET /api/base
 * Base consolidada que o front-end (Vercel) usa para renderizar as páginas no servidor.
 * O índice de municípios (≈400 KB) não é enviado: só /api/territorios precisa dele,
 * e esse endpoint roda aqui, no back-end.
 */
export async function base(_req: Request, res: Response) {
  const { municipios: _omitido, ...resto } = await getBase();
  res.set("Cache-Control", "public, max-age=30");
  res.json(resto);
}

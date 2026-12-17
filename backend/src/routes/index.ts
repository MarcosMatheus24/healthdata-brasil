import { Router, type Request, type RequestHandler, type Response } from "express";
import { limitar } from "../middleware/limite";
import { agravos } from "./agravos";
import { base } from "./base";
import { compararRota } from "./comparar";
import { exportar } from "./export";
import { fontesStatus } from "./fontes";
import { indicadores } from "./indicadores";
import { validar } from "./integracoes";
import { saude } from "./saude";
import { territorios } from "./territorios";

/**
 * Adaptador: aceita handlers assíncronos que devolvem a resposta (`return res.json(...)`)
 * e repassa qualquer erro ao tratador central (app.ts), em vez de derrubar a requisição.
 */
type Handler = (req: Request, res: Response) => unknown;
const h =
  (fn: Handler): RequestHandler =>
  async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      next(err);
    }
  };

/** Todas as rotas ficam sob /api (ver app.ts). */
export const rotas = Router();

rotas.get("/base", h(base));
rotas.get("/saude", h(saude));
rotas.get("/agravos", h(agravos));
rotas.get("/fontes/status", h(fontesStatus));
rotas.get("/indicadores", h(indicadores));
rotas.get("/comparar", h(compararRota));
rotas.get("/territorios", h(territorios));
rotas.get("/export", h(exportar));
rotas.post("/integracoes/validar", limitar(20, 60_000), h(validar));

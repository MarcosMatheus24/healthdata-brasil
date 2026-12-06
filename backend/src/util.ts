import type { Request } from "express";

/** Primeiro valor de um parâmetro de query string (ou null se ausente). */
export function param(req: Request, nome: string): string | null {
  const v = req.query[nome];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" ? s : null;
}

/** Cabeçalho de cache dos endpoints de leitura (equivale ao que a versão Next usava). */
export const CACHE_60S = "public, s-maxage=60, stale-while-revalidate=300";
export const CACHE_1H = "public, s-maxage=3600, stale-while-revalidate=86400";

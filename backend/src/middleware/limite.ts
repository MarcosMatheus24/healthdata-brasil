import type { RequestHandler } from "express";

/**
 * Limitador simples em memória (por IP) para a rota que dispara chamadas externas.
 * Basta para uma instância única; com várias instâncias, use um limitador compartilhado.
 */
export function limitar(maximo: number, janelaMs: number): RequestHandler {
  const acessos = new Map<string, { n: number; reinicia: number }>();

  setInterval(() => {
    const agora = Date.now();
    for (const [ip, a] of acessos) if (a.reinicia <= agora) acessos.delete(ip);
  }, janelaMs).unref();

  return (req, res, next) => {
    const agora = Date.now();
    const ip = req.ip ?? "desconhecido";
    const atual = acessos.get(ip);
    if (!atual || atual.reinicia <= agora) {
      acessos.set(ip, { n: 1, reinicia: agora + janelaMs });
      next();
      return;
    }
    atual.n += 1;
    if (atual.n > maximo) {
      res.setHeader("Retry-After", String(Math.ceil((atual.reinicia - agora) / 1000)));
      res.status(429).json({
        erro: "muitas_requisicoes",
        mensagem: `Limite de ${maximo} validações por minuto atingido. Tente de novo em instantes.`,
      });
      return;
    }
    next();
  };
}

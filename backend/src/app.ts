import compression from "compression";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { rotas } from "./routes";

export function criarApp() {
  const app = express();

  app.disable("x-powered-by");
  // O Render (e a Vercel, no proxy) ficam na frente: req.ip passa a ser o do visitante.
  app.set("trust proxy", true);

  app.use(compression());

  const origens = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  app.use(cors({ origin: origens.length ? origens : true, methods: ["GET", "POST", "OPTIONS"], maxAge: 86400 }));

  app.use(express.json({ limit: "10kb" }));

  app.use((req: Request, res: Response, next: NextFunction) => {
    const inicio = Date.now();
    res.on("finish", () => {
      if (req.path === "/api/saude") return; // ruído do health check
      console.log(`${req.method} ${req.originalUrl} → ${res.statusCode} (${Date.now() - inicio} ms)`);
    });
    next();
  });

  app.get("/", (_req: Request, res: Response) => {
    res.json({
      servico: "HealthData Brasil — API",
      status: "ok",
      rotas: [
        "GET /api/saude",
        "GET /api/base",
        "GET /api/agravos",
        "GET /api/fontes/status",
        "GET /api/indicadores?agravo=&ano=&uf=",
        "GET /api/territorios?uf=&codigo=&agravo=",
        "GET /api/export?agravo=&ano=&uf=",
        "POST /api/integracoes/validar",
      ],
    });
  });

  app.use("/api", rotas);

  app.use((req: Request, res: Response) => {
    res.status(404).json({ erro: "rota_nao_encontrada", mensagem: `${req.method} ${req.path} não existe.` });
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    const tipo = (err as { type?: string } | null)?.type;
    if (tipo === "entity.parse.failed") {
      res.status(400).json({ erro: "json_invalido", mensagem: "O corpo da requisição não é um JSON válido." });
      return;
    }
    if (tipo === "entity.too.large") {
      res.status(413).json({ erro: "corpo_grande_demais", mensagem: "Corpo da requisição acima de 10 KB." });
      return;
    }
    console.error("[erro]", err);
    res.status(500).json({ erro: "erro_interno", mensagem: "Falha inesperada no servidor." });
  });

  return app;
}

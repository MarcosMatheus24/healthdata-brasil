import "./env"; // precisa vir primeiro: carrega backend/.env em desenvolvimento
import { criarApp } from "./app";
import { fecharPool, getBase } from "./lib/data";

const PORTA = Number(process.env.PORT ?? 4000);
const app = criarApp();

// 0.0.0.0: o Render precisa alcançar o processo de fora do container.
const servidor = app.listen(PORTA, "0.0.0.0", () => {
  console.log(`HealthData Brasil API ouvindo na porta ${PORTA}`);
  // Aquece o cache: a primeira requisição de verdade já encontra a base carregada.
  getBase()
    .then((b) => console.log(`Base carregada (origem: ${b.origem}${b.erroBanco ? `, erro do banco: ${b.erroBanco}` : ""})`))
    .catch((err) => console.error("Falha ao carregar a base:", err));
});

// O balanceador do Render mantém conexões ociosas abertas por mais tempo que o padrão do Node.
servidor.keepAliveTimeout = 120_000;
servidor.headersTimeout = 125_000;

async function encerrar(sinal: string) {
  console.log(`${sinal} recebido: encerrando…`);
  servidor.close(async () => {
    await fecharPool();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => void encerrar("SIGTERM"));
process.on("SIGINT", () => void encerrar("SIGINT"));

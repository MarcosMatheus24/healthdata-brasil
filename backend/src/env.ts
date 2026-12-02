import fs from "node:fs";
import path from "node:path";

/**
 * Lê backend/.env (ou .env.local) sem depender de pacote e sem sobrescrever o que
 * já veio do ambiente. No Render as variáveis vêm do painel e este arquivo não existe.
 */
for (const nome of [".env.local", ".env"]) {
  const arquivo = path.resolve(__dirname, "..", nome);
  if (!fs.existsSync(arquivo)) continue;
  for (const linha of fs.readFileSync(arquivo, "utf8").split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || m[1] in process.env) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

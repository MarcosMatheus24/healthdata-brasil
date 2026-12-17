# HealthData Brasil

Portal educacional de vigilância em saúde que integra a **API de Dados Abertos do Ministério da Saúde** (SRAG, Zika e Febre amarela), a **API do InfoDengue** (dengue, Fiocruz/FGV) e as **APIs do IBGE** (localidades, malha territorial e população residente) para produzir indicadores agregados por unidade da federação — com proveniência declarada, validação de schema, estados de interface explícitos e exportação em CSV.

> **Projeto Integrador — AV2 · Vigilância em Saúde**
> Os números publicados são **estimativas amostrais** produzidas por este projeto. Não são boletins oficiais e não servem para decisão clínica.

**GitHub:** https://github.com/MarcosMatheus24/healthdata-brasil
**Deploy:** https://healthdata-brasil.vercel.app

## Integrantes

| Integrante | Função |
| --- | --- |
| Marcos Matheus Ribeiro Muniz | Front-end |
| Yuri Chaves Cabral | Back-end |
| Luis Gustavo Dantas Estrela | Banco de dados |
| Gabriel Matos Azevedo | Documentação |

## Entrega AV2 — os cinco elementos

| # | Elemento | Onde está |
| --- | --- | --- |
| 1 | **Front-end** — Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4 | `app/`, `components/` |
| 2 | **Back-end** — Node.js + Express (serviço separado, hospedado no Render) | `backend/src/` |
| 3 | **Banco de dados** — PostgreSQL (compatível com Supabase): schema, view, seed e leitura | `backend/db/`, `backend/src/lib/data.ts` |
| 4 | **API** — consumo das APIs oficiais do Ministério da Saúde e do IBGE + API REST própria | `backend/scripts/etl.mjs`, `backend/src/routes/` |
| 5 | **Vercel (front) + Render (back-end) + GitHub** | links no topo do repositório e na página inicial do site |

## Arquitetura

```
Navegador ──► Vercel (Next.js, front)  ──/api/*──►  Render (Node + Express)  ──►  Supabase (PostgreSQL)
                  páginas e componentes             rotas da API, ETL e regras        agregados e proveniência
```

- **Front (`/`, Vercel)** — páginas e componentes. Não acessa banco: lê a base consolidada em `GET /api/base` do
  back-end (variável `API_URL`) e encaminha `/api/*` para o Render por *rewrite* (`next.config.ts`), então
  o navegador continua chamando caminhos relativos e não há CORS.
- **Back-end (`backend/`, Render)** — Express com as rotas `/api/*`, acesso ao Supabase, snapshot de reserva e os
  scripts de coleta (ETL). Tem `package.json` próprio.
- `lib/agravos.ts` e `lib/types.ts` existem nas duas pastas (`backend/src/lib/`): ao alterar um, altere o outro.

## Páginas

- `/` — apresentação, indicadores-chave, pipeline, fontes e equipe
- `/dashboard` — filtro de **doença**, ano, **região**, UF e métrica; ranking, série mensal, perfis, tabela e exportação CSV (`/dashboard?agravo=zika`)
- `/mapa` — coroplético das 27 UFs por doença, com painel lateral, qualidade territorial e hachura para "sem dados" (`/mapa?agravo=zika`)
- `/comparar` — compara **Brasil, regiões, UFs e capitais** em até **4 períodos** (ano, mês ou intervalo de meses): barras por período, série mensal sobreposta, tabela com variação e CSV (`/comparar?agravo=dengue&recortes=UF:BA,CAP:2927408&periodos=2023,2024`)
- `/integracoes` — estado das fontes, console de validação real (7 estados), checklist de conexão e catálogo da API
- `/metodologia` — fórmula dos indicadores, amostragem, inconsistências do arquivo, LGPD, limites, glossário e referências

## API REST própria

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/fontes/status` | Estado das fontes, sem expor segredos |
| GET | `/api/agravos` | Doenças monitoradas, definição de caso e estado da coleta de cada uma |
| GET | `/api/indicadores?agravo=&ano=&uf=&regiao=` | Agregados por doença (`srag`, `dengue`, `zika`, `febreamarela`), UF, região e período |
| GET | `/api/comparar?agravo=&recortes=&periodos=` | Comparação entre recortes (`BR`, `R:Nordeste`, `UF:BA`, `CAP:2927408`; até 12) e períodos (`2024`, `2024-03`, `2024-01..2024-06`; até 4) |
| GET | `/api/territorios?uf=&codigo=&agravo=` | Códigos IBGE, validação territorial e municípios por doença |
| POST | `/api/integracoes/validar` | Ação restrita, executada no servidor (allowlist + timeout de 25 s) |
| GET | `/api/export?agravo=&ano=&uf=&regiao=` | CSV por doença com cabeçalho de proveniência e definição de caso (409 se a doença não tem coleta) |
| GET | `/api/saude` | Verificação de saúde do serviço |

## Comparação entre recortes e períodos

`/api/comparar` (cálculo em `backend/src/lib/comparacao.ts`) e a página `/comparar`:

- **Recortes**: Brasil, as 5 regiões, as 27 UFs e as 27 capitais. Região e Brasil somam as UFs; a
  população é a de **todas** as UFs do recorte (não só das que tiveram casos).
- **Períodos**: até 4, cada um um intervalo de meses. Casos = soma dos meses; taxa = casos ÷ população
  média dos meses (cada mês usa a população IBGE do seu ano) × 100 mil.
- **Variação** contra o 1º período é calculada **por mês** (casos/mês e taxa/mês), para comparar um
  semestre com um ano inteiro sem distorção. Meses fora da cobertura da coleta geram aviso, nunca zero.
- **Capitais**: a coleta guarda a série mensal de cada capital (`capitais` no snapshot) e o ETL grava
  `populacao-capitais.json` (IBGE 6579, nível N6). Dengue: capitais observadas inteiras (estrato certo do
  InfoDengue). SRAG, Zika e Febre amarela: a série por capital entra na **próxima** coleta do MS; até lá a
  comparação mostra "sem dados" para capitais dessas doenças.
- Células com menos de 5 registros na amostra ficam suprimidas, como no painel.

## Doenças monitoradas

Cada doença declara **o que conta como caso** — e esse rótulo aparece em todo cartão, tabela e CSV.

| Doença | O que é contado | Recurso | Coleta | Situação |
| --- | --- | --- | --- | --- |
| SRAG | Notificações de SRAG hospitalizada (SIVEP-Gripe) | `/vigilancia-e-meio-ambiente/srag-2019-2026` | Amostragem sistemática | ✅ dados reais |
| Dengue | Casos prováveis (`casprov`: notificações exceto descartadas), por semana epidemiológica | InfoDengue `https://info.dengue.mat.br/api/alertcity` ([doc](https://info.dengue.mat.br/services/api/doc)) | Amostra estratificada: capital + 10 municípios por UF (sistemática por código IBGE), 287 municípios, 2015–2026; estimador de razão pela população | ✅ dados reais (06/12/2026) |
| Zika | Casos prováveis: notificações do SINAN exceto descartadas (`classi_fin` 2) | `/arboviroses/zikavirus` | Censo por ano (`nu_ano`), 225.752 registros 2019–2026 | ✅ dados reais (27/11/2026) |
| Febre amarela | Casos humanos confirmados, por local provável de infecção | `/arboviroses/febre-amarela-humanos-primatas-nao-humanos` | Censo, 2.913 registros 1994–2026 | ✅ dados reais (27/11/2026) |

Doença sem coleta aparece como **"aguardando coleta"** ou **"coleta falhou"** com o motivo: a API responde
`disponivel: false`, o CSV é recusado com 409 e a interface não mostra zeros.

### Coletar (dentro de `backend/`)

```bash
cd backend
npm run etl                          # todas as doenças + IBGE + seed
npm run etl -- --agravos=zika        # só uma (srag, dengue, zika, febreamarela)
npm run etl:dengue                   # só a dengue (InfoDengue, ~1 min)
npm run etl -- --importar=coleta.json  # resultado de uma coleta feita no navegador
npm run seed                         # só regenera db/seed.sql a partir dos snapshots
```

Se a sua rede não alcança a API do MS, colete pelo navegador: `backend/scripts/coleta-navegador.md`.

### O que a API do MS faz diferente da documentação

- **`offset` é o índice do registro inicial, não o número da página.** `offset=1&limit=1000` repete 999
  registros de `offset=0`. O coletor detecta o modo a cada execução (`detectarModoOffset`).
- `campos=` faz o servidor estourar o tempo (502) — o coletor não usa.
- Campos vazios do SINAN chegam como o texto `"nan"`.

Cada doença é coletada de forma independente: se uma falhar, as outras seguem, e **uma falha nunca apaga
um snapshot bom anterior**. Cada coleta guarda uma soma de verificação dos dados.

## Como o dado é produzido

1. **Coleta** — `backend/scripts/etl.mjs` faz amostragem sistemática de páginas na API do MS (1 página a cada 56, total de 80 páginas) e consulta as APIs do IBGE.
2. **Normalização** — datas, códigos IBGE de UF/município, categorias de classificação, evolução, UTI, sexo e faixa etária.
3. **Agregação** — por UF, ano, mês e perfil; a estimativa é `observado ÷ fração amostral`.
4. **Publicação** — snapshot JSON versionado (`backend/data/snapshot/`) e seed SQL (`backend/db/seed.sql`).

Recorte atual: **79.192 registros** amostrados de **4.445.192** (1,78%), 27 UFs, 0 erros de página.

### Decisão metodológica: referência temporal

No arquivo de origem, a data de notificação é **anterior** à data de primeiros sintomas em **91,58%** dos registros analisados, com forte concentração em torno de 365 dias (campo deslocado em um ano). Agrupando por `dt_notific`, o ano de 2022 praticamente desaparecia da série. Por isso a referência adotada é **`dt_sin_pri`**, com fallback para `dt_notific` — e a divergência é registrada em `meta.qualidade` de cada coleta.

## Rodando localmente

São dois processos: o back-end (porta 4000) e o front (porta 3000).

```bash
# terminal 1 — back-end
cd backend
npm install
npm run dev          # http://localhost:4000/api/saude

# terminal 2 — front (na raiz do repositório)
npm install
cp .env.example .env.local   # API_URL=http://localhost:4000
npm run dev          # http://localhost:3000
```

Sem `DATABASE_URL`, o back-end usa o snapshot versionado (modo declarado na interface).

### Com Supabase (recomendado)

1. No Supabase, abra **SQL Editor** e execute o conteúdo de `backend/db/schema.sql` (cria tabelas, visões e RLS; pode rodar de novo sem perder dados).
2. Em `backend/`, copie `.env.example` para `.env` e preencha `DATABASE_URL` (botão **Connect** → *Session pooler*).
   Se a senha tiver caracteres especiais (`!`, `@`, `#`…), codifique-os na URL (`!` vira `%21`).
3. Envie os dados coletados da API:

```bash
cd backend
npm run supabase:teste   # mostra o que seria gravado, sem conectar
npm run supabase         # grava no Supabase (uma transação; falha não apaga dado bom)
npm run etl:supabase     # coleta na API do MS/IBGE e já envia
```

Com `DATABASE_URL` definida, o back-end passa a ler do Supabase (`origemDados: "postgres"` em `/api/saude`).

### Com PostgreSQL comum

```bash
createdb healthdata
psql -d healthdata -f backend/db/schema.sql
psql -d healthdata -f backend/db/seed.sql
cd backend && DATABASE_URL="postgresql://usuario:senha@localhost:5432/healthdata" PGSSL=disable npm run dev
```

### Testes

```bash
cd backend
npm run teste                                              # contra http://localhost:4000
BASE=https://SEU-BACKEND.onrender.com npm run teste        # back-end no Render
BASE=https://healthdata-brasil.vercel.app npm run teste    # front em produção (via proxy)
npm run typecheck                                          # checagem de tipos do back-end
```

O script `backend/scripts/testes.mjs` cobre 22 verificações: contrato das rotas, proveniência, ausência de
credenciais na resposta, allowlist anti-SSRF, 404 territorial e cabeçalho do CSV.

### Regenerar os dados oficiais

```bash
cd backend && node scripts/etl.mjs   # ~50 s; reescreve data/snapshot/*.json e db/seed.sql
```

## Segurança e LGPD

- Nenhum microdado é publicado: o pipeline agrega por UF e mês antes de responder.
- Células com menos de 5 registros na amostra são **suprimidas** (taxa não é exibida).
- Credenciais apenas em variáveis de servidor; o cliente nunca recebe chave ou token.
- A rota de validação usa **allowlist** de recursos, timeout de 25 s, retry único e não devolve o corpo bruto da fonte.
- Sem cookies de analytics, pixels de terceiros ou perfil de navegação.

## Deploy

**1. Banco (Supabase)** — aplique `backend/db/schema.sql` e envie os dados (`npm run supabase`, dentro de `backend/`).

**2. Back-end (Render)** — *New → Web Service* (ou *Blueprint*, que lê o `render.yaml`):

| Campo | Valor |
| --- | --- |
| Root Directory | `backend` |
| Build Command | `npm install --include=dev && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/api/saude` |
| Variáveis | `DATABASE_URL` (*Session pooler* do Supabase), `NODE_VERSION=20`, `CORS_ORIGINS` (opcional) |

**3. Front (Vercel)** — mantenha o projeto conectado ao repositório (Root Directory: raiz) e defina
`API_URL=https://SEU-BACKEND.onrender.com` (sem barra final). Faça um novo deploy depois de definir a variável,
porque o *rewrite* é fixado no build.

No plano gratuito do Render o serviço dorme após ~15 min sem acesso e a primeira requisição leva cerca de 1 minuto.
Um monitor externo chamando `/api/saude` a cada 10 minutos evita isso.

## Licença e créditos

Dados: Ministério da Saúde (Dados Abertos) e IBGE. Código do projeto: uso educacional.

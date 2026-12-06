/*
  type: software (site-kind software, page-type software)
  deal: hero centred, nav-mega, close close-type, footer footer-statement, rhythm dark-band,
        buttons arrow, mark initial (H), lit ground sage, palette card-pastels, type urbanist
        (Urbanist + DM Mono, auto-hospedadas), radius soft
  effect: fluted-glass na janela do hero; card grounds: silk-folds (#recursos)
  CSS grounds: bg-band (#proveniencia), bg-dots (#perguntas)
  moments: word-highlight (#proveniencia), line-carries-colour (#fontes, a faixa escura)

  A página inteira é HTML montado no servidor e entregue por dangerouslySetInnerHTML em
  header/main/footer: os scripts do kit (public/assets) mexem no DOM depois da carga e o React
  não tenta reconciliar esses nós.
*/
import geoJson from "@/public/geo/ufs.json";
import {
  anoReferencia,
  coberturaGlobal,
  dadosAgravo,
  getBase,
  linhasIndicadores,
  perfilAgregado,
  resumoNacional,
  serieMensal,
} from "@/lib/data";
import { compacto, dataCurta, int, mesLabel, pct, taxa } from "@/lib/format";
import { corSequencial, criarProjecao, pathDeFeature, type GeoFeature } from "@/lib/geo";
import type { LinhaIndicador } from "@/lib/types";

const esc = (s: string | number) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const SETA =
  '<svg class="m-arrow" viewBox="0 0 12 12" aria-hidden="true"><path class="m-arrow__stem" d="M1 6h8"/><path class="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5"/></svg>';
const CHEV =
  '<svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const TIQUE =
  '<span class="ui-check__box"><svg viewBox="0 0 16 16"><path d="m4.5 8.2 2.3 2.3 4.7-5"/></svg></span>';

/* ------------------------------------------------------------------ mapa desenhado no servidor */
const FEATURES = (geoJson as { features: GeoFeature[] }).features;
const PROJ = criarProjecao(FEATURES);
const PATHS = FEATURES.map((f) => ({ codigo: f.properties.codarea, d: pathDeFeature(f, PROJ, 3) }));

function mapaSvg(linhas: LinhaIndicador[], destaque: string | null, classe: string) {
  const porCodigo = new Map(linhas.map((l) => [l.ufCodigo, l]));
  const max = Math.max(...linhas.map((l) => (l.suprimido ? 0 : l.taxaPor100Mil ?? 0)), 1);
  const estados = PATHS.map((p) => {
    const l = porCodigo.get(p.codigo);
    const fill = l && !l.suprimido ? corSequencial((l.taxaPor100Mil ?? 0) / max) : "#e9edf4";
    return `<path d="${p.d}" fill="${fill}"/>`;
  }).join("");
  const sel = destaque ? PATHS.find((p) => p.codigo === destaque) : null;
  const contorno = sel ? `<path class="map-sel" d="${sel.d}"/>` : "";
  return `<svg class="${classe}" viewBox="0 0 720 720" aria-hidden="true"><g class="map-ufs">${estados}</g>${contorno}</svg>`;
}

/* ------------------------------------------------------------------ barras (série mensal) */
function barras(valores: number[], largura = 400, altura = 120) {
  const n = valores.length;
  const gap = 8;
  const w = (largura - gap * (n - 1)) / n;
  const max = Math.max(...valores, 1);
  return valores
    .map((v, i) => {
      const h = Math.max(2, (v / max) * (altura - 16));
      return `<rect rx="3" x="${(i * (w + gap)).toFixed(2)}" y="${(altura - h).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}"/>`;
    })
    .join("");
}

/**
 * Os dados vêm do back-end (Render) a cada requisição, e o back-end mantém a base em cache por 60 s.
 * Dinâmica de propósito: o build na Vercel não depende de o Render estar de pé.
 * maxDuration cobre o "acordar" do plano gratuito do Render (~50 s).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/* eslint-disable @next/next/no-sync-scripts -- scripts type=module do kit: são adiados por natureza, não síncronos */
export default async function Home() {
  const base = await getBase();
  const ano = anoReferencia(base);
  const linhas = linhasIndicadores(base, { ano });
  const resumo = resumoNacional(base, ano);
  const resumoAnterior = resumoNacional(base, ano - 1);
  const cobertura = coberturaGlobal(base);
  const meta = base.meta.metodologia;
  const coletaSrag = dataCurta(base.meta.coletas?.[0]?.finalizadoEm ?? base.meta.geradoEm);
  const dengue = dadosAgravo(base, "dengue");
  const zika = dadosAgravo(base, "zika");
  const febre = dadosAgravo(base, "febreamarela");
  const dataZika = dataCurta(zika.coleta?.finalizadoEm ?? zika.geradoEm);
  const ufsDengue = linhasIndicadores(base, { ano: anoReferencia(base, "dengue"), agravo: "dengue" });
  const ufsZika = linhasIndicadores(base, { ano: anoReferencia(base, "zika"), agravo: "zika" });
  const ufsFebre = linhasIndicadores(base, { ano: anoReferencia(base, "febreamarela"), agravo: "febreamarela" });

  const topo = linhas[0];
  const aberta = linhas[1] ?? linhas[0];
  const serieCompleta = serieMensal(base, "BR");
  const serieBR = serieCompleta.slice(-14);
  // os mesmos 14 meses um ano antes: o "período anterior" do card de taxa
  const porMes = new Map(serieCompleta.map((d) => [d.mes, d.valor]));
  const anoAntes = (ym: string) => `${Number(ym.slice(0, 4)) - 1}${ym.slice(4)}`;
  const valoresAntes = serieBR.map((d) => porMes.get(anoAntes(d.mes)) ?? 0);
  const serieUF = serieMensal(base, aberta.ufSigla).slice(-24);
  const faixas = perfilAgregado(base, "faixaEtaria", aberta.ufSigla).slice(0, 5);
  const totalFaixas = faixas.reduce((s, f) => s + f.contagem, 0) || 1;

  /* ================================================================ NAV */
  const nav = `
  <div class="wrap nav__bar">
    <a class="skip-link" href="#top">Pular para o conteúdo</a>
    <a class="nav__logo" href="#top"><img class="mark-logo" src="/logo-mark.png" alt="" width="34" height="34">HealthData Brasil</a>
    <nav class="nav__links" aria-label="Principal">
      <div class="nav__item">
        <a class="nav__link" href="#painel">Painel ${CHEV}</a>
        <div class="nav__menu">
          <div class="wrap grid">
            <div class="menu-col span-3">
              <p class="t-label">Explorar</p>
              <a href="/dashboard">Dashboard<span>Ranking, série mensal e CSV</span></a>
              <a href="/mapa">Mapa<span>As 27 UFs por doença</span></a>
            </div>
            <div class="menu-col span-3">
              <p class="t-label">Entender</p>
              <a href="/integracoes">Integrações<span>O estado de cada fonte</span></a>
              <a href="/metodologia">Metodologia<span>Fórmulas, limites e LGPD</span></a>
            </div>
            <a class="menu-card span-3 start-10" href="/mapa?agravo=zika">
              <div class="panel menu-map">${mapaSvg(ufsZika, null, "menu-map__svg")}</div>
              <span class="t-card">Zika no mapa</span>
              <span class="t-small muted">Coleta de ${esc(dataZika)}</span>
            </a>
          </div>
        </div>
      </div>
      <div class="nav__item"><a class="nav__link" href="#recursos">Recursos</a></div>
      <div class="nav__item"><a class="nav__link" href="#api">API</a></div>
      <div class="nav__item"><a class="nav__link" href="#fontes">Fontes</a></div>
      <div class="nav__item"><a class="nav__link" href="#perguntas">Perguntas</a></div>
    </nav>
    <div class="nav__actions">
      <a class="btn btn--primary" href="/dashboard">Abrir o painel</a>
    </div>
    <button class="nav__toggle" type="button" aria-expanded="false" aria-label="Menu">
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 5h14M2 13h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
    </button>
  </div>`;

  /* ================================================================ HERO */
  const linhasHero = linhas
    .slice(0, 5)
    .map(
      (l, i) => `
            <div class="hw__row${i === 0 ? " is-on" : ""}"><i>${esc(l.ufSigla)}</i><b>${esc(l.ufNome)}</b><time>${esc(taxa(l.taxaPor100Mil))}</time><span>${esc(int(l.notificacoesEstimadas))} notificações estimadas</span></div>`,
    )
    .join("");

  const hero = `
  <section class="hero hero--centred" data-enter aria-labelledby="hero-h">
    <div class="wrap"><div class="hero-text">
      <div class="hero__c">
        <a class="pill" href="/mapa?agravo=zika"><span>Zika e febre amarela entraram em ${esc(dataZika)}</span><span class="muted">Ver no mapa</span></a>
        <h1 id="hero-h">Dados de vigilância em saúde por UF</h1>
        <p class="hero__lead">Taxas de SRAG, dengue, Zika e febre amarela por 100 mil habitantes nas 27 UFs, com dados do Ministério da Saúde, do InfoDengue e do IBGE.</p>
        <div class="btn-row"><a class="btn btn--primary" href="/dashboard">Abrir o painel${SETA}</a><a class="btn btn--secondary" href="/mapa">Ver o mapa</a></div>
      </div>
      <div class="hero__window" data-fx="fluted-glass" data-fx-seed="7" role="img" aria-label="O mapa do painel: taxa de SRAG por 100 mil habitantes em ${ano} nas 27 UFs, com ${esc(topo.ufNome)} em destaque">
        <div class="ly-piece hw" aria-hidden="true">
          <div class="hw__bar"><span class="hw__dots"><i></i><i></i><i></i></span><span><b>Mapa</b> · SRAG · ${ano} · taxa por 100 mil</span><span class="sp"></span><span class="hw__src">MS Dados Abertos · IBGE</span></div>
          <div class="hw__body">
            <div class="hw__list">
              <div class="hw__q">Buscar UF</div>${linhasHero}
            </div>
            <div class="hw__map">
              ${mapaSvg(linhas, topo.ufCodigo, "hw__svg")}
              <div class="hw__card" data-ly-steps="900">
                <p class="hw__uf">${esc(topo.ufNome)} <span>${esc(topo.regiao ?? "")}</span></p>
                <p class="hw__kpi" data-step><span>Taxa por 100 mil</span><b>${esc(taxa(topo.taxaPor100Mil))}</b></p>
                <p class="hw__kpi" data-step><span>Letalidade na amostra</span><b>${esc(pct(topo.letalidadePct, 1))}</b></p>
                <p class="hw__note" data-step>Amostra de ${esc(pct(cobertura, 2))} · população IBGE ${esc(topo.populacaoAno ?? ano)}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div></div>
  </section>`;

  /* ================================================================ APP-FRAME (#painel) */
  const tons = ["1", "2", "3", "4", "5"];
  const linhasLista = linhas
    .slice(0, 12)
    .map(
      (l, i) => `
          <li class="ui-win__row${l.ufSigla === aberta.ufSigla ? " is-sel" : ""}" data-row><span class="ui-avatar" data-tone="${tons[i % 5]}">${esc(l.ufSigla)}</span><span class="ui-win__who">${esc(l.ufNome)}</span><span class="ui-win__sub">${esc(taxa(l.taxaPor100Mil))} por 100 mil · ${esc(int(l.notificacoesEstimadas))} notificações</span><span class="ui-win__st${l.suprimido ? "" : " is-done"}" data-st>${l.suprimido ? "Suprimida" : "Publicada"}</span><span class="ui-win__age">${esc(l.regiao ?? "")}</span></li>`,
    )
    .join("");

  const lista = `
      <div class="ui ui-panel ui-win" data-ui="window" data-ui-still data-open="Em coleta" data-work="Coletando" data-done="Publicada">
        <div class="ui-win__bar">
          <span class="ui-dots" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="ui-win__crumb">Painel <i>/</i> <b>SRAG ${ano}</b></span>
          <span class="ui-spacer"></span>
          <span class="ui-win__search" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg><span class="ui-win__ph">UF</span><span class="ui-kbd">/</span></span>
        </div>
        <div class="ui-win__body">
          <nav class="ui-win__side" aria-hidden="true">
            <span class="ui-win__nav is-on"><span class="ui-win__hash">#</span>SRAG<em>${linhas.length}</em></span>
            <span class="ui-win__nav"><span class="ui-win__hash">#</span>Dengue<em>${ufsDengue.length}</em></span>
            <span class="ui-win__nav"><span class="ui-win__hash">#</span>Zika<em>${ufsZika.length}</em></span>
            <span class="ui-win__nav"><span class="ui-win__hash">#</span>Febre amarela<em>${ufsFebre.length}</em></span>
            <span class="ui-win__label">Ano</span>
            <span class="ui-win__nav is-on">${ano}</span>
            <span class="ui-win__nav">${ano - 1}</span>
          </nav>
          <div class="ui-win__main">
            <div class="ui-win__cols" aria-hidden="true"><span>UF</span><span>Recorte</span><span>Estado</span><span>Região</span></div>
            <ul class="ui-win__rows">${linhasLista}
            </ul>
          </div>
        </div>
      </div>`;

  const valoresUF = serieUF.map((d) => d.valor);
  const barrasUF = barras(valoresUF, 560, 140);
  const ufd = `
      <div class="ufd">
        <div class="ufd__head">
          <div><p class="ufd__uf">${esc(aberta.ufNome)}</p><p class="ufd__meta">IBGE ${esc(aberta.ufCodigo ?? "")} · ${esc(aberta.regiao ?? "")} · população ${esc(compacto(aberta.populacao))} (${esc(aberta.populacaoAno ?? ano)})</p></div>
          <span class="ufd__chip">SRAG · ${ano}</span>
        </div>
        <div class="ufd__kpis">
          <div><span>Notificações estimadas</span><b>${esc(int(aberta.notificacoesEstimadas))}</b></div>
          <div><span>Taxa por 100 mil</span><b>${esc(taxa(aberta.taxaPor100Mil))}</b></div>
          <div><span>Letalidade na amostra</span><b>${esc(pct(aberta.letalidadePct, 1))}</b></div>
        </div>
        <div class="ufd__chart">
          <p class="ufd__label">Série mensal · ${esc(mesLabel(serieUF[0]?.mes ?? ""))} a ${esc(mesLabel(serieUF[serieUF.length - 1]?.mes ?? ""))}</p>
          <svg viewBox="0 0 560 140" preserveAspectRatio="none" aria-hidden="true"><g class="ufd__bars">${barrasUF}</g></svg>
        </div>
        <div class="ufd__perfil">
          <p class="ufd__label">Faixa etária na amostra</p>
          ${faixas
            .map(
              (f) =>
                `<div class="ufd__f"><span>${esc(f.categoria)}</span><i style="--k:${(f.contagem / totalFaixas).toFixed(3)}"></i><b>${esc(pct((f.contagem / totalFaixas) * 100, 1))}</b></div>`,
            )
            .join("")}
        </div>
        <div class="ufd__prov"><span>Fonte: MS Dados Abertos · SIVEP-Gripe · cobertura ${esc(pct(cobertura, 2))} · coleta ${esc(coletaSrag)}</span><span class="ufd__btn">Exportar CSV</span></div>
      </div>`;

  const painel = `
  <section class="section" id="painel" aria-labelledby="painel-h">
    <div class="wrap">
      <div class="grid">
        <h2 id="painel-h" class="span-5">Cada UF com a série, o perfil e a fonte</h2>
        <div class="span-6 start-7 stack-4">
          <p class="t-lead">Escolha a doença, o ano e a UF. O painel mostra a taxa, a letalidade, a série mensal e a faixa etária, e exporta o recorte em CSV.</p>
          <a class="link" href="/metodologia">Ler como a taxa é calculada</a>
        </div>
      </div>
      <div class="ui app fill" role="img" aria-label="O dashboard com as UFs ordenadas pela taxa de SRAG em ${ano} e ${esc(aberta.ufNome)} aberta: notificações, taxa, letalidade, série mensal e faixa etária" data-ui-pause-host>
        <div class="app__pane app__pane--list">${lista}</div>
        <div class="app__pane app__pane--open">${ufd}</div>
      </div>
    </div>
  </section>`;

  /* ================================================================ 2x2 (#recursos) */
  const valoresBR = serieBR.map((d) => d.valor);
  const taxaAtual = Math.round(resumo.taxaPor100Mil ?? 0);
  const taxaAntes = Math.round(resumoAnterior.taxaPor100Mil ?? 0);
  const delta = taxaAtual - taxaAntes;
  const stat = `
            <div class="ui ui-panel ui-stat" data-ui="stat" data-ui-opts='{"fill":true}' data-from="${taxaAntes}" data-to="${taxaAtual}" data-suffix="" data-values="${valoresBR.join(",")}" data-prev="${valoresAntes.join(",")}">
              <div class="ui-stat__head">
                <div class="ui-stat__top">
                  <span class="ui-stat__label">Taxa de SRAG por 100 mil, Brasil</span>
                  <span class="ui-stat__range">${ano}<svg class="ui-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5"/></svg></span>
                </div>
                <div class="ui-stat__line">
                  <span class="ui-stat__num" data-stat-num>${taxaAtual}</span>
                  <span class="ui-chip ui-chip--plain ui-stat__delta">${delta >= 0 ? "+" : "−"}${Math.abs(delta)}</span>
                  <span class="ui-stat__sub">em relação a ${ano - 1}</span>
                </div>
              </div>
              <div class="ui-stat__chart">
                <svg class="ui-stat__svg" viewBox="0 0 400 120" preserveAspectRatio="none" aria-hidden="true">
                  <path class="ui-stat__grid" d="M0 30.5H400M0 60.5H400M0 90.5H400"/>
                  <path class="ui-stat__cover" fill-rule="evenodd" d=""/>
                  <g class="ui-stat__bars">${barras(valoresBR)}</g>
                </svg>
                <div class="ui-stat__axis" aria-hidden="true"><span>${esc(mesLabel(serieBR[0]?.mes ?? ""))}</span><span>${esc(mesLabel(serieBR[7]?.mes ?? ""))}</span><span>${esc(mesLabel(serieBR[serieBR.length - 1]?.mes ?? ""))}</span></div>
              </div>
            </div>`;

  const testes = [
    "Contrato das 7 rotas da API",
    "Proveniência em toda resposta",
    "Nenhuma credencial na resposta",
    "Allowlist contra SSRF na validação",
    "404 para território inexistente",
    "Cabeçalho de proveniência no CSV",
  ];
  const checklist = `
            <div class="ui ui-panel ui-checks" data-ui="checklist">
              <div class="ui-checks__head">
                <div class="ui-title">npm run teste</div>
                <span class="ui-spacer"></span>
                <div class="ui-meta" data-checks-count>22 de 22</div>
              </div>
              <div class="ui-checks__bar"><i data-checks-bar style="--k:1"></i></div>
              <ul class="ui-checks__list">${testes
                .map((t) => `<li class="ui-check is-done">${TIQUE}<span class="ui-check__label">${esc(t)}</span></li>`)
                .join("")}</ul>
            </div>`;

  const ICO_OK = '<span class="ui-note__ico"><svg class="ui-icon" viewBox="0 0 16 16"><path d="m3.5 8.4 2.8 2.8 6.2-6.4"/></svg></span>';
  const notify = `
            <div class="ui ui-notify" data-ui="notify">
              <ul class="ui-notify__list" data-notify-list>
                <li class="ui-note">${ICO_OK}<span class="ui-note__text"><span class="ui-note__title">Dengue: amostra concluída<time>${esc(dataCurta(dengue.coleta?.finalizadoEm ?? dengue.geradoEm))}</time></span><span class="ui-note__body">${esc(int(dengue.metodologia?.registrosColetados ?? 0))} municípios do InfoDengue, de 2020 a 2026</span></span></li>
                <li class="ui-note">${ICO_OK}<span class="ui-note__text"><span class="ui-note__title">Zika: coleta concluída<time>27/11</time></span><span class="ui-note__body">${esc(int(zika.metodologia?.registrosColetados ?? 0))} registros, de 2019 a 2026</span></span></li>
                <li class="ui-note">${ICO_OK}<span class="ui-note__text"><span class="ui-note__title">Febre amarela: concluída<time>27/11</time></span><span class="ui-note__body">${esc(int(febre.metodologia?.registrosColetados ?? 0))} casos humanos, de 1994 a 2026</span></span></li>
                <li class="ui-note">${ICO_OK}<span class="ui-note__text"><span class="ui-note__title">SRAG: amostra concluída<time>26/11</time></span><span class="ui-note__body">${esc(int(meta.registrosColetados))} registros, 0 erros de página</span></span></li>
                <li class="ui-note">${ICO_OK}<span class="ui-note__text"><span class="ui-note__title">IBGE: população por UF<time>26/11</time></span><span class="ui-note__body">Estimativas anuais das 27 UFs</span></span></li>
              </ul>
            </div>`;

  const lanes = {
    layout: "lanes",
    alt: `A amostra de SRAG é lida uma página a cada ${meta.passo} e agregada por UF, por mês e por perfil.`,
    curve: "curve",
    input: { label: "SRAG", icon: "ui:database", meta: compacto(meta.universoFonte) },
    core: { label: `1 a cada ${meta.passo}`, icon: "ui:filter" },
    lanes: [
      { label: "UF", icon: "ui:map", meta: "27", done: true },
      { label: "Mês", icon: "ui:calendar", meta: `${serieCompleta.length}`, done: true },
      { label: "Perfil", icon: "ui:users", meta: "7", done: true },
    ],
  };

  const card = (titulo: string, texto: string, painelHtml: string) => `
          <article class="card card--row card--open m-nolift span-6">
            <h3>${esc(titulo)}</h3>
            <p>${esc(texto)}</p>
            ${painelHtml}
          </article>`;

  const recursos = `
  <section class="section g2" id="recursos" aria-labelledby="recursos-h">
    <div class="wrap">
      <div class="group">
        <div class="section-head">
          <h2 id="recursos-h">O que o painel faz com os dados abertos. <span class="muted">Estima, testa, avisa e agrega.</span></h2>
        </div>
        <div class="grid">${card(
          "Estima a taxa por 100 mil habitantes",
          "Divide as notificações estimadas pela população do IBGE do mesmo ano. Sem população compatível, a taxa fica em branco.",
          `<div class="panel" data-fx="silk-folds" data-fx-seed="21" data-fx-params='{"drift":0}' data-fx-palette='{"bg":"#cfe3f8","surface":"#e0eefb","ink":"#021a45","accent":"#0066bd"}'>
              <div class="stage stage--fade-b"><div class="at-rise fit to-edge" style="--fit-max:400px;--ax:max(24px, 50% - 200px);--ay:56px;--ay-sm:56px" data-ui-loop>${stat}
              </div></div>
            </div>`,
        )}${card(
          "Testa a API antes de cada entrega",
          "Um script confere 22 pontos contra o servidor local ou a produção: contratos, credenciais, SSRF e o CSV.",
          `<div class="panel" data-fx="silk-folds" data-fx-seed="34" data-fx-params='{"drift":0}' data-fx-palette='{"bg":"#b9d4f1","surface":"#d3e5f7","ink":"#021a45","accent":"#33a7fe","tone":1}'>
              <div class="stage stage--fade-b"><div class="at-rise fit" style="--fit-max:360px;--ax:max(24px, 50% - 180px);--ay:calc(100% - 220px);--ay-sm:calc(100% - 220px)">${checklist}
              </div></div>
            </div>`,
        )}
        </div>
      </div>
      <div class="grid">${card(
        "Avisa quando uma coleta falha",
        "Cada doença é coletada à parte. Se uma falhar na API do Ministério, ela aparece como falha, nunca como zero.",
        `<div class="panel" data-fx="silk-folds" data-fx-seed="47" data-fx-params='{"drift":0}' data-fx-palette='{"bg":"#f7e8b5","surface":"#fbf2d4","ink":"#2a2208","accent":"#e0a500"}'>
              <div class="stage stage--fade-b"><div class="at-rise fit" style="--fit-max:400px;--ax:max(24px, 50% - 200px);--ay:calc(100% - 340px);--ay-sm:56px">${notify}
              </div></div>
            </div>`,
      )}${card(
        "Agrega a amostra por UF, mês e perfil",
        `Lê ${meta.paginasSolicitadas} de ${int(meta.paginasTotais)} páginas e divide cada contagem pela fração lida, ${pct(meta.fracaoAmostral * 100, 2)}.`,
        `<div class="panel" data-fx="silk-folds" data-fx-seed="58" data-fx-params='{"drift":0}' data-fx-palette='{"bg":"#cfe3f8","surface":"#e0eefb","ink":"#021a45","accent":"#0066bd"}'>
              <div class="dg" data-diagram><script type="application/json">${JSON.stringify(lanes)}</script></div>
            </div>`,
      )}
      </div>
    </div>
  </section>`;

  /* ================================================================ STATEMENT (#proveniencia) */
  const proveniencia = `
  <section class="section statement bg-band" id="proveniencia" data-moment="word-highlight" aria-label="Proveniência">
    <div class="wrap">
      <p class="t-label">Proveniência</p>
      <p class="mo-wh__text">Cada número do painel sai com a fonte, o período, a cobertura da amostra e o ano da população usada. Quando a fonte não tem o dado, a tela mostra a lacuna, <strong>nunca um zero</strong>.</p>
    </div>
  </section>`;

  /* ================================================================ API (#api) */
  const ln = (n: number, html: string, extra = "") =>
    `<span class="ui-code__ln${extra.includes("is-mark") ? " is-mark" : ""}"${extra.includes("data-note") ? extra : ""} data-n="${n}">${html}</span>`;
  const codigo = `
            <div class="ui ui-panel ui-code" data-ui="code">
              <div class="ui-code__tabs">
                <span class="ui-code__tab is-on"><i class="ui-code__lang">GET</i>/api/indicadores</span>
                <span class="ui-spacer"></span>
                <span class="ui-chip ui-chip--plain ui-code__chip" data-code-chip>200</span>
              </div>
              <pre class="ui-code__pre"><code>${[
                ln(1, "{"),
                ln(2, `  <span class="k">"parametros"</span>: {`),
                ln(3, `    <span class="k">"ano"</span>: <span class="n">${ano}</span>,`),
                ln(4, `    <span class="k">"uf"</span>: <span class="f">"${esc(aberta.ufSigla)}"</span>,`),
                ln(5, `    <span class="k">"agravo"</span>: <span class="f">"srag"</span>`),
                ln(6, "  },"),
                ln(7, `  <span class="k">"ufSelecionada"</span>: {`),
                ln(8, `    <span class="k">"taxaPor100Mil"</span>: <span class="n">${aberta.taxaPor100Mil}</span>,`, "is-mark"),
                ln(9, `    <span class="k">"suprimido"</span>: <span class="n">false</span>`),
                ln(10, "  },"),
                ln(11, `  <span class="k">"proveniencia"</span>: {`, ' data-note="A fonte vem em toda resposta."'),
                ln(12, `    <span class="k">"fracaoAmostral"</span>: <span class="n">${meta.fracaoAmostral}</span>,`),
                ln(13, `    <span class="k">"registrosColetados"</span>: <span class="n">${meta.registrosColetados}</span>,`),
                ln(14, `    <span class="k">"origemDados"</span>: <span class="f">"${base.origem}"</span>`),
                ln(15, "  },"),
                ln(16, `  <span class="k">"serieMensal"</span>: [`),
                ...serieUF.slice(-4).map((d, i) =>
                  ln(17 + i, `    { <span class="k">"mes"</span>: <span class="f">"${d.mes}"</span> },`),
                ),
              ]
                .join("\n")}</code></pre>
              <div class="ui-code__hint" data-code-hint><span class="ui-dot"></span><span data-code-text>A taxa do JSON é a mesma da tela.</span></div>
            </div>`;

  const api = `
  <section class="section" id="api" aria-labelledby="api-h">
    <div class="wrap">
      <div class="grid">
        <div class="span-5 stack-5">
          <h2 id="api-h">Uma API REST com o contrato do painel</h2>
          <p class="t-lead">As páginas e a API chamam a mesma função no servidor, então o número do JSON é o número da tela. São sete rotas públicas, sem chave.</p>
          <ul class="api-facts">
            <li><code>GET /api/indicadores?agravo=&amp;ano=&amp;uf=</code></li>
            <li>CSV recusado com 409 para doença sem coleta</li>
            <li>Validação com allowlist e timeout de 25 s</li>
          </ul>
          <a class="link" href="/api/indicadores?agravo=srag&amp;ano=${ano}">Ver a resposta de /api/indicadores</a>
        </div>
        <div class="frame frame--split frame--lit span-6 start-7">
          <div class="stage stage--fade-br"><div class="at-rise to-edge" style="--w:520px;--ay:56px;--ay-sm:24px">${codigo}
          </div></div>
        </div>
      </div>
    </div>
  </section>`;

  /* ================================================================ FONTES (#fontes, faixa escura) */
  const fanin = {
    layout: "fanin",
    alt: "SRAG, Zika e febre amarela do Ministério da Saúde, a dengue do InfoDengue e a malha e a população do IBGE entram no PostgreSQL e saem no painel.",
    sources: [
      { label: "SRAG", icon: "ui:landmark", sub: "MS · SIVEP-Gripe" },
      { label: "Dengue", icon: "ui:landmark", sub: "InfoDengue" },
      { label: "Zika", icon: "ui:landmark", sub: "MS · SINAN" },
      { label: "Febre amarela", icon: "ui:landmark", sub: "MS · SINAN" },
      { label: "Localidades", icon: "ui:map", sub: "IBGE" },
      { label: "População", icon: "ui:users", sub: "IBGE" },
    ],
    target: { label: "PostgreSQL", icon: "postgres" },
    then: { label: "Painel", icon: "ui:chart-column", meta: "27 UFs" },
  };

  const fontes = `
  <section class="section ground-inverse" id="fontes" data-moment="line-carries-colour" data-moment-opts='{"from": "base"}' aria-labelledby="fontes-h">
    <div class="wrap">
      <div class="grid">
        <div class="span-5 stack-5">
          <h2 id="fontes-h">As fontes e o caminho até o painel</h2>
          <p class="t-lead">O coletor lê as APIs públicas, valida o schema e grava o agregado. Uma falha nunca apaga o snapshot bom anterior.</p>
          <ul class="rows">
            <li><span class="rows__name">API de Dados Abertos do MS</span><span class="rows__value">Aberta, sem chave</span></li>
            <li><span class="rows__name">APIs de localidades e população do IBGE</span><span class="rows__value">Aberta, sem chave</span></li>
            <li><span class="rows__name">e-SUS Notifica</span><span class="rows__value">Restrita, fora do portal</span></li>
          </ul>
          <a class="link" href="/integracoes">Ver o estado das fontes</a>
        </div>
        <div class="frame frame--split span-6 start-7">
          <div class="dg" data-diagram><script type="application/json">${JSON.stringify(fanin)}</script></div>
        </div>
      </div>
    </div>
  </section>`;

  /* ================================================================ FAQ (#perguntas) */
  const faq: [string, string][] = [
    [
      "Os números são oficiais?",
      "Não. São estimativas deste projeto a partir dos dados abertos do Ministério da Saúde. Não substituem boletins e não servem para decisão clínica.",
    ],
    [
      "O que quer dizer estimativa amostral?",
      `Para SRAG, o coletor lê ${meta.paginasSolicitadas} das ${int(meta.paginasTotais)} páginas da fonte. Cada contagem é dividida pela fração lida, ${pct(meta.fracaoAmostral * 100, 2)}.`,
    ],
    [
      "Algum dado pessoal passa pelo site?",
      "Não. O servidor agrega por UF e mês antes de responder, e células com menos de 5 registros na amostra não mostram taxa.",
    ],
    [
      "Posso baixar os dados?",
      "Sim. O painel exporta cada recorte em CSV, com a fonte, a definição de caso e a cobertura no cabeçalho.",
    ],
  ];

  const perguntas = `
  <section class="section bg-dots" id="perguntas" aria-labelledby="faq-h">
    <div class="wrap">
      <div class="grid grid--top">
        <div class="span-5 stack-4">
          <h2 id="faq-h">Perguntas</h2>
          <p class="t-lead">O que mais se pergunta sobre a origem e o alcance dos números.</p>
          <a class="link" href="/metodologia">Ler a metodologia completa</a>
        </div>
        <div class="faq span-6 start-7">${faq
          .map(([q, a]) => `<div class="faq__item"><h3>${esc(q)}</h3><p>${esc(a)}</p></div>`)
          .join("")}
        </div>
      </div>
    </div>
  </section>`;

  /* ================================================================ FOOTER.CLOSING */
  const equipe: [string, string][] = [
    ["Marcos Matheus Ribeiro Muniz", "Front-end"],
    ["Yuri Chaves Cabral", "Back-end"],
    ["Luis Gustavo Dantas Estrela", "Banco de dados"],
    ["Gabriel Matos Azevedo", "Documentação"],
  ];
  const rodape = `
  <div class="wrap">
    <div class="closing__cta close--type">
      <div class="section-head">
        <h2 id="close-h">Abra o painel e escolha uma UF</h2>
        <p class="t-small muted">Sem cadastro e sem chave. SRAG coletada em ${esc(coletaSrag)}.</p>
      </div>
      <a class="btn btn--primary btn--xl btn--wide" href="/dashboard">Abrir o painel${SETA}</a>
    </div>
    <div class="closing__links">
      <div class="grid">
        <div class="span-4 stack-4">
          <a class="nav__logo" href="#top"><img class="mark-logo" src="/logo-mark.png" alt="" width="34" height="34">HealthData Brasil</a>
          <p class="footer__lede">Portal educacional de vigilância em saúde do Projeto Integrador AV2. Não substitui boletins oficiais.</p>
        </div>
        <div class="span-2 footer__col"><h3>Painel</h3><ul><li><a href="/dashboard">Dashboard</a></li><li><a href="/mapa">Mapa</a></li><li><a href="/integracoes">Integrações</a></li><li><a href="/metodologia">Metodologia</a></li></ul></div>
        <div class="span-2 footer__col"><h3>Fontes</h3><ul><li><a href="https://apidadosabertos.saude.gov.br/v1/" rel="noreferrer">MS Dados Abertos</a></li><li><a href="https://info.dengue.mat.br/services/api/doc" rel="noreferrer">InfoDengue</a></li><li><a href="https://servicodados.ibge.gov.br/api/docs" rel="noreferrer">APIs do IBGE</a></li><li><a href="/api/fontes/status">Estado da API</a></li><li><a href="https://github.com/MarcosMatheus24/healthdata-brasil" rel="noreferrer">Código no GitHub</a></li></ul></div>
        <div class="span-4 footer__col"><h3>Equipe</h3><ul>${equipe
          .map(([n, p]) => `<li>${esc(n)} <span class="muted">· ${esc(p)}</span></li>`)
          .join("")}</ul></div>
      </div>
      <div class="footer__legal">
        <span>&copy; 2026 HealthData Brasil</span>
        <div class="socials"></div>
        <span class="credits">Malha territorial do IBGE. Nomes e logotipos de produtos são marcas de seus donos.</span>
      </div>
    </div>
  </div>`;

  return (
    <>
      <header className="nav" dangerouslySetInnerHTML={{ __html: nav }} />
      <main
        id="top"
        dangerouslySetInnerHTML={{ __html: hero + painel + recursos + proveniencia + api + fontes + perguntas }}
      />
      <footer
        className="footer closing footer--statement"
        id="contact"
        aria-labelledby="close-h"
        dangerouslySetInnerHTML={{ __html: rodape }}
      />
      <nav className="actionbar" aria-label="Ações rápidas" dangerouslySetInnerHTML={{ __html: '<a class="btn btn--primary" href="/dashboard">Abrir o painel</a>' }} />
      <script type="module" src="/assets/system.js" />
      <script type="module" src="/assets/motion/motion.js" />
      <script type="module" src="/assets/layout/layout.js" />
      <script type="module" src="/assets/diagrams/mount.js" />
    </>
  );
}


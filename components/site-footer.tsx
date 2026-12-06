import Link from "next/link";

/**
 * Rodapé das páginas internas: as mesmas colunas do rodapé da página inicial, sem a chamada
 * grande (que é da página inicial). Fundo claro e plano, uma linha fina em cima.
 */
const EQUIPE: [string, string][] = [
  ["Marcos Matheus Ribeiro Muniz", "Front-end"],
  ["Yuri Chaves Cabral", "Back-end"],
  ["Luis Gustavo Dantas Estrela", "Banco de dados"],
  ["Gabriel Matos Azevedo", "Documentação"],
];

export function SiteFooter() {
  return (
    <footer className="app-footer">
      <div className="wrap">
        <div className="grid">
          <div className="span-4 stack-4">
            <Link className="nav__logo" href="/">
              <img className="mark-logo" src="/logo-mark.png" alt="" width={34} height={34} aria-hidden="true" />
              HealthData Brasil
            </Link>
            <p className="footer__lede">
              Portal educacional de vigilância em saúde do Projeto Integrador AV2. Não substitui boletins oficiais
              e não serve para decisão clínica.
            </p>
          </div>
          <div className="span-2 footer__col">
            <h2>Painel</h2>
            <ul>
              <li><Link href="/dashboard">Dashboard</Link></li>
              <li><Link href="/mapa">Mapa</Link></li>
              <li><Link href="/integracoes">Integrações</Link></li>
              <li><Link href="/metodologia">Metodologia</Link></li>
            </ul>
          </div>
          <div className="span-2 footer__col">
            <h2>Fontes</h2>
            <ul>
              <li><a href="https://apidadosabertos.saude.gov.br/v1/" rel="noreferrer">MS Dados Abertos</a></li>
              <li><a href="https://info.dengue.mat.br/services/api/doc" rel="noreferrer">InfoDengue</a></li>
              <li><a href="https://servicodados.ibge.gov.br/api/docs" rel="noreferrer">APIs do IBGE</a></li>
              <li><a href="/api/fontes/status">Estado da API</a></li>
            </ul>
          </div>
          <div className="span-4 footer__col">
            <h2>Equipe</h2>
            <ul>
              {EQUIPE.map(([nome, papel]) => (
                <li key={nome}>
                  {nome} <span className="muted">· {papel}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="footer__legal">
          <span>
            © {new Date().getFullYear()} HealthData Brasil &nbsp;{" "}
            <a href="https://github.com/MarcosMatheus24/healthdata-brasil" rel="noreferrer">Código no GitHub</a>
          </span>
          <span className="credits">Malha territorial do IBGE. Nomes e logotipos de produtos são marcas de seus donos.</span>
        </div>
      </div>
    </footer>
  );
}

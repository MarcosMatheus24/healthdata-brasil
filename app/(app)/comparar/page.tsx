import type { Metadata } from "next";
import { buscarComparacao, getBase, statusAgravos } from "@/lib/data";
import { lerAgravo } from "@/lib/agravos";
import type { RespostaComparacao } from "@/lib/comparacao";
import { CompararClient } from "@/components/comparar-client";
import { Aviso, SectionLabel } from "@/components/ui";

/** Mesma regra do dashboard: dados do back-end a cada requisição (o back-end mantém cache de 60 s). */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const metadata: Metadata = {
  title: "Comparar recortes e períodos",
  description:
    "Compare Brasil, regiões, UFs e capitais, uma ou várias doenças, em até quatro períodos: casos, taxa por 100 mil habitantes e variação, com a fonte e a amostragem de cada número.",
};

export default async function CompararPage({
  searchParams,
}: {
  searchParams: Promise<{ agravo?: string; agravos?: string; recortes?: string; periodos?: string }>;
}) {
  const sp = await searchParams;
  const base = await getBase();
  const estados = statusAgravos(base).map((e) => ({ id: e.id, estado: e.estado }));
  const coletado = (a: string) => estados.find((e) => e.id === a)?.estado === "coletado";
  // ?agravos=dengue,zika (várias doenças) ou ?agravo=dengue; só entram as que têm coleta
  const pedidos = (sp.agravos ?? sp.agravo ?? "dengue").split(",").map((t) => lerAgravo(t.trim())).filter((a): a is NonNullable<typeof a> => Boolean(a));
  const agravos = [...new Set(pedidos)].filter(coletado);

  const qs = new URLSearchParams({ agravos: agravos.join(",") });
  if (sp.recortes) qs.set("recortes", sp.recortes);
  if (sp.periodos) qs.set("periodos", sp.periodos);

  let inicial: RespostaComparacao | null = null;
  let erro: string | null = null;
  try {
    inicial = agravos.length ? await buscarComparacao(qs) : null;
  } catch (e) {
    erro = e instanceof Error ? e.message : "Falha ao consultar o back-end.";
  }

  return (
    <>
      <header className="page-head border-b border-line">
        <div className="wrap py-14 lg:py-20">
          <SectionLabel numero="03">Comparação</SectionLabel>
          <h1 className="mt-5 max-w-[24ch] text-[clamp(2.2rem,4.4vw,3.8rem)] leading-[0.98]">Comparar recortes e períodos</h1>
          <p className="mt-5 max-w-2xl text-[1rem] leading-relaxed text-ink-soft">
            Coloque lado a lado Brasil, regiões, UFs e capitais, em até quatro períodos. A taxa usa a população de cada mês e as
            variações são calculadas por mês, então dá para comparar um semestre com um ano inteiro.
          </p>
        </div>
      </header>
      {erro && (
        <div className="wrap pt-8">
          <Aviso>{erro}</Aviso>
        </div>
      )}
      <CompararClient
        key={agravos.join(",")}
        inicial={inicial}
        estados={estados}
        recortesIniciais={inicial?.linhas.map((l) => l.id) ?? (sp.recortes ? sp.recortes.split(",") : ["BR"])}
        periodosIniciais={inicial?.periodos.map((p) => ({ inicio: p.inicio, fim: p.fim })) ?? [{ inicio: "2024-01", fim: "2024-12" }]}
      />
    </>
  );
}

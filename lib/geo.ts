/**
 * Projeção e rampa de cor do mapa das UFs, compartilhadas entre o mapa
 * interativo (components/mapa-brasil.tsx) e o mapa desenhado no servidor
 * na página inicial. Sem dependências de Node nem de React.
 */

export type GeoFeature = {
  properties: { codarea: string };
  geometry: { type: string; coordinates: number[][][] | number[][][][] };
};

/** Projeção de Mercator normalizada para o bounding box do Brasil. */
export function criarProjecao(features: GeoFeature[], W = 720, H = 720, pad = 16) {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  // Mercator em "graus equivalentes": sem essa conversão, o eixo y fica em
  // radianos (~0,7) e a escala calculada a partir da longitude (~41°) achata o mapa.
  const merc = (lat: number) =>
    (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;

  for (const f of features) {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys as number[][][][]) {
      for (const ring of poly) {
        for (const [lon, lat] of ring) {
          if (lon < minLon) minLon = lon;
          if (lon > maxLon) maxLon = lon;
          const y = merc(lat);
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  const scale = Math.min((W - pad * 2) / (maxLon - minLon), (H - pad * 2) / (maxY - minY));
  const offX = (W - (maxLon - minLon) * scale) / 2;
  const offY = (H - (maxY - minY) * scale) / 2;

  return (lon: number, lat: number): [number, number] => [
    offX + (lon - minLon) * scale,
    H - (offY + (merc(lat) - minY) * scale),
  ];
}

/**
 * Caminho SVG de uma UF. Com `tolerancia` > 0, pontos a menos dessa distância do
 * último ponto mantido são descartados e as coordenadas viram inteiros: serve para
 * mapas pequenos desenhados no servidor, onde o detalhe fino não aparece.
 */
export function pathDeFeature(
  f: GeoFeature,
  proj: (lon: number, lat: number) => [number, number],
  tolerancia = 0,
) {
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  const partes: string[] = [];
  const fmt = (n: number) => (tolerancia > 0 ? String(Math.round(n)) : n.toFixed(1));
  for (const poly of polys as number[][][][]) {
    for (const ring of poly) {
      let ultimo = null as [number, number] | null;
      let pontos = 0;
      const trecho: string[] = [];
      ring.forEach(([lon, lat], i) => {
        const [x, y] = proj(lon, lat);
        const fim = i === ring.length - 1;
        if (tolerancia > 0 && ultimo && !fim && Math.hypot(x - ultimo[0], y - ultimo[1]) < tolerancia) return;
        trecho.push(`${pontos === 0 ? "M" : "L"}${fmt(x)},${fmt(y)}`);
        ultimo = [x, y];
        pontos++;
      });
      // ilhas menores que a tolerância somem do mapa pequeno
      if (tolerancia > 0 && pontos < 4) continue;
      partes.push(trecho.join(""), "Z");
    }
  }
  return partes.join("");
}

/**
 * Rampa sequencial de um só matiz (névoa → cobalto da marca). t de 0 a 1.
 * Descreve intensidade, nunca "risco": não há vermelho nem semáforo.
 */
const PARADAS: [number, number, number][] = [
  [232, 236, 246],
  [201, 211, 245],
  [152, 172, 241],
  [98, 126, 236],
  [50, 82, 216],
  [22, 42, 148],
];

export function corSequencial(t: number) {
  const v = Math.min(1, Math.max(0, t));
  const pos = v * (PARADAS.length - 1);
  const i = Math.floor(pos);
  const f = pos - i;
  const a = PARADAS[i];
  const b = PARADAS[Math.min(PARADAS.length - 1, i + 1)];
  const rgb = a.map((c, k) => Math.round(c + (b[k] - c) * f));
  return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
}

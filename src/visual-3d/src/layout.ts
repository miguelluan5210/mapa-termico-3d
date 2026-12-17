"use strict";

// Layout fisico da planta: galpoes (salas), posicao de cada forno e contexto (fundicao etc.)
// O layout vem da medida [Mapa Layout JSON] (tabela Mapa_Salas do modelo). Tudo em metros no plano
// da planta: x = leste, y = norte. Angulo do galpao: direcao do eixo, em graus (0 = leste, 90 = norte).

export type TipoForno = "pf" | "sod";

export interface Predio {
    id: number;
    sala: string;          // ex.: S06
    predio: string;        // ex.: A / B / ""
    nome: string;          // ex.: S06 A
    contexto: boolean;     // true = fundicao etc. (sem fornos)
    baixo?: boolean;       // contexto mais baixo (Tipo "Contexto baixo")
    tipo: TipoForno;
    ini: number;
    fim: number;
    x: number;             // ponto de inicio do eixo (meio da largura)
    y: number;
    ang: number;           // graus
    largura: number;       // largura do galpao
    passo: number;         // distancia entre fornos na fileira
    corredor: number;      // corredor central entre as fileiras
    fornoLarg: number;     // largura do forno (atravessa o galpao)
    fornoComp: number;     // comprimento do forno (ao longo do galpao)
    margem: number;        // folga nas pontas do galpao
    grupo?: number;        // fornos por bloco entre passagens (0 = sem passagem)
    vao?: number;          // largura da passagem transversal entre blocos, como ela e desenhada (m)
    vaoCadastro?: number;  // largura que ta na tabela: e a que vale pra medir vizinhanca
    entradas?: number[];   // depois de quais blocos entra veiculo (1 = depois do primeiro)
    cota?: number;         // altura do chao do predio (contexto em cima de morro); 0 = plataforma
    comp: number;          // comprimento total do galpao
    numeracao: "U" | "Z" | "C";   // C = por centena: fileira 1 = ini.., fileira 2 = ini+100.. (as duas no mesmo sentido)
    nLinha: number;        // fornos por fileira
    ordem: number;
    // eixo e normal (calculados)
    ux: number; uy: number; nx: number; ny: number;
}

export interface Planta {
    predios: Predio[];
    periodo: string;
    zonas: string[];       // ordem das zonas da carcaca (Zonas_Carcaca[Ordem])
    fonte: "layout" | "posicao";
}

export interface Posicao {
    predio: Predio;
    linha: 0 | 1;          // 0 = fileira da esquerda do eixo, 1 = direita
    pos: number;           // indice ao longo da fileira (0 = inicio do galpao)
    x: number;             // onde o forno e desenhado
    y: number;
    xc: number;            // posicao pelo cadastro, usada na conta de vizinhanca
    yc: number;
}

// afasto um pouco os galpoes vizinhos, que sao desenhados mais largos que o real (metros, leste e norte)
const AFASTA: Record<string, [number, number]> = {
    "S03": [-3.87, -15.52], "S04": [3.87, 15.52], "S05 A": [-7.76, 1.94], "S05 B": [7.76, -1.94],
    "S06 A": [-7.76, 1.94], "S06 B": [7.76, -1.94], "S07 A": [-7.76, 1.94], "S07 B": [7.76, -1.94]
};
const VAO_DESENHO = 16;    // passagem desenhada com pelo menos 16 m, pra caber veiculo

// entradas de veiculo: perto de cada ponta (sobrando 5 fornos ou mais) e no meio
function entradasDe(nLinha: number, grupo: number): number[] {
    if (!grupo || nLinha < 2 * grupo) return [];
    const ultima = Math.floor((nLinha - 5) / grupo);
    return [...new Set([1, Math.round((1 + ultima) / 2), ultima])];
}

const num = (v: unknown, padrao: number): number => {
    const n = typeof v === "number" ? v : Number(v);
    return isFinite(n) ? n : padrao;
};

function tipoDe(txt: string): { contexto: boolean; tipo: TipoForno } {
    const t = (txt || "").toLowerCase();
    if (t.indexOf("contexto") >= 0 || t === "ctx") return { contexto: true, tipo: "sod" };
    if (/tipo b/.test(t)) return { contexto: false, tipo: "pf" };
    return { contexto: false, tipo: "sod" };
}

export function completarPredio(p: Omit<Predio, "nLinha" | "ux" | "uy" | "nx" | "ny" | "comp"> & { comp?: number }): Predio {
    const a = p.ang * Math.PI / 180;
    const ux = Math.cos(a), uy = Math.sin(a);
    // normal a esquerda do eixo
    const nx = -uy, ny = ux;
    const n = p.contexto ? 0 : Math.max(0, p.fim - p.ini + 1);
    // C: Forno_Fim e o ultimo da 2a fileira (ini+100 ..), entao fornos por fileira = fim - (ini + 100) + 1
    const nLinha = p.numeracao === "C"
        ? (p.fim >= p.ini + 100 ? Math.max(1, p.fim - (p.ini + 100) + 1) : Math.max(1, p.fim - p.ini + 1))
        : Math.ceil(n / 2);
    const nVaos = p.grupo && p.grupo > 0 ? Math.floor(Math.max(0, nLinha - 1) / p.grupo) : 0;
    const compCalc = p.contexto ? 0 : 2 * p.margem + Math.max(0, nLinha - 1) * p.passo + p.fornoComp + nVaos * (p.vao || 0);
    const comp = Math.max(p.comp || 0, compCalc, 1);
    return { ...p, nLinha, comp, ux, uy, nx, ny, entradas: p.contexto ? [] : entradasDe(nLinha, p.grupo || 0) } as Predio;
}

// JSON compacto montado no DAX (inteiros em cm e angulo em decimos de grau, pra nao depender do separador decimal)
export function lerPlanta(txt: string): Planta | null {
    if (!txt) return null;
    let j: any;
    try { j = JSON.parse(txt); } catch { return null; }
    if (!j || !Array.isArray(j.b)) return null;
    const predios: Predio[] = [];
    j.b.forEach((b: any, i: number) => {
        const tp = tipoDe(String(b.t ?? ""));
        const sala = String(b.s ?? "").trim();
        const pr = String(b.pr ?? "").trim();
        const ini = Math.round(num(b.i, 0));
        const fim = Math.round(num(b.f, 0));
        if (!tp.contexto && (fim < ini || ini <= 0)) return;
        const [ax, ay] = AFASTA[pr ? `${sala} ${pr}` : sala] || [0, 0];
        // a S01 e so referencia: cresce junto com as vizinhas
        const extra = sala === "S01" ? 70 : 0;
        const baixo = tp.contexto && /baixo/i.test(String(b.t ?? ""));
        predios.push(completarPredio({
            id: predios.length,
            sala,
            predio: pr,
            nome: pr ? `${sala} ${pr}` : sala,
            contexto: tp.contexto,
            baixo,
            tipo: tp.tipo,
            ini, fim,
            x: num(b.x, 0) / 100 + ax,
            y: num(b.y, 0) / 100 + ay,
            ang: num(b.a, 900) / 10,
            largura: Math.max(1, num(b.lg, 2540) / 100),
            passo: Math.max(0.5, num(b.ps, 752) / 100),
            corredor: Math.max(0, num(b.cr, 800) / 100),
            fornoLarg: Math.max(0.5, num(b.fl, 700) / 100),
            fornoComp: Math.max(0.5, num(b.fc, 648) / 100),
            margem: Math.max(0, num(b.mg, 1500) / 100),
            grupo: Math.max(0, Math.round(num(b.vg, 10))),
            vao: num(b.vv, 600) > 0 ? Math.max(VAO_DESENHO, num(b.vv, 600) / 100) : 0,
            vaoCadastro: Math.max(0, num(b.vv, 600) / 100),
            cota: tp.contexto ? num(b.co, 0) / 100 : 0,
            comp: Math.max(0, num(b.cp, 0) / 100 + extra),
            numeracao: ((): "U" | "Z" | "C" => { const u = String(b.nu ?? "U").toUpperCase(); return u === "Z" ? "Z" : u === "C" ? "C" : "U"; })(),
            ordem: i
        }));
    });
    if (!predios.length) return null;
    const zonas = typeof j.z === "string" && j.z ? String(j.z).split(",").map((s: string) => s.trim()) : [];
    return { predios, periodo: String(j.per ?? ""), zonas, fonte: "layout" };
}

// distancia do inicio do galpao ate o centro do forno na posicao "pos" (conta as passagens a cada "grupo" fornos;
// as 2 fileiras usam a mesma conta, entao as passagens ficam alinhadas e as fileiras sempre paralelas)
export function sForno(p: Predio, pos: number): number {
    const vaos = p.grupo && p.grupo > 0 ? Math.floor(pos / p.grupo) * (p.vao || 0) : 0;
    return p.margem + p.fornoComp / 2 + pos * p.passo + vaos;
}

// meio da passagem que vem depois do bloco k
export function centroEntrada(p: Predio, k: number): number {
    return (sForno(p, k * p.grupo - 1) + sForno(p, k * p.grupo)) / 2;
}

// posicao (fracionaria) a partir da distancia s ao longo do galpao (inverso do sForno, pra faixa da sala)
export function posDeS(p: Predio, s: number): number {
    let lo = 0, hi = Math.max(0, p.nLinha - 1);
    if (s <= sForno(p, 0)) return 0;
    if (s >= sForno(p, hi)) return hi;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (sForno(p, m) <= s) lo = m; else hi = m; }
    return lo + (s - sForno(p, lo)) / Math.max(0.01, sForno(p, hi) - sForno(p, lo));
}

// posicao do forno pelo numero: fileira 0 sobe do inicio ao fim, fileira 1 volta (U) ou sobe de novo (Z)
export function posicionar(p: Predio, forno: number): Posicao | null {
    if (p.contexto || forno < p.ini || forno > p.fim) return null;
    const k = forno - p.ini;
    const n = p.fim - p.ini + 1;
    let linha: 0 | 1, pos: number;
    if (p.numeracao === "C") {
        // por centena: 1101..1117 na fileira 1 e 1201..1217 na fileira 2, lado a lado (1101 do lado do 1201)
        if (forno < p.ini + 100) { linha = 0; pos = forno - p.ini; }
        else { linha = 1; pos = forno - (p.ini + 100); }
    } else if (k < p.nLinha) { linha = 0; pos = k; }
    else { linha = 1; pos = p.numeracao === "Z" ? k - p.nLinha : n - 1 - k; }
    if (pos < 0 || pos >= p.nLinha) return null;
    const s = sForno(p, pos);
    const sc = sForno({ ...p, vao: p.vaoCadastro ?? p.vao }, pos);
    const off = (p.corredor / 2 + p.fornoLarg / 2) * (linha === 0 ? 1 : -1);
    return {
        predio: p, linha, pos,
        x: p.x + s * p.ux + off * p.nx,
        y: p.y + s * p.uy + off * p.ny,
        xc: p.x + sc * p.ux + off * p.nx,
        yc: p.y + sc * p.uy + off * p.ny
    };
}

// ponto ao longo do eixo (s) e atravessado (t) -> plano da planta
export function pontoPredio(p: Predio, s: number, t: number): { x: number; y: number } {
    return { x: p.x + s * p.ux + t * p.nx, y: p.y + s * p.uy + t * p.ny };
}

export function cantosPredio(p: Predio, folga = 0): { x: number; y: number }[] {
    const lw = p.largura / 2 + folga;
    return [
        pontoPredio(p, -folga, lw), pontoPredio(p, p.comp + folga, lw),
        pontoPredio(p, p.comp + folga, -lw), pontoPredio(p, -folga, -lw)
    ];
}

// layout reserva (sem JSON): cada forno ja vem com X/Y. Monta um "galpao" por sala com a caixa envolvente
export function plantaPorPosicao(
    itens: { sala: string; x: number; y: number; tipo: TipoForno; num: number }[],
    larg: number, comp: number
): { planta: Planta; posicoes: Map<number, Posicao> } {
    const grupos = new Map<string, typeof itens>();
    for (const it of itens) {
        const g = it.sala || "Mapa";
        if (!grupos.has(g)) grupos.set(g, []);
        grupos.get(g).push(it);
    }
    const predios: Predio[] = [];
    const posicoes = new Map<number, Posicao>();
    let ordem = 0;
    grupos.forEach((lista, sala) => {
        const xs = lista.map(i => i.x), ys = lista.map(i => i.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        const margem = Math.max(comp, 4);
        const largura = (maxX - minX) + larg + 2 * margem;
        const p = completarPredio({
            id: predios.length, sala, predio: "", nome: sala, contexto: false,
            tipo: lista.some(i => i.tipo === "pf") ? "pf" : "sod",
            ini: Math.min(...lista.map(i => i.num)), fim: Math.max(...lista.map(i => i.num)),
            x: (minX + maxX) / 2, y: minY - comp / 2 - margem, ang: 90,
            largura, passo: comp * 1.16, corredor: 0, fornoLarg: larg, fornoComp: comp,
            margem, comp: (maxY - minY) + comp + 2 * margem, numeracao: "U", ordem: ordem++
        });
        predios.push(p);
        for (const it of lista) {
            posicoes.set(it.num, { predio: p, linha: it.x <= (minX + maxX) / 2 ? 0 : 1, pos: Math.round((it.y - minY) / (comp * 1.16)), x: it.x, y: it.y, xc: it.x, yc: it.y });
        }
    });
    return { planta: { predios, periodo: "", zonas: [], fonte: "posicao" }, posicoes };
}

export interface Limites { minX: number; maxX: number; minY: number; maxY: number; }

export function limitesPlanta(predios: Predio[], folga = 0): Limites {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of predios) {
        for (const c of cantosPredio(p, folga)) {
            minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x);
            minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y);
        }
    }
    if (!isFinite(minX)) return { minX: -100, maxX: 100, minY: -100, maxY: 100 };
    return { minX, maxX, minY, maxY };
}

// casca convexa (monotone chain) - usada pra plataforma do terreno
export function cascaConvexa(pts: { x: number; y: number }[]): { x: number; y: number }[] {
    const p = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    if (p.length < 3) return p;
    const cross = (o: any, a: any, b: any) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower: any[] = [];
    for (const q of p) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
        lower.push(q);
    }
    const upper: any[] = [];
    for (let i = p.length - 1; i >= 0; i--) {
        const q = p[i];
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
        upper.push(q);
    }
    upper.pop(); lower.pop();
    return lower.concat(upper);
}

// distancia assinada ate o poligono convexo (negativa dentro)
export function distPoligono(px: number, py: number, poli: { x: number; y: number }[]): number {
    let dentro = true;
    let dmin = Infinity;
    for (let i = 0; i < poli.length; i++) {
        const a = poli[i], b = poli[(i + 1) % poli.length];
        const ex = b.x - a.x, ey = b.y - a.y;
        const wx = px - a.x, wy = py - a.y;
        const c = ex * wy - ey * wx;
        if (c < 0) dentro = false; // poligono anti-horario
        const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
        const dx = px - (a.x + t * ex), dy = py - (a.y + t * ey);
        dmin = Math.min(dmin, Math.hypot(dx, dy));
    }
    return dentro ? -dmin : dmin;
}

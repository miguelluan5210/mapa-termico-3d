"use strict";

// Cenario da Empresa em volta dos galpoes (estilo cartoon): relevo com taludes em degraus, mirante (morro em
// degraus entre os bracos), lagos, ruas, ferrovia, filtros de gas (GTC), silos, subestacao, resto da fabrica,
// cidade e floresta. Tudo posicionado num referencial dos dois bracos da planta:
//   a = distancia ao longo do braco A (o do S03, vai pro norte), b = ao longo do braco B (vai pro leste).
// Assim, se o layout dos galpoes mudar, o cenario acompanha.

import * as THREE from "three";
import { Planta, Predio, cantosPredio, cascaConvexa, distPoligono } from "./layout";

type V2 = { x: number; y: number };

// ---------- ruido deterministico ----------
function hash2(ix: number, iy: number, seed: number): number {
    let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
    h = (h ^ (h >>> 13)) * 1274126177 | 0;
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967296;
}
export function ruido(x: number, y: number, seed: number): number {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
    const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
    return (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * 2 - 1;
}
export function fbm(x: number, y: number, seed: number, oct = 4): number {
    let v = 0, amp = 0.5, f = 1, norm = 0;
    for (let o = 0; o < oct; o++) {
        v += amp * ruido(x * f, y * f, seed + o * 17);
        norm += amp; amp *= 0.5; f *= 2.03;
    }
    return v / norm;
}
export function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
export const suave = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

// ---------- materiais cartoon ----------
let GRADIENTE: THREE.DataTexture | null = null;
export function gradienteToon(): THREE.DataTexture {
    if (GRADIENTE) return GRADIENTE;
    const d = new Uint8Array([105, 165, 220, 255]);
    const t = new THREE.DataTexture(d, d.length, 1, THREE.RedFormat);
    t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false; t.needsUpdate = true;
    GRADIENTE = t;
    return t;
}
export function toon(cor: string | number, extra: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
    return new THREE.MeshToonMaterial({ color: cor, gradientMap: gradienteToon(), ...extra });
}
export const COR_CONTORNO = 0x1f2a3a;
export function contorno(geo: THREE.BufferGeometry, opac = 0.6, ang = 28): THREE.LineSegments {
    return new THREE.LineSegments(new THREE.EdgesGeometry(geo, ang),
        new THREE.LineBasicMaterial({ color: COR_CONTORNO, transparent: true, opacity: opac }));
}

// ---------- referencial dos bracos ----------
export interface Quadro {
    ua: V2; ub: V2; aMin: number; bMin: number; inv: number[];
    LA: number; LB: number; WA: number; WB: number;
    gA: Predio[]; gB: Predio[];
}

export function calcularQuadro(planta: Planta): Quadro {
    const reais = planta.predios.filter(p => !p.contexto);
    const grupos: Predio[][] = [];
    for (const p of reais) {
        const g = grupos.find(gr => gr[0].ux * p.ux + gr[0].uy * p.uy > Math.cos(25 * Math.PI / 180));
        if (g) g.push(p); else grupos.push([p]);
    }
    grupos.sort((x, y) => y.length - x.length);
    let gA: Predio[] = [], gB: Predio[] = [];
    if (grupos.length >= 2) {
        // braco A = o mais alinhado com o norte (eixo Y), braco B = o outro
        const c = grupos.slice(0, 2);
        const ia = Math.abs(c[0][0].uy) >= Math.abs(c[1][0].uy) ? 0 : 1;
        gA = c[ia]; gB = c[1 - ia];
    } else if (grupos.length === 1) gA = grupos[0];
    const media = (g: Predio[]): V2 => {
        let x = 0, y = 0;
        for (const p of g) { x += p.ux; y += p.uy; }
        const n = Math.hypot(x, y) || 1;
        return { x: x / n, y: y / n };
    };
    const ua = gA.length ? media(gA) : { x: 0, y: 1 };
    let ub = gB.length ? media(gB) : { x: ua.y, y: -ua.x };
    let det = ua.x * ub.y - ua.y * ub.x;
    if (Math.abs(det) < 0.3) { ub = { x: ua.y, y: -ua.x }; det = ua.x * ub.y - ua.y * ub.x; }
    const inv = [ub.y / det, -ua.y / det, -ub.x / det, ua.x / det];
    let aMin = Infinity, bMin = Infinity;
    const cant = (g: Predio[]) => g.flatMap(p => cantosPredio(p, 0));
    for (const c of cant(reais)) {
        aMin = Math.min(aMin, c.x * ua.x + c.y * ua.y);
        bMin = Math.min(bMin, c.x * ub.x + c.y * ub.y);
    }
    if (!isFinite(aMin)) { aMin = 0; bMin = 0; }
    const q: Quadro = { ua, ub, aMin, bMin, inv, LA: 200, LB: 200, WA: 60, WB: 60, gA, gB };
    const abc = (c: V2) => paraAB(q, c.x, c.y);
    if (gA.length) {
        const k = cant(gA).map(abc);
        q.LA = Math.max(...k.map(v => v[0])); q.WA = Math.max(...k.map(v => v[1]));
    }
    if (gB.length) {
        const k = cant(gB).map(abc);
        q.LB = Math.max(...k.map(v => v[1])); q.WB = Math.max(...k.map(v => v[0]));
    } else { q.LB = q.WA + 200; q.WB = 60; }
    return q;
}
export function paraAB(q: Quadro, x: number, y: number): [number, number] {
    return [x * q.ua.x + y * q.ua.y - q.aMin, x * q.ub.x + y * q.ub.y - q.bMin];
}
export function paraXY(q: Quadro, a: number, b: number): V2 {
    const s = a + q.aMin, t = b + q.bMin;
    return { x: q.inv[0] * s + q.inv[1] * t, y: q.inv[2] * s + q.inv[3] * t };
}

// ---------- tipos internos ----------
interface Caixa { a0: number; a1: number; b0: number; b1: number; nivel: number; plataforma: boolean; cor: string; }
interface Lago { a: number; b: number; ra: number; rb: number; rot: number; cor: string; borda?: string; areia?: string; nivel?: number; lobos?: boolean; }
interface Via { pts: [number, number, number?][]; larg: number; tipo: "rua" | "avenida" | "estrada" | "trem" | "rio" | "terra"; corta: boolean; }

export interface ResultadoCenario {
    altura: (x: number, y: number) => number;
    dist: (x: number, y: number) => number;
    quadro: Quadro;
    dirVista: V2;                     // do alvo pra camera, no plano (vista "foto aerea")
    vertice: V2;                      // canto onde os dois bracos se encontram
    porPredio: Map<number, THREE.Object3D[]>;  // pecas que somem junto no raio X do galpao
}

type V3 = (x: number, y: number, h?: number) => THREE.Vector3;

export function montarCenario(planta: Planta, op: { terreno: boolean; floresta: boolean }, grp: THREE.Group, v3: V3): ResultadoCenario {
    const q = calcularQuadro(planta);
    const { LA, LB, WA, WB } = q;
    const XY = (a: number, b: number) => paraXY(q, a, b);
    const AB = (x: number, y: number) => paraAB(q, x, y);
    const angA = Math.atan2(q.ua.y, q.ua.x), angB = Math.atan2(q.ub.y, q.ub.x);
    const porPredio = new Map<number, THREE.Object3D[]>();
    const ALT_ALU = 8;    // plato da refinaria de alumina, em cima da montanha
    // mirante (morro grande dentro do V): corte em degraus logo atras da S04; o resto se espalha como morro com mata
    const mRa = 200, mRb = 250;   // (so pra compatibilidade de helpers antigos)
    // corte do mirante: linha reta logo atras da S04 (a = A_CUT), de B0C ate B1C; degraus de 14 m (face 4 + berma 10) x 8 m
    const A_CUT = WB + 22, B0C = WA + 235, B1C = LB + 40, S_TOP = 70, H_M = 40;
    const mAc = A_CUT + 100, mBc = LB - 70;   // centro dos predios/bandeira em cima
    // portaria compacta (igual a foto): subestacao no fim das salas, praca oval, predio da portaria e muro subindo o morro
    const OV_A = -80, OV_B = LB + 150, OV_RA = 58, OV_RB = 34;    // praca oval (centro e raios em a, b)
    const B_MURO = LB + 230;                                        // muro: sai da portaria e sobe o morro
    const ENG = { a0: -40, a1: WB + 175, b0: LB + 238, b1: LB + 410 };   // casas

    // ---------------- areas planas extras (resto da fabrica) ----------------
    // subestacao: do lado da rua que liga a S05 a sala auxiliar (lado do fim do braco)
    const anexaAB = planta.predios.filter(p => p.contexto && /auxiliar/i.test(p.sala)).flatMap(p => cantosPredio(p, 0)).map(k => AB(k.x, k.y));
    const aRuaAnexa = anexaAB.length ? (Math.min(...anexaAB.map(k => k[0])) + Math.max(...anexaAB.map(k => k[0]))) / 2 : 0.6 * LA;
    const caixas: Caixa[] = [
        { a0: aRuaAnexa + 14, a1: aRuaAnexa + 120, b0: WA + 28, b1: WA + 160, nivel: 0, plataforma: true, cor: "#b6b4ad" }, // subestacao (dentro do V)
        { a0: -9e4, a1: -9e4 + 1, b0: -9e4, b1: -9e4 + 1, nivel: 0, plataforma: false, cor: "#c6c4bd" },        // [1] (vazio: no vertice nao tem nada)
        { a0: -150, a1: WB + 18, b0: LB + 10, b1: LB + 245, nivel: 0, plataforma: true, cor: "#c9c7c0" },    // portaria (compacta)
        { a0: -525, a1: -215, b0: 0.36 * LB, b1: LB - 15, nivel: -30, plataforma: false, cor: "#c4c2bb" },  // patio sul (embaixo, TP); a1 -215 deixa lugar pro corrego
        { a0: -450, a1: -255, b0: LB + 150, b1: LB + 715, nivel: ALT_ALU, plataforma: false, cor: "#cfcac0" }, // alumina + Painel's 70/90 (em cima do morro)
        { a0: -650, a1: -285, b0: -430, b1: 85, nivel: -30, plataforma: false, cor: "#c4c2bb" },              // TP: setor novo (galpoezinhos e containers)
        { a0: -650, a1: -470, b0: LB + 790, b1: LB + 970, nivel: -28, plataforma: false, cor: "#cdbfa6" },     // virador de vagao
        { a0: -305, a1: -200, b0: 0.22 * LB - 60, b1: 0.22 * LB + 60, nivel: -30, plataforma: false, cor: "#c4c2bb" }, // 2 tambores grandes (perto da TP)
        { a0: -252, a1: -196, b0: LB + 28, b1: LB + 125, nivel: 0, plataforma: false, cor: "#c9c7c0" }, // predio da diretoria (onde era o laguinho sul)
        { a0: 0.62 * LA, a1: 0.8 * LA, b0: -128, b1: -48, nivel: 0, plataforma: true, cor: "#b6b4ad" },          // [9] subestacao oeste (patio de manobra, chega a linha de transmissao)
        { a0: -9e4, a1: -9e4 + 1, b0: -9e4, b1: -9e4 + 1, nivel: 0, plataforma: false, cor: "#c3c1ba" },          // [10] (vazio: a ETAI foi pra cima do mirante)
        { a0: WB + 30, a1: WB + 215, b0: WA + 30, b1: WA + 192, nivel: 0, plataforma: true, cor: "#b3aea3" },     // [11] deposito de sucata de aluminio (entre a S05 e o mirante)
        { a0: -158, a1: -52, b0: LB + 252, b1: LB + 560, nivel: 0, plataforma: true, cor: "#c4c4be" },           // [12] depois da portaria: onibus, estacionamento, refeitorio, campo
    ];
    const sdfCaixa = (a: number, b: number, c: Caixa, raio = 14): number => {
        const ca = (c.a0 + c.a1) / 2, cb = (c.b0 + c.b1) / 2;
        const qa = Math.abs(a - ca) - ((c.a1 - c.a0) / 2 - raio), qb = Math.abs(b - cb) - ((c.b1 - c.b0) / 2 - raio);
        return Math.hypot(Math.max(qa, 0), Math.max(qb, 0)) + Math.min(Math.max(qa, qb), 0) - raio;
    };

    // ---------------- plataforma principal ----------------
    const folga = 42;
    const sdfPredio = (px: number, py: number, p: Predio): number => {
        const dx = px - p.x, dy = py - p.y;
        const s = dx * p.ux + dy * p.uy - p.comp / 2;
        const t = dx * p.nx + dy * p.ny;
        const qx = Math.abs(s) - (p.comp / 2 + folga - 18), qy = Math.abs(t) - (p.largura / 2 + folga - 18);
        return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 18;
    };
    const nucleoPts: V2[] = [];
    // nucleo = so as cabeceiras dos galpoes de verdade perto do vertice (contexto longe nao infla a plataforma)
    for (const p of planta.predios) {
        if (p.contexto) continue;
        const c = cantosPredio(p, 0);
        const [a0, b0] = paraAB(q, (c[0].x + c[3].x) / 2, (c[0].y + c[3].y) / 2);
        if (Math.hypot(a0, b0) < 420) nucleoPts.push(c[0], c[3]);
    }
    const nucleo = cascaConvexa(nucleoPts);
    const dist = (px: number, py: number): number => {
        let d = nucleo.length >= 3 ? distPoligono(px, py, nucleo) - 55 : Infinity;
        for (const p of planta.predios) if (!(p.cota && p.cota > 0.5)) d = Math.min(d, sdfPredio(px, py, p));   // predio no morro nao puxa plataforma
        const [a, b] = AB(px, py);
        for (const c of caixas) if (c.plataforma) d = Math.min(d, sdfCaixa(a, b, c));
        return d;
    };

    // ---------------- mirante: morro em degraus no meio do V ----------------
    // mirante: perto da portaria, dentro do V na ponta do braco leste (onde ele ficava antes agora e a sala auxiliar)
    const DEG_M = 5, ALT_M = 8, PASSO_M = 0.13, FACE_M = 0.045;
    const hCorte = (sx: number): number => {
        if (sx <= 0) return 0;
        const k = Math.floor(sx / 14), f = (sx - 14 * k) / 4;
        return ALT_M * Math.min(DEG_M, k + Math.min(1, f));
    };
    const natM = (sx: number): number => H_M * suave(0, 160, sx);
    const declM = (sx: number): number => 1 - suave(125, 330, sx);              // topo curto e o morro desce devagar pra tras
    const wCorte = (b: number): number => suave(B0C - 10, B0C + 30, b) * suave(B1C + 10, B1C - 30, b);
    const inBM = (b: number): number => suave(B0C - 35, B0C, b) * suave(LB + 520, B1C, b);
    // encosta das casas (a rua sobe o morro)
    const hCasas = (a: number, b: number): number => 30 * suave(-20, 360, a) * suave(LB + 240, LB + 300, b) * suave(LB + 600, LB + 440, b);
    // altura dos objetos (degraus exatos no lado do corte)
    const morro = (a: number, b: number): number => {
        const sx = a - A_CUT;
        let h = 0;
        if (sx > 0) { const w = wCorte(b); h = inBM(b) * declM(sx) * (w * hCorte(sx) + (1 - w) * natM(sx)); }
        return Math.max(h, hCasas(a, b));
    };
    // altura do chao (no corte fica um pouco abaixo da malha dos degraus)
    const chaoMorro = (a: number, b: number): number => {
        const sx = a - A_CUT;
        let h = 0;
        if (sx > 0) { const w = wCorte(b); h = inBM(b) * declM(sx) * (w * (sx < S_TOP ? Math.min(H_M, 8 * sx / 14) - 1.5 : H_M) + (1 - w) * natM(sx)); }
        return Math.max(h, hCasas(a, b));
    };
    const noTopo = (a: number, b: number): boolean => { const sx = a - A_CUT; return sx >= S_TOP - 1 && sx <= 128 && wCorte(b) * inBM(b) > 0.6; };
    const noCorte = (a: number, b: number): boolean => { const sx = a - A_CUT; return sx > -3 && sx < S_TOP + 1 && wCorte(b) > 0.2; };
    const R_TOPO_M = 1 - (DEG_M - 1) * PASSO_M - FACE_M;   // (compatibilidade)

    // ---------------- montanha do lado da alumina/portaria (fora do V, entre a fabrica e a represa) ----------------
    const MT_A = -340, MT_B = LB + 270;
    const montanha = (a: number, b: number): number => {
        const g = (ca: number, cb: number, ra: number, rb: number, h: number) => {
            const da = (a - ca) / ra, db = (b - cb) / rb;
            return h * Math.exp(-(da * da + db * db));
        };
        const rug = 0.85 + 0.15 * fbm(a / 140, b / 140, 23, 3);
        return (g(MT_A - 190, MT_B + 120, 220, 320, 66) + g(MT_A, MT_B, 170, 230, 20) + g(MT_A + 40, MT_B - 320, 150, 150, 22)) * rug;   // parte alta atras da refinaria
    };
    // deposito de residuo (terra avermelhada) em degraus, com lagoa vermelha em cima; a correia do virador contorna ele
    const DP_A = -600, DP_B = LB + 1260, DP_RA = 165, DP_RB = 105, DP_ROT = 0.35;   // barragem menor e mais pro fundo
    const rDep = (a: number, b: number): number => {
        const c = Math.cos(DP_ROT), s = Math.sin(DP_ROT), da = a - DP_A, db = b - DP_B;
        const u = (da * c + db * s) / DP_RA, w = (-da * s + db * c) / DP_RB;
        return Math.pow(Math.pow(Math.abs(u), 3) + Math.pow(Math.abs(w), 3), 1 / 3);
    };
    const deposito = (a: number, b: number): number => {
        const r = rDep(a, b);
        if (r >= 1) return 0;
        return 12 * (1 - suave(0.84, 1, r));   // barramento: um talude so, lago ocupando quase tudo em cima
    };

    // ---------------- relevo base ----------------
    // baixada do lago verde (fundo do V, perto da sala auxiliar)
    const LV = { a: 0.72 * LA, b: WA + 160, ra: 125, rb: 55, rot: 0.25 };
    const rBaixada = (a: number, b: number): number => {
        const c = Math.cos(LV.rot), s2 = Math.sin(LV.rot), da = a - LV.a, db = b - LV.b;
        return Math.hypot((da * c + db * s2) / LV.ra, (-da * s2 + db * c) / LV.rb);
    };
    const base = (px: number, py: number): number => base0(px, py) * 1;
    const base0 = (px: number, py: number): number => {
        const d = dist(px, py);
        if (d <= 0) return 0;
        const [a, b] = AB(px, py);
        const bx = (1 - suave(1.1, 2.8, rBaixada(a, b))) * suave(0, 45, d);
        if (bx > 0) return baseOrig(px, py, d, a, b) * (1 - bx) + (-12) * bx;
        return baseOrig(px, py, d, a, b);
    };
    const baseOrig = (px: number, py: number, d: number, a: number, b: number): number => {
        const ondas = fbm(px / 520, py / 520, 7, 4);
        // lado de fora do V (oeste e sul): taludes em degraus descendo pro vale da ferrovia
        let hExt: number;
        if (d < 120) hExt = -30 * suave(0, 120, d);    // talude liso ate o vale (antes era em degraus e serrilhava)
        else hExt = -30 + suave(330, 950, d) * 95 * (0.55 + 0.45 * ondas);
        // dentro do V e nas pontas: sobe pros morros com mata
        const pontaLeste = suave(0, 140, b - LB);
        let hInt = suave(45, 520, d) * 75 * (0.6 + 0.4 * ondas) * (1 - 0.65 * pontaLeste);
        const fora = suave(-5, -70, Math.min(a, b));
        return hInt * (1 - fora) + hExt * fora + montanha(a, b) * suave(15, 170, d) + deposito(a, b);
    };

    // ---------------- vias (a, b, altura opcional) ----------------
    const vias: Via[] = [];
    const ret = (a0: number, a1: number, b0: number, b1: number, h: number): [number, number, number][] =>
        [[a0, b0, h], [a1, b0, h], [a1, b1, h], [a0, b1, h], [a0, b0, h]];
    vias.push({ pts: ret(-9, LA + 12, -11, WA + 11, 0.12), larg: 8, tipo: "rua", corta: false });
    vias.push({ pts: ret(-11, WB + 11, -9, LB + 12, 0.12), larg: 8, tipo: "rua", corta: false });
    // ruas das salas fornos: rua de servico dos dois lados de cada galpao (quando nao e o vao do par, onde fica o GTC),
    // ruas de cabeceira nas pontas e no vao entre galpoes enfileirados
    const ruasSalas = (g: Predio[], eixo: "a" | "b") => {
        const lst = g.map(p => {
            const c = cantosPredio(p, 0).map(k => AB(k.x, k.y));
            const t = c.map(v => (eixo === "a" ? v[1] : v[0]));
            const sv = c.map(v => (eixo === "a" ? v[0] : v[1]));
            return { t0: Math.min(...t), t1: Math.max(...t), s0: Math.min(...sv), s1: Math.max(...sv) };
        });
        const pt = (s0: number, t: number, h: number): [number, number, number] => (eixo === "a" ? [s0, t, h] : [t, s0, h]);
        const ocupado = (t: number, s0: number, s1: number, eu: number) =>
            lst.some((o, k) => k !== eu && t > o.t0 - 4 && t < o.t1 + 4 && o.s1 > s0 && o.s0 < s1);
        lst.forEach((b2, k) => {
            for (const t of [b2.t0 - 7, b2.t1 + 7]) {
                if (ocupado(t, b2.s0, b2.s1, k)) continue;
                vias.push({ pts: [pt(b2.s0 - 9, t, 0.12), pt(b2.s1 + 9, t, 0.12)], larg: 7, tipo: "rua", corta: false });
            }
            for (const sC of [b2.s0 - 9, b2.s1 + 9]) vias.push({ pts: [pt(sC, b2.t0 - 10, 0.12), pt(sC, b2.t1 + 10, 0.12)], larg: 7, tipo: "rua", corta: false });
        });
        // travessas a cada ~150 m nas ruas largas (vao >= 28 m entre faixas de galpoes)
        const ord = [...lst].sort((x, y) => x.t0 - y.t0);
        for (let i = 0; i + 1 < ord.length; i++) {
            const gap = ord[i + 1].t0 - ord[i].t1;
            if (gap < 28) continue;
            const t = (ord[i].t1 + ord[i + 1].t0) / 2;
            const s0 = Math.max(ord[i].s0, ord[i + 1].s0), s1 = Math.min(ord[i].s1, ord[i + 1].s1);
            if (s1 - s0 < 50) continue;
            vias.push({ pts: [pt(s0 - 9, t, 0.12), pt(s1 + 9, t, 0.12)], larg: 9, tipo: "avenida", corta: false });
        }
    };
    ruasSalas(q.gA, "a"); ruasSalas(q.gB, "b");
    // estrada do vale (contorna o V por fora) + ferrovia paralela
    vias.push({
        pts: [[-146, OV_B, 0.12], [-150, LB + 60, -1], [-150, 0.62 * LB, -30], [-150, 0.18 * LB, -30], [-128, -55, -30], [-60, -132, -30],
            [0.3 * LA, -150, -30], [0.75 * LA, -150, -30], [LA + 160, -125, -30], [LA + 380, -70, -24]],
        larg: 9, tipo: "terra", corta: true
    });
    vias.push({
        pts: [[-178, LB + 420, -10], [-178, LB + 60, -10], [-178, 0.62 * LB, -30.5], [-178, 0.18 * LB, -30.5], [-150, -75, -30.5], [-78, -160, -30.5],
            [0.3 * LA, -178, -30.5], [0.75 * LA, -178, -30.5], [LA + 160, -152, -30.5], [LA + 380, -98, -26]],
        larg: 6, tipo: "trem", corta: true
    });
    // corrego com mata ciliar no vale, entre a ferrovia e a TP (na foto: faixa escura com mata entre as salas e a TP)

    // rampa do vertice (desce os taludes ate a estrada do vale)

    // avenida da portaria e balanca (onde antes tava desenhada uma sala antiga)
    // avenida da portaria com rotatoria grande antes da fundicao (centro em b = LB + 195)
    {
        // anel em volta da praca oval (encosta na estrada do vale do lado de fora)
        const anel: [number, number, number][] = [];
        for (let k = 0; k <= 36; k++) { const t = k / 36 * Math.PI * 2; anel.push([OV_A + (OV_RA + 6) * Math.cos(t), OV_B + (OV_RB + 6) * Math.sin(t), 0.12]); }
        vias.push({ pts: anel, larg: 10, tipo: "avenida", corta: false });
        // rua que contorna a subestacao no fim das salas e desce ate a praca
        vias.push({ pts: [[WB + 14, LB + 112, 0.12], [10, LB + 112, 0.12], [OV_A + OV_RA + 6, OV_B, 0.12]], larg: 9, tipo: "avenida", corta: false });
        // ruas das casas (uma sobe o morro); ligacao com a portaria
        vias.push({ pts: [[-10, B_MURO + 22], [40, B_MURO + 40], [WB - 10, B_MURO + 85], [WB + 150, B_MURO + 125]], larg: 7, tipo: "rua", corta: false });
        vias.push({ pts: [[0, B_MURO + 120], [WB - 10, B_MURO + 85], [WB + 110, B_MURO + 150]], larg: 6, tipo: "rua", corta: false });
        vias.push({ pts: [[-40, B_MURO + 8], [-10, B_MURO + 22]], larg: 7, tipo: "rua", corta: false });
        // avenida principal: sai da portaria entre as casas e os estacionamentos e vai pra cidade
        vias.push({ pts: [[-45, LB + 215, 0.12], [-45, LB + 400], [-38, LB + 600], [-20, LB + 760]], larg: 11, tipo: "avenida", corta: false });
        // rua de tras: do outro lado dos estacionamentos
        vias.push({ pts: [[-148, LB + 190, 0.12], [-151, LB + 575], [-45, LB + 575]], larg: 8, tipo: "rua", corta: false });
        vias.push({ pts: [[-151, LB + 438, 0.12], [-45, LB + 438, 0.12]], larg: 8, tipo: "rua", corta: false });   // rua cortando o quarteirao
    }
    // rua que sobe o mirante pela ponta do lado da portaria (encosta natural) ate o topo
    vias.push({ pts: [[WB + 12, LB + 95, 0.12], [A_CUT + 40, LB + 100, 12], [A_CUT + 95, LB + 50, 30], [A_CUT + 120, LB - 30, H_M + 0.15]], larg: 6, tipo: "rua", corta: true });
    // acesso a refinaria de alumina em cima da montanha (sobe em zigue-zague)
    // pontes sobre o corte da ferrovia (foto): 1 = acesso a diretoria/laboratorio, 2 = rua da praca ate a alumina
    const PONTES = [{ b: LB + 75, a0: -150, a1: -196, h0: -0.75 }, { b: LB + 200, a0: -146, a1: -205, h0: 0.12 }];
    for (const pt of PONTES) vias.push({ pts: [[pt.a0, pt.b, pt.h0], [pt.a1, pt.b, 0.12]], larg: 9, tipo: "rua", corta: false });
    vias.push({ pts: [[-205, LB + 200, 0.12], [-238, LB + 205, 3], [-262, LB + 200, ALT_ALU + 0.12]], larg: 9, tipo: "rua", corta: true });
    // rua de concreto principal do patio: sai da area da diretoria, desce e corta o patio ate a TP
    vias.push({ pts: [[-232, LB + 22, 0.12], [-262, LB - 8, -12], [-300, LB - 45, -29.88], [-327, 0.8 * LB, -29.88], [-330, 0.45 * LB, -29.88], [-330, 90, -29.88]], larg: 10, tipo: "rua", corta: true });
    // rua nova de concreto: do fim da sala pasta/portaria desce ate a TP (patio sul)
    vias.push({ pts: [[-150, LB + 20, -1.6], [-160, LB - 25, -6], [-205, LB - 75, -22], [-222, 0.9 * LB, -29.88]], larg: 9, tipo: "rua", corta: true });
    // ferrovia continua do vale ate o virador de vagao (bauxita chega de trem)
    vias.push({ pts: [[-178, LB + 420, -10], [-172, LB + 600, -10], [-185, LB + 745, -18], [-235, LB + 840, -28.2], [-450, LB + 878, -28.4], [-560, LB + 882, -28.4], [-700, LB + 892, -28.4]], larg: 6, tipo: "trem", corta: true });
    // sala pasta: rua entre ela e a S03 (do lado de dentro da pasta), ligando nas ruas de cabeceira
    for (const p of planta.predios.filter(pp => pp.contexto && /pasta/i.test(pp.sala))) {
        const c = cantosPredio(p, 0).map(k => AB(k.x, k.y));
        const aIn = Math.max(...c.map(k => k[0])) + 7, b0 = Math.min(...c.map(k => k[1])) - 10, b1 = Math.max(...c.map(k => k[1])) + 10;
        vias.push({ pts: [[aIn, b0, 0.12], [aIn, b1, 0.12]], larg: 8, tipo: "rua", corta: false });
        vias.push({ pts: [[aIn, b0, 0.12], [-9, b0, 0.12]], larg: 7, tipo: "rua", corta: false });
        vias.push({ pts: [[aIn, b1, 0.12], [-9, b1, 0.12]], larg: 7, tipo: "rua", corta: false });
    }
    // acesso ao predio da diretoria: sai da estrada do vale, cruza a ferrovia e chega na frente do predio
    {
        void caixas[8];
    }
    // TP (setor novo): acesso pela estrada do vale + ruas internas no nivel -30
    vias.push({ pts: [[-142, 20, -30], [-285, 20, -30]], larg: 9, tipo: "estrada", corta: true });
    const tp = caixas[5];
    vias.push({ pts: ret(tp.a0 + 8, tp.a1 - 8, tp.b0 + 8, tp.b1 - 8, -29.88), larg: 8, tipo: "rua", corta: false });
    for (const bb of [(tp.b0 + tp.b1) / 2]) vias.push({ pts: [[tp.a0 + 8, bb, -29.88], [tp.a1 - 8, bb, -29.88]], larg: 8, tipo: "rua", corta: false });   // rua no vao entre as naves
    vias.push({ pts: [[(tp.a0 + tp.a1) / 2, tp.b0 + 8, -29.88], [(tp.a0 + tp.a1) / 2, tp.b1 - 8, -29.88]], larg: 8, tipo: "rua", corta: false });
    // sala auxiliar (dentro do V): rua em volta + ligacao com a rua de servico da S05
    const auxiliar = planta.predios.filter(p => p.contexto && /auxiliar/i.test(p.sala));
    if (auxiliar.length) {
        const ks = auxiliar.flatMap(p => cantosPredio(p, 0)).map(k => AB(k.x, k.y));
        const a0 = Math.min(...ks.map(k => k[0])), a1 = Math.max(...ks.map(k => k[0])), b0 = Math.min(...ks.map(k => k[1])), b1 = Math.max(...ks.map(k => k[1]));
        vias.push({ pts: ret(a0 - 11, a1 + 11, b0 - 11, b1 + 11, 0.12), larg: 7, tipo: "rua", corta: false });
        vias.push({ pts: [[(a0 + a1) / 2, WA + 11, 0.12], [(a0 + a1) / 2, b0 - 11, 0.12]], larg: 7, tipo: "rua", corta: true });
    }

    // polilinhas em xy (com altura interpolada)
    const viasXY = vias.map(v => ({ ...v, xy: v.pts.map(p => ({ ...XY(p[0], p[1]), h: p[2] })) }));
    const pertoVia = (px: number, py: number, pts: { x: number; y: number; h?: number }[]): { d: number; h: number } => {
        let best = Infinity, hb = 0;
        for (let i = 0; i + 1 < pts.length; i++) {
            const A = pts[i], B = pts[i + 1];
            const dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((px - A.x) * dx + (py - A.y) * dy) / l2));
            const d = Math.hypot(px - A.x - dx * t, py - A.y - dy * t);
            if (d < best) { best = d; hb = (A.h ?? 0) + ((B.h ?? 0) - (A.h ?? 0)) * t; }
        }
        return { d: best, h: hb };
    };

    // ---------------- lagos ----------------
    const lagos: Lago[] = [
        { a: LV.a, b: LV.b, ra: LV.ra, rb: LV.rb, rot: LV.rot, cor: "#2e6f5e", areia: "#6d8f50" },             // lago verde (maior e mais escuro), perto da sala auxiliar
        { a: DP_A + 8, b: DP_B, ra: 132, rb: 84, rot: DP_ROT, cor: "#4a1916", areia: "#d27a42", lobos: true },  // lago de residuo (vinho escuro, margem laranja, contorno com bracos)
    ];
    const dLago = (lg: Lago, a: number, b: number): number => {
        const c = Math.cos(lg.rot), s = Math.sin(lg.rot);
        const da = a - lg.a, db = b - lg.b;
        const u = (da * c + db * s) / lg.ra, w = (-da * s + db * c) / lg.rb;
        const ang = Math.atan2(w, u);
        const irr = lg.borda ? 1 : 1 + 0.16 * ruido(Math.cos(ang) * 1.6 + lg.a * 0.01, Math.sin(ang) * 1.6, 41) + (lg.lobos ? 0.13 * Math.sin(5 * ang + 0.7) + 0.07 * Math.sin(3 * ang + 2.1) : 0);
        if (lg.borda) return Math.max(Math.abs(u), Math.abs(w)) * 0.9 + Math.hypot(u, w) * 0.1; // bacia com cantos
        return Math.hypot(u, w) / irr;
    };

    // ---------------- subestacao de cada sala (todas as salas tem a sua) ----------------
    // procura um lugar livre em volta dos galpoes da sala: primeiro alem da cabeceira de fora, depois na de dentro,
    // depois dos lados; o lugar vira uma area plana (brita) e os equipamentos sao desenhados depois
    const subsSalas: { sala: string; cx: Caixa }[] = [];
    {
        const salas = Array.from(new Set(planta.predios.filter(p => !p.contexto).map(p => p.sala)));
        // braco leste (igual a foto): uma subestacao grande colada no fim das salas, da S03 ate a S04
        {
            const leste = salas.filter(sl => {
                const k2 = planta.predios.filter(p => !p.contexto && p.sala === sl).flatMap(p => cantosPredio(p, 0)).map(k => AB(k.x, k.y));
                return (Math.max(...k2.map(k => k[1])) - Math.min(...k2.map(k => k[1]))) > (Math.max(...k2.map(k => k[0])) - Math.min(...k2.map(k => k[0])));
            });
            // uma por sala, na frente da propria sala, com folga entre elas (nao podem se juntar)
            const fx = leste.map(sl => {
                const k2 = planta.predios.filter(p => !p.contexto && p.sala === sl).flatMap(p => cantosPredio(p, 0)).map(k => AB(k.x, k.y));
                return { sl, ac: (Math.min(...k2.map(k => k[0])) + Math.max(...k2.map(k => k[0]))) / 2 };
            }).sort((x, y) => x.ac - y.ac);
            fx.forEach((f, i) => {
                let a0 = f.ac - 24, a1 = f.ac + 24;
                if (i > 0) a0 = Math.max(a0, (fx[i - 1].ac + f.ac) / 2 + 7);
                if (i < fx.length - 1) a1 = Math.min(a1, (fx[i + 1].ac + f.ac) / 2 - 7);
                subsSalas.push({ sala: f.sl, cx: { a0, a1, b0: LB + 20, b1: LB + 84, nivel: 0, plataforma: true, cor: "#b6b4ad" } });
            });
        }
        // sala da faixa de fora do braco norte (S06): subestacao colada no lado de fora dela, da ponta do vertice
        // ate antes da fundicao (foto). O resto do lado de fora e barranco, entao nao vai mais nada ali.
        for (const sala of salas) {
            const k2 = planta.predios.filter(p => !p.contexto && p.sala === sala).flatMap(p => cantosPredio(p, 0)).map(k => AB(k.x, k.y));
            const a0 = Math.min(...k2.map(k => k[0])), a1 = Math.max(...k2.map(k => k[0])), b0 = Math.min(...k2.map(k => k[1]));
            if ((a1 - a0) > 150 && b0 < 30 && a0 < 400) {
                subsSalas.push({ sala, cx: { a0: a0 + 4, a1: a0 + 92, b0: b0 - 60, b1: b0 - 14, nivel: 0, plataforma: true, cor: "#b6b4ad" } });
            }
        }
        for (const sala of salas) {
            if (subsSalas.some(o => o.sala === sala)) continue;
            const ks = planta.predios.filter(p => !p.contexto && p.sala === sala).flatMap(p => cantosPredio(p, 0)).map(k => AB(k.x, k.y));
            const a0 = Math.min(...ks.map(k => k[0])), a1 = Math.max(...ks.map(k => k[0])), b0 = Math.min(...ks.map(k => k[1])), b1 = Math.max(...ks.map(k => k[1]));
            const aoLongoDeA = (a1 - a0) > (b1 - b0);
            const L = 46, W = 38;   // ao longo do braco x atravessado
            const am = (a0 + a1) / 2, bm = (b0 + b1) / 2;
            const cand: [number, number][] = [];
            for (const D of [48, 80]) {
                if (aoLongoDeA) cand.push([a1 + D, bm], [a0 - D, bm], [am, b0 - D], [am, b1 + D], [a0 + 0.25 * (a1 - a0), b0 - D], [a0 + 0.75 * (a1 - a0), b1 + D], [a0 + 0.25 * (a1 - a0), b1 + D], [a0 + 0.75 * (a1 - a0), b0 - D], [a1 + D, b0 - 30], [a1 + D, b1 + 30]);
                else cand.push([am, b1 + D], [am, b0 - D], [a0 - D, bm], [a1 + D, bm], [a0 - D, b0 + 0.25 * (b1 - b0)], [a1 + D, b0 + 0.75 * (b1 - b0)], [a1 + D, b0 + 0.25 * (b1 - b0)], [a0 - D, b0 + 0.75 * (b1 - b0)], [a0 - 30, b1 + D], [a1 + 30, b1 + D]);
            }
            for (const [ca, cb] of cand) {
                const ha = (aoLongoDeA ? L : W) / 2, hb = (aoLongoDeA ? W : L) / 2;
                const cx: Caixa = { a0: ca - ha, a1: ca + ha, b0: cb - hb, b1: cb + hb, nivel: 0, plataforma: true, cor: "#b6b4ad" };
                const amostras: [number, number][] = [];
                for (const fa of [-1, 0, 1]) for (const fb of [-1, 0, 1]) amostras.push([ca + fa * (ha + 4), cb + fb * (hb + 4)]);
                const livre = amostras.every(([a, b]) => {
                    const P = XY(a, b);
                    if (planta.predios.some(p => sdfPredio(P.x, P.y, p) < -36)) return false;   // ~6 m da parede (sdf ja tem 42 m de folga)
                    // a area grande da portaria (caixa 2) e so piso: pode; as outras tem coisa desenhada em cima
                    if (caixas.some((c, i) => i !== 2 && sdfCaixa(a, b, c) < 6) || subsSalas.some(o => sdfCaixa(a, b, o.cx) < 6)) return false;
                    if (viasXY.some(v => v.tipo !== "rio" && pertoVia(P.x, P.y, v.xy).d < v.larg / 2 + 1)) return false;
                    if (lagos.some(lg => dLago(lg, a, b) < 1.3) || morro(a, b) > 0.5 || noCorte(a, b) || rDep(a, b) < 1.2) return false;
                    return true;
                });
                if (livre) { subsSalas.push({ sala, cx }); break; }
            }
        }
        for (const cx of new Set(subsSalas.map(o => o.cx))) caixas.push(cx);
    }

    // chao embaixo do morro fica plano na altura da base dele
    const cM = XY(mAc, mBc);
    const hBaseMorro = 0;   // o corte do mirante nasce no nivel das salas
    void cM;
    const baseTerreno = (px: number, py: number): number => {
        const [a, b] = AB(px, py);
        const h = base(px, py);
        const m = chaoMorro(a, b);
        return m > 0 ? Math.max(h, m) : h;
    };

    // ---------------- altura final ----------------
    const semLagos = (px: number, py: number): number => {
        let h = baseTerreno(px, py);
        const [a, b] = AB(px, py);
        // area das pontes/diretoria no nivel da portaria (sem os calombos do morro)
        {
            const da = Math.max(-265 - a, a + 140, 0), db = Math.max(LB - 30 - b, b - (LB + 235), 0);
            const w = suave(45, 0, Math.hypot(da, db));
            if (w > 0) h = h * (1 - w);
        }
        for (const c of caixas) {
            if (c.plataforma) continue;
            // talude proporcional ao desnivel (antes era sempre 30 m: o plato da alumina virava um paredao de ~60 m)
            const s = sdfCaixa(a, b, c);
            const L = Math.min(110, Math.max(30, Math.abs(c.nivel - h) * 1.8));
            if (s < L) h = h + (c.nivel - h) * suave(L, 0, s);
        }
        for (const v of viasXY) {
            if (!v.corta) continue;
            const r = pertoVia(px, py, v.xy);
            const meio = v.larg / 2;
            const borda = v.tipo === "trem" ? Math.min(70, Math.max(26, Math.abs(r.h - h) * 2.2)) : Math.min(60, Math.max(16, Math.abs(r.h - h) * 1.2));   // trem: corte largo e liso
            if (r.d < meio + borda) h = h + (r.h - 0.2 - h) * suave(meio + borda, meio + (v.tipo === "trem" ? 6 : 1), r.d);
        }
        return h;
    };
    for (const lg of lagos) {
        const c = XY(lg.a, lg.b);
        lg.nivel = semLagos(c.x, c.y) - 1.2;
    }
    const alturaChao = (px: number, py: number): number => {
        if (!op.terreno) return 0;
        let h = semLagos(px, py);
        const [a, b] = AB(px, py);
        for (const lg of lagos) {
            const dl = dLago(lg, a, b);
            if (dl < 1) h = Math.min(h, lg.nivel - 3 * (1 - dl * dl) - 0.4);
            else if (dl < 1.6) h = h + (lg.nivel + 0.5 - h) * suave(1.6, 1.0, dl);
        }
        return h;
    };
    // altura "de objeto" (inclui os degraus do morro)
    const altura = (px: number, py: number): number => {
        const h = alturaChao(px, py);
        if (!op.terreno) return h;
        const [a, b] = AB(px, py);
        const m = morro(a, b);
        return m > 0 ? Math.max(h, hBaseMorro + m) : h;
    };

    // ---------------- malha do terreno ----------------
    const C = XY(Math.max(LA, WB) / 2, Math.max(LB, WA) / 2);
    const tam = Math.max(LA, LB) + 200;
    const ext = tam + 9000;
    const meio = tam / 2 + 900;
    const seg = 400;
    const geo = new THREE.PlaneGeometry(2, 2, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const mapa = (t: number) => Math.sign(t) * (meio * Math.abs(t) + (ext / 2 - meio) * Math.pow(Math.abs(t), 5));
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
        pos.setX(i, C.x + mapa(pos.getX(i)));
        pos.setZ(i, -C.y + mapa(pos.getZ(i)));
    }
    const cores = new Float32Array(pos.count * 3);
    const col = (h: string) => new THREE.Color(h);
    const cPlat = col("#c9c7c0"), cPlat2 = col("#b9b7b0"), cGrama = col("#8cbf5f"), cGrama2 = col("#79b152"), cFuligem = col("#9d9b95"), cBerma = col("#6f9f4e");
    const cTerra = col("#c99a63"), cConcreto = col("#bdbab1"), cRocha = col("#a5927c"), cTopo = col("#bcd486");
    const cMata = col("#2f7d3c"), cMata2 = col("#3a8c45"), cLonge = col("#4b9150"), cAreia = col("#eadb9f");
    const cDep = col("#c4673f"), cDep2 = col("#b5583a"), cDepTalude = col("#9a4530");
    const c = new THREE.Color();
    const hs = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), py = -pos.getZ(i);
        hs[i] = alturaChao(px, py);
        pos.setY(i, hs[i]);
    }
    for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i), py = -pos.getZ(i), h = hs[i];
        const d = dist(px, py);
        const [a, b] = AB(px, py);
        const e = 2.5;
        const incl = op.terreno ? Math.hypot(alturaChao(px + e, py) - alturaChao(px - e, py), alturaChao(px, py + e) - alturaChao(px, py - e)) / (2 * e) : 0;
        const mata = fbm(px / 230, py / 230, 11, 3);
        if (d <= 2) { c.copy(cPlat).lerp(cPlat2, 0.5 + 0.5 * fbm(px / 70, py / 70, 3, 2)); c.lerp(cFuligem, 0.45 * suave(0.15, 0.6, fbm(px / 38, py / 38, 13, 2))); }   // concreto com manchas
        else {
            c.copy(cGrama).lerp(cGrama2, 0.5 + 0.5 * fbm(px / 90, py / 90, 5, 2));
            const mt = suave(8, 40, montanha(a, b));   // montanha da alumina: encosta toda de mata
            const face = suave(0.3, 0.55, incl) * (1 - mt);
            if (face > 0) c.lerp(b > LB + 60 ? cGrama2.clone().multiplyScalar(0.85) : Math.min(a, b) < 0 && b > 0.3 * LB ? cConcreto : cTerra, face);   // lado da cidade: talude gramado
            // bermas: faixas de grama a cada 15 m de distancia da plataforma, nos taludes (sem degrau na malha)
            if (d > 6 && d < 118 && incl > 0.12 && (d % 15) < 3.2) c.lerp(cBerma, 0.75 * suave(0.12, 0.25, incl) * (1 - mt));
            if (d > 90 && incl < 0.42) c.lerp(mata > -0.1 ? cMata : cMata2, suave(90, 170, d) * (0.55 + 0.45 * suave(-0.3, 0.2, mata)));
            if (mt > 0) c.lerp(mata > 0 ? cMata : cMata2, mt * 0.9);
            const rd = rDep(a, b);
            if (rd < 1.08) c.copy(incl > 0.3 ? cDepTalude : cDep).lerp(cDep2, 0.5 + 0.5 * fbm(px / 60, py / 60, 29, 2));
            if (d > 900) c.lerp(cLonge, suave(900, 2200, d));
            if (noTopo(a, b)) c.copy(cTopo);
            else { const mm = morro(a, b); if (mm > 0.5) c.lerp(mata > 0 ? cMata : cMata2, 0.75 * suave(0.5, 6, mm)); }
        }
        for (const cx of caixas) if (sdfCaixa(a, b, cx) < 0) c.copy(col(cx.cor));
        for (const lg of lagos) { const dl = dLago(lg, a, b); if (dl < 1.25 && dl > 0.9) c.copy(lg.borda ? col(lg.borda) : lg.areia ? col(lg.areia) : cAreia); }
        cores[i * 3] = c.r; cores[i * 3 + 1] = c.g; cores[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(cores, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const chao = new THREE.Mesh(geo, toon(0xffffff, { vertexColors: true }));
    chao.receiveShadow = true;
    grp.add(chao);

    // corte do mirante: faixa reta de degraus ao longo da S04 (talude cinza + bermas), igual a foto
    if (op.terreno) {
        const perfil: { s: number; h: number }[] = [{ s: -3, h: -0.6 }];
        for (let k = 0; k < DEG_M; k++) perfil.push({ s: 14 * k, h: ALT_M * k }, { s: 14 * k + 4, h: ALT_M * (k + 1) });
        perfil.push({ s: S_TOP + 4, h: H_M });
        const cFace = [new THREE.Color("#5f6863"), new THREE.Color("#566059")], cBerma = new THREE.Color("#7f8f6c"), cGr = new THREE.Color("#7fb35a");
        const hV = (j: number, b: number): number => {
            const p = perfil[j], w = wCorte(b);
            return inBM(b) * declM(Math.max(p.s, 0)) * (w * p.h + (1 - w) * natM(Math.max(p.s, 0))) + (p.s < 0 ? -0.6 : 0);
        };
        const pos2: number[] = [], corA: number[] = [], lp: number[] = [];
        const passo = 6;
        for (let b = B0C - 40; b < B1C + 40; b += passo) {
            const b2 = b + passo;
            if (wCorte(b) < 0.02 && wCorte(b2) < 0.02) continue;
            const w = wCorte(b + passo / 2);
            for (let j = 0; j + 1 < perfil.length; j++) {
                const face = perfil[j + 1].h > perfil[j].h;
                const cc = (face ? cFace[(j >> 1) % 2] : cBerma).clone().lerp(cGr, 1 - w);
                const A = XY(A_CUT + perfil[j].s, b), B = XY(A_CUT + perfil[j].s, b2), Cc = XY(A_CUT + perfil[j + 1].s, b2), Dd = XY(A_CUT + perfil[j + 1].s, b);
                const hA = hV(j, b), hB = hV(j, b2), hC = hV(j + 1, b2), hD = hV(j + 1, b);
                for (const [P, h] of [[A, hA], [B, hB], [Cc, hC], [A, hA], [Cc, hC], [Dd, hD]] as [V2, number][]) {
                    const v = v3(P.x, P.y, h); pos2.push(v.x, v.y, v.z); corA.push(cc.r, cc.g, cc.b);
                }
                if (face && w > 0.6) for (const jj of [j, j + 1]) {
                    const va = v3(XY(A_CUT + perfil[jj].s, b).x, XY(A_CUT + perfil[jj].s, b).y, hV(jj, b) + 0.05);
                    const P2 = XY(A_CUT + perfil[jj].s, b2), vb = v3(P2.x, P2.y, hV(jj, b2) + 0.05);
                    lp.push(va.x, va.y, va.z, vb.x, vb.y, vb.z);
                }
            }
        }
        const gm = new THREE.BufferGeometry();
        gm.setAttribute("position", new THREE.Float32BufferAttribute(pos2, 3));
        gm.setAttribute("color", new THREE.Float32BufferAttribute(corA, 3));
        gm.computeVertexNormals();
        const mm = new THREE.Mesh(gm, toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
        mm.castShadow = true; mm.receiveShadow = true;
        grp.add(mm);
        const gl = new THREE.BufferGeometry();
        gl.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
        grp.add(new THREE.LineSegments(gl, new THREE.LineBasicMaterial({ color: COR_CONTORNO, transparent: true, opacity: 0.3 })));
        // drenagem: canaleta descendo o corte (como na foto)
        for (const bd of [B0C + 0.3 * (B1C - B0C), B0C + 0.72 * (B1C - B0C)]) {
            for (let k = 0; k < DEG_M; k++) {
                const P1 = XY(A_CUT + 14 * k, bd), P2 = XY(A_CUT + 14 * k + 4, bd);
                const v1 = v3(P1.x, P1.y, ALT_M * k + 0.1), v2 = v3(P2.x, P2.y, ALT_M * (k + 1) + 0.1);
                const d = v2.clone().sub(v1);
                const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 8).translate(0, 0.5, 0), toon("#b9b6ae"));
                m.scale.set(1.6, d.length(), 0.6); m.position.copy(v1); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
                grp.add(m);
            }
        }
    }

    // agua
    if (op.terreno) {
        for (const lg of lagos) {
            let forma: THREE.BufferGeometry = new THREE.CircleGeometry(1, 64);
            if (lg.lobos) {
                const sh = new THREE.Shape();
                for (let k = 0; k <= 96; k++) {
                    const ang = k / 96 * Math.PI * 2;
                    const irr = 1 + 0.16 * ruido(Math.cos(ang) * 1.6 + lg.a * 0.01, Math.sin(ang) * 1.6, 41) + 0.13 * Math.sin(5 * ang + 0.7) + 0.07 * Math.sin(3 * ang + 2.1);
                    const x = Math.cos(ang) * irr * 0.97, y = Math.sin(ang) * irr * 0.97;
                    if (k === 0) sh.moveTo(x, y); else sh.lineTo(x, y);
                }
                forma = new THREE.ShapeGeometry(sh, 4);
            }
            const w = new THREE.Mesh(forma.rotateX(-Math.PI / 2),
                toon(lg.cor, { transparent: true, opacity: 0.95 }));
            const cc = XY(lg.a, lg.b);
            w.position.copy(v3(cc.x, cc.y, lg.nivel));
            const amp = lg.borda ? 0.98 : lg.lobos ? 1.0 : 1.06;
            w.scale.set(lg.ra * amp, 1, lg.rb * amp);
            w.rotation.y = angA + lg.rot;
            grp.add(w);
        }
    }

    // ---------------- vias (faixas por cima do chao) ----------------
    const fita = (xy: { x: number; y: number; h?: number }[], larg: number, cor: string, dy: number, fixo: boolean, deslocLateral = 0, tracejado = 0) => {
        const amostras: { x: number; y: number; h: number }[] = [];
        for (let i = 0; i + 1 < xy.length; i++) {
            const A = xy[i], B = xy[i + 1];
            const L = Math.hypot(B.x - A.x, B.y - A.y);
            const n = Math.max(1, Math.ceil(L / 5));
            for (let k = 0; k < n; k++) {
                const t = k / n;
                const x = A.x + (B.x - A.x) * t, y = A.y + (B.y - A.y) * t;
                const hf = (A.h ?? 0) + ((B.h ?? 0) - (A.h ?? 0)) * t;
                amostras.push({ x, y, h: fixo ? hf : altura(x, y) });
            }
        }
        const Z = xy[xy.length - 1];
        amostras.push({ x: Z.x, y: Z.y, h: fixo ? (Z.h ?? 0) : altura(Z.x, Z.y) });
        const posA: number[] = [], idx: number[] = [];
        let acum = 0;
        for (let i = 0; i < amostras.length; i++) {
            const P = amostras[i];
            const Pn = amostras[Math.min(i + 1, amostras.length - 1)], Pp = amostras[Math.max(i - 1, 0)];
            let tx = Pn.x - Pp.x, ty = Pn.y - Pp.y;
            const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
            const nx = -ty, ny = tx;
            if (i > 0) acum += Math.hypot(P.x - amostras[i - 1].x, P.y - amostras[i - 1].y);
            const cx = P.x + nx * deslocLateral, cy = P.y + ny * deslocLateral;
            const hh = (op.terreno ? Math.max(P.h, altura(cx, cy)) : 0) + dy;
            const vL = v3(cx + nx * larg / 2, cy + ny * larg / 2, hh), vR = v3(cx - nx * larg / 2, cy - ny * larg / 2, hh);
            posA.push(vL.x, vL.y, vL.z, vR.x, vR.y, vR.z);
            if (i > 0) {
                const on = !tracejado || Math.floor(acum / tracejado) % 2 === 0;
                if (on) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(posA, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        const m = new THREE.Mesh(g, toon(cor, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        m.receiveShadow = true;
        grp.add(m);
    };
    for (const v of viasXY) {
        const fixo = v.pts.every(p => p[2] !== undefined) && !v.corta ? true : false;
        if (v.tipo === "rio") {
            fita(v.xy, v.larg + 3, "#6f8a55", 0.18, false);
            fita(v.xy, v.larg, "#2b6b6a", 0.26, false);
        } else if (v.tipo === "terra") {
            fita(v.xy, v.larg + 1.6, "#a8865f", 0.2, false);
            fita(v.xy, v.larg, "#c3a072", 0.3, false);
        } else if (v.tipo === "trem") {
            fita(v.xy, v.larg, "#8d7a62", 0.25, false);
            fita(v.xy, 0.5, "#3b3f46", 0.45, false, 0.8);
            fita(v.xy, 0.5, "#3b3f46", 0.45, false, -0.8);
        } else {
            // dentro da fabrica e concreto (cinza claro com guia mais escura); estrada publica = asfalto cinza medio
            const estrada = v.tipo === "estrada";
            fita(v.xy, v.larg + 1.4, estrada ? "#e9e6de" : "#9a9c9c", 0.2, fixo);
            fita(v.xy, v.larg, estrada ? "#7d838b" : v.tipo === "rua" ? "#d2d2cd" : "#c6c6c0", 0.3, fixo);
            if (v.tipo !== "rua") fita(v.xy, 0.45, estrada ? "#f4d35e" : "#f2c230", 0.4, fixo, 0, 6);
            else fita(v.xy, 0.3, "#f7f5ee", 0.38, fixo, 0, 4);
        }
    }

    // ---------------- helpers de construcao ----------------
    const caixaGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const cilGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 14).translate(0, 0.5, 0);
    const coneGeo = new THREE.ConeGeometry(0.5, 1, 14).translate(0, 0.5, 0);
    const pecas: { grupo: THREE.Object3D; pid: number | null }[] = [];
    // bloco em coordenadas (a, b) alinhado ao braco escolhido
    const bloco = (a: number, b: number, w: number, l: number, h: number, cor: string, ang: number, h0?: number, comBorda = true, pid: number | null = null): THREE.Group => {
        const P = XY(a, b);
        const g = new THREE.Group();
        const y0 = h0 ?? (op.terreno ? altura(P.x, P.y) : 0);
        g.position.copy(v3(P.x, P.y, y0));
        g.rotation.y = ang + Math.PI / 2;
        const m = new THREE.Mesh(caixaGeo, toon(cor));
        m.scale.set(w, h, l);
        m.castShadow = true; m.receiveShadow = true;
        g.add(m);
        if (comBorda) {
            const ln = contorno(new THREE.BoxGeometry(w, h, l).translate(0, h / 2, 0), 0.55);
            g.add(ln);
        }
        grp.add(g);
        pecas.push({ grupo: g, pid });
        return g;
    };
    const cilindro = (P: V2, r: number, h: number, cor: string, y0: number, cone = 0, pid: number | null = null): THREE.Group => {
        const g = new THREE.Group();
        g.position.copy(v3(P.x, P.y, y0));
        const m = new THREE.Mesh(cilGeo, toon(cor));
        m.scale.set(r * 2, h, r * 2); m.castShadow = true;
        g.add(m);
        const ln = contorno(new THREE.CylinderGeometry(r, r, h, 14).translate(0, h / 2, 0), 0.45, 40);
        g.add(ln);
        if (cone > 0) {
            const k = new THREE.Mesh(coneGeo, toon(cor));
            k.scale.set(r * 2.04, cone, r * 2.04); k.position.y = h; k.castShadow = true;
            g.add(k);
        }
        grp.add(g);
        pecas.push({ grupo: g, pid });
        return g;
    };
    // galpaozinho (TP e afins): parede + telhado de duas aguas (estilo 0) ou shed / dente de serra (estilo 1)
    const galpaozinho = (a: number, b: number, w: number, l: number, h: number, y0: number, estilo: number, cor = "#e3e7ec", corTeto = "#b8c3cf"): void => {
        bloco(a, b, w, l, h, cor, angB, y0);
        const P = XY(a, b);
        const g = new THREE.Group();
        g.position.copy(v3(P.x, P.y, y0 + h));
        g.rotation.y = angB + Math.PI / 2;
        if (estilo === 0) {
            const th = 0.3, aba = (w / 2 + 0.6) / Math.cos(th);
            for (const lado of [-1, 1]) {
                const m = new THREE.Mesh(caixaGeo, toon(corTeto));
                m.scale.set(aba, 0.45, l + 1.2);
                m.position.set(lado * w / 4, (w / 4) * Math.tan(th) - 0.15, 0);
                m.rotation.z = -lado * th;
                m.castShadow = true;
                g.add(m);
            }
        } else {
            const passo = 8, hD = 2.6, n = Math.max(1, Math.floor((l - 1) / passo));
            const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(passo, 0), new THREE.Vector2(passo, hD)]);
            const geo = new THREE.ExtrudeGeometry(sh, { depth: w - 0.6, bevelEnabled: false }).rotateY(-Math.PI / 2).translate((w - 0.6) / 2, 0, 0);
            const im = new THREE.InstancedMesh(geo, toon(corTeto), n);
            const vid = new THREE.InstancedMesh(new THREE.BoxGeometry(w - 1, hD * 0.8, 0.2).translate(0, hD * 0.42, 0), toon("#7fa9c9"), n);
            const m4 = new THREE.Matrix4(), off = -l / 2 + (l - n * passo) / 2;
            for (let k = 0; k < n; k++) {
                m4.makeTranslation(0, 0, off + k * passo); im.setMatrixAt(k, m4);
                m4.makeTranslation(0, 0, off + (k + 1) * passo - 0.12); vid.setMatrixAt(k, m4);
            }
            im.castShadow = true;
            g.add(im, vid);
        }
        grp.add(g);
    };
    const arvore = (a: number, b: number, y0: number, r = 4): void => {
        const P = XY(a, b);
        cilindro(P, r * 0.12, r * 0.9, "#7a5a3a", y0);
        const copa = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), toon("#3f9a4a"));
        copa.position.copy(v3(P.x, P.y, y0 + r * 1.5));
        copa.castShadow = true;
        grp.add(copa);
    };
    const fumaca = (P: V2, y: number) => {
        const r = rng(Math.round(P.x * 7 + P.y * 13));
        for (let k = 0; k < 4; k++) {
            const s = 3 + k * 1.6 + r() * 1.2;
            const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), toon("#ffffff", { transparent: true, opacity: 0.78 - k * 0.15 }));
            m.scale.setScalar(s);
            m.position.copy(v3(P.x + k * 3.5 + r() * 2, P.y + k * 1.5, y + 3 + k * 4.2));
            grp.add(m);
        }
    };

    // ---------------- filtros de gas (GTC) e silos entre os pares de galpoes ----------------
    const grupos = [q.gA, q.gB].filter(g => g.length);
    for (const g of grupos) {
        const usados = new Set<Predio>();
        const lat = (p: Predio, q2: Predio) => (q2.x - p.x) * p.nx + (q2.y - p.y) * p.ny;
        const ax = (p: Predio, q2: Predio) => (q2.x - p.x) * p.ux + (q2.y - p.y) * p.uy;
        for (const p of g) {
            if (usados.has(p)) continue;
            let par: Predio | null = null, melhor = Infinity;
            for (const o of g) {
                if (o === p || usados.has(o)) continue;
                const t = Math.abs(lat(p, o)), s0 = ax(p, o);
                if (t > p.largura * 0.5 && t - p.largura < 22 && Math.abs(s0) < p.comp * 0.5 && t < melhor) { melhor = t; par = o; }
            }
            let centroT: number, larg: number;
            if (par) {
                usados.add(par);
                const gap = melhor - p.largura;
                centroT = p.largura / 2 + gap / 2;
                larg = Math.max(8, gap * 0.9);
            } else {
                centroT = -(p.largura / 2 + 9);
                larg = 10;
            }
            usados.add(p);
            const comp = par ? Math.min(p.comp, par.comp) : p.comp;
            const sinal = par && lat(p, par) < 0 ? -1 : 1;
            const ponto = (s: number, t: number): V2 => ({ x: p.x + p.ux * s + p.nx * t * sinal, y: p.y + p.uy * s + p.ny * t * sinal });
            const ang = Math.atan2(p.uy, p.ux);
            const [aBase, bBase] = AB(p.x, p.y);
            void aBase; void bBase;
            for (const fr of [0.2, 0.5, 0.8]) {
                const P = ponto(comp * fr, centroT);
                const [a, b] = AB(P.x, P.y);
                bloco(a, b, larg, 30, 19, "#3f8fe0", ang, 0, true, p.id);
                for (const dx of [-1, 1]) for (const dz of [-1, 0, 1]) {
                    const Q = ponto(comp * fr + dz * 9, centroT + dx * Math.min(2.6, larg * 0.25));
                    cilindro(Q, 2.3, 9, "#2f74c9", 19, 1.5, p.id);
                }
                const S = ponto(comp * fr + 19, centroT);
                cilindro(S, 2.4, 62, "#e8ebef", 0, 0, p.id);
                cilindro(S, 2.5, 4, "#e03b3b", 56, 0, p.id);
                if (fr === 0.5) fumaca(S, 62);
            }
            // silos de alumina na cabeceira
            for (const dt of [-6.5, 6.5]) {
                const P = ponto(-16, centroT + dt);
                cilindro(P, 6.5, 26, "#4b9be8", 0, 6, p.id);
            }
        }
    }

    // ---------------- subestacao, galpoes oeste, fabrica leste, patio sul ----------------
    if (op.terreno) {
        // subestacao: transformadores + portico + torres de linha
        const s = caixas[0];
        for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
            const a = s.a0 + 25 + i * (s.a1 - s.a0 - 50) / 4, b = s.b0 + 30 + j * 38;
            bloco(a, b, 7, 9, 6, j === 1 ? "#7c8a96" : "#8e9ba6", angA, 0);
            bloco(a, b + 15, 3, 3, 3.5, "#b3bcc6", angA, 0);
        }
        const torre = (P: V2, y0: number) => {
            const g = new THREE.Group();
            g.position.copy(v3(P.x, P.y, y0));
            const corpo = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 3.2, 34, 4, 1, true).translate(0, 17, 0), toon("#9aa3ad", { wireframe: true }));
            const braco = new THREE.Mesh(new THREE.BoxGeometry(16, 0.8, 0.8).translate(0, 31, 0), toon("#9aa3ad"));
            g.add(corpo, braco);
            grp.add(g);
            return v3(P.x, P.y, y0 + 31);
        };
        const topos: THREE.Vector3[] = [];
        for (let k = 0; k < 5; k++) {
            const P = XY(0.46 * LA + k * 70 - 40, -200 - k * 110);
            topos.push(torre(P, altura(P.x, P.y)));
        }
        const fios = new THREE.BufferGeometry();
        const fp: number[] = [];
        for (let k = 0; k + 1 < topos.length; k++) {
            for (const off of [-7, 0, 7]) {
                const A = topos[k].clone(), B = topos[k + 1].clone();
                A.x += off * 0.6; B.x += off * 0.6;
                for (let t = 0; t < 10; t++) {
                    const p1 = A.clone().lerp(B, t / 10), p2 = A.clone().lerp(B, (t + 1) / 10);
                    p1.y -= Math.sin(Math.PI * t / 10) * 6; p2.y -= Math.sin(Math.PI * (t + 1) / 10) * 6;
                    fp.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
                }
            }
        }
        fios.setAttribute("position", new THREE.Float32BufferAttribute(fp, 3));
        grp.add(new THREE.LineSegments(fios, new THREE.LineBasicMaterial({ color: 0x2d3440 })));

        // galpoes oeste (fundicao / lingotamento)
        const w = caixas[1];
        void w;   // conteudo (patio de tarugos, balanca, sucata) desenhado na secao das fotos de satelite

        // refinaria de alumina em cima da montanha (plato no nivel ALT_ALU): tanques, silos, calcinacao e chamines
        const al = caixas[4];
        const A0 = al.a0 + 25, B0 = al.b0 + 25;
        for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) cilindro(XY(A0 + 12 + j * 30, B0 + 10 + i * 30), 11, 15, i % 2 ? "#e9edf1" : "#d6dde4", ALT_ALU, 2);
        for (let k = 0; k < 4; k++) cilindro(XY(A0 + 112, B0 + 10 + k * 15), 6, 30, "#b9c2cc", ALT_ALU, 4);
        bloco(A0 + 140, B0 + 70, 22, 80, 18, "#c9a27a", angB, ALT_ALU);
        for (let k = 0; k < 3; k++) { const P = XY(A0 + 100 + k * 14, B0 + 150); cilindro(P, 2.3, 52, "#e8ebef", ALT_ALU); cilindro(P, 2.4, 3, "#e03b3b", ALT_ALU + 47); }
        bloco(A0 + 20, B0 + 165, 45, 40, 11, "#e4e8ee", angB, ALT_ALU);
        bloco(A0 + 70, B0 + 190, 30, 24, 8, "#d4dce6", angB, ALT_ALU);

        // ---- mais refinaria no resto do plato (do lado e atras das Painel's 70/90): decantadores, filtros, digestores,
        // precipitadores e tubovias; no fundo, perto do virador, o moinho de bolas ----
        const tubo = (a1: number, b1: number, a2: number, b2: number, y: number, r: number, cor: string): void => {
            const P1 = XY(a1, b1), P2 = XY(a2, b2);
            const p1 = v3(P1.x, P1.y, y), p2 = v3(P2.x, P2.y, y);
            const d = p2.clone().sub(p1);
            const m = new THREE.Mesh(cilGeo, toon(cor));
            m.scale.set(r * 2, d.length(), r * 2);
            m.position.copy(p1);
            m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
            m.castShadow = true;
            const g = new THREE.Group(); g.add(m); grp.add(g);
            pecas.push({ grupo: g, pid: null });
        };
        // tubovia: 3 tubos lado a lado em cima de suportes
        const tubovia = (a1: number, b1: number, a2: number, b2: number, y: number): void => {
            const L = Math.hypot(a2 - a1, b2 - b1), ua = (a2 - a1) / L, ub = (b2 - b1) / L;
            const cores = ["#9fb3c8", "#c8b27a", "#b9c2cc"];
            for (let k = 0; k < 3; k++) {
                const o = (k - 1) * 1.6;
                tubo(a1 - ub * o, b1 + ua * o, a2 - ub * o, b2 + ua * o, ALT_ALU + y + 0.8, 0.75, cores[k]);
            }
            const n = Math.max(1, Math.round(L / 18));
            for (let i = 0; i <= n; i++) {
                const a = a1 + (a2 - a1) * i / n, b = b1 + (b2 - b1) * i / n;
                bloco(a, b, 0.9, 6, y, "#8a96a3", Math.atan2(ub, ua) + Math.PI / 2, ALT_ALU, false);
            }
        };
        const R0 = LB + 395;
        // decantadores (largos e baixos, com borda)
        for (const k of [0, 1]) {
            cilindro(XY(-421, R0 + 18 + k * 36), 14, 4.5, "#c9d3dc", ALT_ALU);
            cilindro(XY(-421, R0 + 18 + k * 36), 12.5, 4.7, "#a9784f", ALT_ALU);   // lama vermelha dentro
        }
        // fileira de filtros (verticais com tampa conica)
        for (let k = 0; k < 6; k++) cilindro(XY(-387, R0 + 6 + k * 13), 3.6, 11, "#e4e9ee", ALT_ALU, 3);
        // digestores (altos)
        for (let k = 0; k < 4; k++) cilindro(XY(-421, R0 + 96 + k * 19), 5.2, 26, "#d6dde4", ALT_ALU, 2.5);
        for (let k = 0; k < 3; k++) cilindro(XY(-394, R0 + 104 + k * 22), 4, 18, "#bfc8d2", ALT_ALU, 2);
        // precipitadores (2 fileiras) atras das Painel's 70/90
        for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) cilindro(XY(-418 + j * 22, LB + 600 + i * 22), 8, 17, i ? "#e9edf1" : "#dfe5ec", ALT_ALU, 2);
        bloco(-312, LB + 612, 34, 40, 10, "#e4e8ee", angB, ALT_ALU);    // casa de filtros-prensa
        for (let k = 0; k < 4; k++) cilindro(XY(-292, LB + 597 + k * 10), 2.6, 14, "#c9d0d8", ALT_ALU, 2);
        // tubovias ligando tudo
        tubovia(-372, R0, -372, LB + 640, 9);
        tubovia(-440, LB + 588, -280, LB + 588, 9);
        tubovia(-372, R0 - 8, -300, R0 - 8, 9);
        tubo(-421, R0 + 18, -372, R0 + 18, ALT_ALU + 5, 0.9, "#9fb3c8");
        tubo(-421, R0 + 54, -372, R0 + 54, ALT_ALU + 5, 0.9, "#9fb3c8");
        // moinho de bolas no fundo do plato (lado do virador): tambores deitados em cima de base, motor, silo de minerio
        // e ciclones; galpao aberto (so a estrutura) pra ver os moinhos
        {
            const bm = LB + 678;
            bloco(-360, bm, 64, 46, 1.2, "#b8bfc7", angB, ALT_ALU);                         // laje
            for (const k of [-1, 1]) {
                const b = bm + k * 11;
                bloco(-382, b, 4, 6, 4.5, "#8f9aa6", angB, ALT_ALU + 1.2);                    // mancais
                bloco(-338, b, 4, 6, 4.5, "#8f9aa6", angB, ALT_ALU + 1.2);
                tubo(-386, b, -334, b, ALT_ALU + 8, 5.2, "#7f8c99");                          // tambor do moinho
                tubo(-390, b, -386, b, ALT_ALU + 8, 3.2, "#6d7a87");                          // boca de alimentacao
                tubo(-334, b, -328, b, ALT_ALU + 8, 6.0, "#5f6b77");                          // coroa
                bloco(-322, b, 7, 6, 6, "#3f6fb0", angB, ALT_ALU + 1.2);                      // motor
            }
            // estrutura do galpao aberto: pilares e cobertura
            for (const da of [-30, -10, 10, 30]) for (const db of [-21, 21]) bloco(-360 + da, bm + db, 1.2, 1.2, 20, "#9aa5b1", angB, ALT_ALU, false);
            bloco(-360, bm, 64, 46, 0.8, "#c7ced6", angB, ALT_ALU + 20);
            // silo de minerio e ciclones
            cilindro(XY(-418, bm), 7, 18, "#a7a29a", ALT_ALU, 5);
            tubo(-411, bm, -390, bm - 11, ALT_ALU + 16, 1.2, "#6e7781");
            tubo(-411, bm, -390, bm + 11, ALT_ALU + 16, 1.2, "#6e7781");
            for (let k = 0; k < 4; k++) {
                const P = XY(-298 + (k % 2) * 7, bm - 5 + Math.floor(k / 2) * 10);
                cilindro(P, 1.8, 8, "#d3d9df", ALT_ALU + 8);
                const c = cilindro(P, 1.8, 0.01, "#d3d9df", ALT_ALU + 8, 4);
                c.rotation.x = Math.PI;                                                       // cone pra baixo
            }
            bloco(-298, bm, 16, 22, 8, "#9aa5b1", angB, ALT_ALU, false);                      // base dos ciclones
            tubovia(-372, LB + 640, -372, bm - 23, 9);                                        // moinho -> digestores
        }

        // portaria compacta (igual a foto): praca oval, predio comprido da portaria do lado, estacionamento,
        // muro que sai da portaria e sobe o morro, e as casas do outro lado do muro
        const branco = "#f4f6f8";
        {
            const Po = XY(OV_A, OV_B);
            const grama = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), toon("#7fbf62"));
            grama.position.copy(v3(Po.x, Po.y, 0.4)); grama.scale.set(OV_RA, 1, OV_RB); grama.rotation.y = angA; grama.receiveShadow = true;
            grp.add(grama);
            bloco(OV_A, OV_B, 3, 2 * OV_RA - 10, 0.12, "#e8e2d2", angA, 0.42, false);
            bloco(OV_A, OV_B, 3, 2 * OV_RB - 8, 0.12, "#e8e2d2", angB, 0.42, false);
            cilindro(Po, 7, 0.5, "#e8e2d2", 0.45);
            cilindro(Po, 4.5, 0.6, "#5aa6d6", 0.5);
            cilindro(Po, 1.4, 9, "#dfe4ea", 1.0, 2);
            for (let k = 0; k < 14; k++) { const t = k / 14 * Math.PI * 2; arvore(OV_A + (OV_RA - 10) * Math.cos(t), OV_B + (OV_RB - 9) * Math.sin(t), 0.45, 2.6); }
        }
        // predio da portaria: comprido e estreito, do lado da praca (faixa azul na fachada)
        bloco(OV_A + 8, OV_B + OV_RB + 26, 14, 104, 8, branco, angA, 0);
        bloco(OV_A + 8, OV_B + OV_RB + 18.8, 0.5, 98, 2.6, "#2f6fd1", angA, 3, false);
        for (const da of [-30, 0, 30]) bloco(OV_A + 8 + da, OV_B + OV_RB + 26, 5, 6, 1.4, "#c9ced6", angA, 8, false);
        // gramado com arvores entre o fim da subestacao e o muro
        // estacionamento do lado da portaria (ao norte)
        bloco(-2, B_MURO - 18, 36, 46, 0.25, "#c4c4be", angA, 0, false);
        {
            const rc = rng(55), cores = ["#e74c3c", "#3498db", "#ecf0f1", "#2c3e50", "#f39c12", "#95a5a6"];
            for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) if (rc() < 0.75) bloco(-24 + i * 9, B_MURO - 32 + j * 13, 4.4, 2, 1.5, cores[Math.floor(rc() * cores.length)], angA, 0.25, false);
        }
        // predio da diretoria (3 andares, faixas de janela azuis): saiu do lado da capela e foi pro lugar do laguinho sul
        {
            const dr = caixas[8];
            // predio da diretoria (torre de varios andares), laboratorio quimico e equipe de tecnologia, gramado na frente
            bloco(-222, LB + 92, 18, 22, 22, "#eef1f4", angB, dr.nivel);
            for (let k = 0; k < 6; k++) bloco(-222, LB + 92 - 11.2, 16, 0.4, 1.4, "#5b8fd6", angB, dr.nivel + 2 + k * 3.4, false);
            bloco(-230, LB + 45, 24, 26, 9, "#e3e7ec", angB, dr.nivel);                  // laboratorio quimico
            for (const k of [0, 1, 2]) cilindro(XY(-244, LB + 36 + k * 7), 1.4, 6, "#c9ced6", dr.nivel + 9);
            bloco(-206, LB + 112, 14, 22, 7, "#f4efe3", angB, dr.nivel);               // equipe de tecnologia
            bloco(-201, LB + 62, 8, 30, 0.15, "#86bd5e", angB, dr.nivel + 0.05, false);
            for (const b of [LB + 50, LB + 66]) arvore(-201, b, dr.nivel, 3);
        }
        // pontes: tabuleiro, guarda-corpo e pilares no corte da ferrovia
        for (const pt of PONTES) {
            const am = (pt.a0 + pt.a1) / 2, L = Math.abs(pt.a1 - pt.a0) + 4;
            bloco(am, pt.b, L, 11, 1.3, "#bdbbb4", angB, -1.2);
            for (const d of [-5.3, 5.3]) bloco(am, pt.b + d, L, 0.4, 1.1, "#e3e5e8", angB, 0.1, false);
            for (const a of [-167, -189]) bloco(a, pt.b, 2, 9, 9, "#a9a7a0", angB, -10.2, false);
        }
        {
        }
        // muro: sai da portaria e sobe o morro (acompanha o chao)
        for (let a = -40; a < WB + 270; a += 5) {
            const P = XY(a + 2.5, B_MURO);
            const hm = altura(P.x, P.y) - 0.3;
            bloco(a + 2.5, B_MURO, 1.2, 5.3, 4.2, "#d9d3c4", angA, hm, false);
            if ((Math.round(a) % 20) === 0) bloco(a + 2.5, B_MURO, 1.8, 1.8, 4.8, "#c4bca9", angA, hm, false);
        }
        // muro da Empresa na divisa de fora: sai da portaria, desce ao lado da ferrovia e vira pro lado do virador
        {
            const linha: [number, number][] = [[-142, OV_B + OV_RB + 30], [-164, LB + 300], [-163, LB + 600], [-172, LB + 735], [-215, LB + 822], [-300, LB + 852], [-430, LB + 864]];
            for (let i = 0; i + 1 < linha.length; i++) {
                const [a0, b0] = linha[i], [a1, b1] = linha[i + 1], L = Math.hypot(a1 - a0, b1 - b0);
                const ang = Math.atan2(XY(a1, b1).y - XY(a0, b0).y, XY(a1, b1).x - XY(a0, b0).x);
                for (let t = 2.5; t < L; t += 5) {
                    const a = a0 + (a1 - a0) * t / L, b = b0 + (b1 - b0) * t / L, P = XY(a, b);
                    const hm = altura(P.x, P.y) - 0.3;
                    bloco(a, b, 1.2, 5.3, 4.2, "#d9d3c4", ang, hm, false);
                    if ((Math.round(t) % 20) === 2) bloco(a, b, 1.8, 1.8, 4.8, "#c4bca9", ang, hm, false);
                }
            }
        }
        // casas: casas maiores, telhado de 4 aguas, jardim, garagem, arvore e carro
        {
            const rc = rng(88);
            const telhado = new THREE.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0);
            const casaEng = (a: number, b: number) => {
                const P = XY(a, b);
                const h0 = altura(P.x, P.y);
                const w = 11 + rc() * 3, l = 13 + rc() * 3;
                bloco(a, b, 22, 26, 0.15, "#8fc46a", angB, h0 - 0.05, false);
                bloco(a, b - 2, w, l, 4.4, ["#f3ead8", "#f6efe2", "#efe4cf", "#f7f3ea"][Math.floor(rc() * 4)], angB, h0);
                const tg = new THREE.Mesh(telhado, toon(["#c2683e", "#b85d36", "#cf7448"][Math.floor(rc() * 3)]));
                tg.position.copy(v3(P.x, P.y, h0 + 4.4)); tg.rotation.y = angB; tg.scale.set(w * 0.78, 3.2, l * 0.78);
                tg.castShadow = true; grp.add(tg); pecas.push({ grupo: tg, pid: null });
                bloco(a + 7, b + 9, 6, 6, 3, "#e9e2d2", angB, h0);
                if (rc() < 0.6) bloco(a + 7, b + 14, 2, 4.4, 1.5, ["#e74c3c", "#ecf0f1", "#2c3e50", "#95a5a6"][Math.floor(rc() * 4)], angB, h0 + 0.1, false);
                arvore(a - 8, b + 9, h0, 2.6 + rc());
            };
            const ruaG: [number, number][] = [[-10, B_MURO + 22], [40, B_MURO + 40], [WB - 10, B_MURO + 85], [WB + 150, B_MURO + 125]];
            const ruaM: [number, number][] = [[0, B_MURO + 120], [WB - 10, B_MURO + 85], [WB + 110, B_MURO + 150]];
            const ao = (pl: [number, number][], passo: number, lados: number[]) => {
                for (let i = 0; i + 1 < pl.length; i++) {
                    const [a0, b0] = pl[i], [a1, b1] = pl[i + 1], L = Math.hypot(a1 - a0, b1 - b0);
                    const ua = (a1 - a0) / L, ub = (b1 - b0) / L;
                    for (let t = 14; t < L - 8; t += passo) for (const lado of lados) {
                        const a = a0 + ua * t - ub * lado * 19, b = b0 + ub * t + ua * lado * 19;
                        if (b < B_MURO + 12) continue;
                        casaEng(a, b);
                    }
                }
            };
            ao(ruaG, 27, [-1, 1]);
            ao(ruaM, 30, [-1, 1]);
        }
        // virador de vagao (onde antes tava o deposito vermelho): predio em cima da ferrovia + vagoes + correia que sobe ate a alumina
        if (op.terreno) {
            const vd = caixas[6], NV = vd.nivel;
            const vA = -560, vB = LB + 882;   // virador mais longe (antes LB + 782)
            bloco(vA, vB, 30, 56, 24, "#8a9bad", angB + 0.2, NV);                                 // predio do virador (ferrovia passa por dentro)
            bloco(vA + 18, vB - 10, 14, 16, 30, "#7b8a99", angB + 0.2, NV);                       // torre de carga da correia
            bloco(vA - 40, vB + 50, 26, 34, 9, "#e4e8ee", angB, NV);                              // oficina / controle
            for (let k = 0; k < 6; k++) {                                                          // vagoes de bauxita esperando na linha (entre o vale e o virador)
                const t = (k + 0.5) / 6;
                const a = -262 + (-450 + 262) * t, b = LB + 845 + 33 * t;
                bloco(a, b, 3.1, 13, 3.4, "#8b3a2b", Math.atan2(XY(-450, LB + 878).y - XY(-262, LB + 845).y, XY(-450, LB + 878).x - XY(-262, LB + 845).x), -28.0 + 0.4 - 0.4 * t, false);
            }
            const rota: [number, number][] = [[vA + 18, vB - 10], [-505, LB + 560], [-445, LB + 440], [-400, LB + 345]];   // pelo lado de fora do plato (nao passa por cima das Painel's 70/90)
            const pts = rota.map(([a, b], i) => {
                const P = XY(a, b);
                return { P, h: i === 0 ? NV + 26 : Math.max(altura(P.x, P.y), i === rota.length - 1 ? ALT_ALU : -999) + 11 };
            });
            const mCorreia = toon("#d9dde2"), mPilar = toon("#8f9aa6"), mTorre = toon("#f2b134");
            for (let i = 0; i + 1 < pts.length; i++) {
                const A = pts[i], B = pts[i + 1];
                const dx = B.P.x - A.P.x, dy = B.P.y - A.P.y, L = Math.hypot(dx, dy);
                const ang = Math.atan2(dy, dx);
                // galeria da correia (caixa comprida inclinada)
                const ini = v3(A.P.x, A.P.y, A.h), fim = v3(B.P.x, B.P.y, B.h);
                const meio = ini.clone().add(fim).multiplyScalar(0.5);
                const gal = new THREE.Mesh(caixaGeo, mCorreia);
                gal.scale.set(ini.distanceTo(fim), 2.6, 3.2);
                gal.position.copy(meio); gal.position.y -= 1.3;
                gal.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), fim.clone().sub(ini).normalize());
                gal.castShadow = true;
                grp.add(gal);
                // pilares a cada ~30 m
                const n = Math.max(1, Math.floor(L / 30));
                for (let k = 1; k < n; k++) {
                    const t = k / n, x = A.P.x + dx * t, y = A.P.y + dy * t, hTop = A.h + (B.h - A.h) * t - 2.6, hb = altura(x, y);
                    if (hTop - hb < 1) continue;
                    const pl = new THREE.Mesh(caixaGeo, mPilar);
                    pl.scale.set(1.2, hTop - hb, 1.2);
                    pl.position.copy(v3(x, y, hb)); pl.rotation.y = -ang;
                    grp.add(pl);
                }
            }
            // torres de transferencia nas curvas
            for (let i = 1; i + 1 < pts.length; i++) {
                const { P, h } = pts[i], hb = altura(P.x, P.y);
                const t = new THREE.Mesh(caixaGeo, mTorre);
                t.scale.set(7, h - hb + 4, 7);
                t.position.copy(v3(P.x, P.y, hb)); t.castShadow = true;
                grp.add(t);
                grp.add(contorno(new THREE.BoxGeometry(7, h - hb + 4, 7).translate(P.x, hb + (h - hb + 4) / 2, -P.y), 0.5));
            }
        }

        // 2 tambores grandes (silos brancos com faixa azul e topo conico), perto da TP
        {
            const tb = caixas[7], ca = (tb.a0 + tb.a1) / 2, cb = (tb.b0 + tb.b1) / 2;
            for (const [da, db] of [[-20, -26], [20, 26]]) {
                const P = XY(ca + da, cb + db);
                cilindro(P, 15, 34, "#eef1f4", tb.nivel, 5);
                cilindro(P, 15.2, 3, "#2f6fd1", tb.nivel + 24);
            }
            bloco(ca + 30, cb - 25, 14, 22, 8, "#dfe4ea", angB, tb.nivel);
        }

        // TP (transformacao plastica): galpaozinhos enfileirados no nivel -30 (setor antigo = patio sul, setor novo = caixa 5)
        const encher = (cx: Caixa, semente: number, comContainer: boolean) => {
            const r = rng(semente);
            const passoA = 80, passoB = 190;   // naves grandes (laminacao/extrusao)
            const na = Math.floor((cx.a1 - cx.a0 - 30) / passoA), nb = Math.floor((cx.b1 - cx.b0 - 30) / passoB);
            const a0 = (cx.a0 + cx.a1) / 2 - (na - 1) * passoA / 2, b0 = (cx.b0 + cx.b1) / 2 - (nb - 1) * passoB / 2;
            for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
                const a = a0 + i * passoA, b = b0 + j * passoB;
                if (comContainer && i === na - 1 && j <= 1) {
                    // patio de containers (doca de estufagem)
                    const cores = ["#d94b3d", "#2f74c9", "#f2b134", "#2e9b45", "#e8ebef", "#8e44ad"];
                    for (let p = 0; p < 5; p++) for (let q = 0; q < 12; q++) {
                        const alt = 1 + Math.floor(r() * 3);
                        for (let z = 0; z < alt; z++) bloco(a - 24 + p * 12, b - 72 + q * 13, 2.6, 12, 2.6, cores[Math.floor(r() * cores.length)], angB, cx.nivel + z * 2.65, false);
                    }
                    continue;
                }
                const w = 64 + Math.floor(r() * 3) * 2, l = 166 + Math.floor(r() * 2) * 8;
                galpaozinho(a, b, w, l, 12 + r() * 4, cx.nivel, (i + j) % 4 === 3 ? 0 : 1, r() < 0.5 ? "#e6eaee" : "#dde3ea", r() < 0.5 ? "#b8c3cf" : "#a9b9c9");
            }
        };
        {
            const ps = caixas[3], rr = rng(61);
            const bA = ps.b0 + 15, bB = ps.b1 - 18;
            // naves da TP/extrusao (telhado em shed listrado), em 2 lances com uma rua no meio
            const bm = (bA + bB) / 2;
            for (const [a, w] of [[-268, 70], [-388, 66], [-460, 66]] as [number, number][]) {
                for (const [b0n, b1n] of [[bA, bm - 8], [bm + 8, bB]] as [number, number][]) {
                    if (a === -268 && b0n > bm) continue;   // lance perto da diretoria: predios menores (abaixo)
                    galpaozinho(a, (b0n + b1n) / 2, w, b1n - b0n, 13 + rr() * 3, ps.nivel, 1, rr() < 0.5 ? "#e6eaee" : "#dde3ea", "#b3bfcb");
                }
            }
            // almoxarifado central, GAF/manutencao predial e laboratorio de engenharia (menores, perto da diretoria)
            galpaozinho(-272, bm + 50, 62, 80, 11, ps.nivel, 0, "#e3e7ec", "#a9b9c9");          // almoxarifado central
            galpaozinho(-282, bm + 128, 40, 44, 9, ps.nivel, 0, "#eef1f4", "#b8c3cf");          // GAF / manutencao predial
            bloco(-246, bm + 128, 18, 30, 8, "#f4efe3", angB, ps.nivel);                        // laboratorio engenharia
            bloco(-258, bB - 6, 30, 18, 0.15, "#86bd5e", angB, ps.nivel + 0.05, false);         // gramado
            for (const b of [bB - 12, bB]) arvore(-246, b, ps.nivel, 3);
        }
        encher(caixas[5], 62, true);
    }

    // ---------------- veiculos (poucos): carros, caminhoes, tratores e empilhadeiras nas ruas da fabrica ----------------
    if (op.terreno) {
        const r = rng(314);
        const ruas = viasXY.filter(v => v.tipo === "rua" || v.tipo === "avenida");
        // tipo: 0 carro, 1 caminhao, 2 empilhadeira, 3 trator
        const veic: { x: number; y: number; ang: number; tipo: number; cor: number }[] = [];
        for (let k = 0; k < 95 && ruas.length; k++) {
            const v = ruas[Math.floor(r() * ruas.length)];
            const i = Math.floor(r() * (v.xy.length - 1));
            const A = v.xy[i], B = v.xy[i + 1], t = r();
            const ang = Math.atan2(B.y - A.y, B.x - A.x) + (r() < 0.5 ? Math.PI : 0);
            const lado = 1.8, u = r();
            const tipo = u < 0.45 ? 0 : u < 0.72 ? 1 : u < 0.9 ? 3 : 2;
            veic.push({ x: A.x + (B.x - A.x) * t - Math.sin(ang) * lado, y: A.y + (B.y - A.y) * t + Math.cos(ang) * lado, ang, tipo, cor: r() });
        }
        const coresCarro = ["#e74c3c", "#3498db", "#ecf0f1", "#2c3e50", "#16a085", "#f39c12"].map(h => new THREE.Color(h));
        const coresCaminhao = ["#d94b3d", "#2f74c9", "#f0f0ea", "#f2b134"].map(h => new THREE.Color(h));
        const nRodas = veic.filter(c => c.tipo === 3).length * 4;
        const corpo = new THREE.InstancedMesh(caixaGeo, toon(0xffffff), veic.length);
        const cab = new THREE.InstancedMesh(caixaGeo, toon(0xffffff), veic.length);
        const rodaGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 12).rotateX(Math.PI / 2);
        const rodas = new THREE.InstancedMesh(rodaGeo, toon(0x2b2f36), Math.max(1, nRodas));
        const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3();
        let kr = 0;
        const off = (c: { x: number; y: number; ang: number }, dl: number, dt: number) =>
            ({ x: c.x + Math.cos(c.ang) * dl - Math.sin(c.ang) * dt, y: c.y + Math.sin(c.ang) * dl + Math.cos(c.ang) * dt });
        veic.forEach((c, i) => {
            qt.setFromEuler(new THREE.Euler(0, c.ang, 0));
            if (c.tipo === 3) {
                // trator: capo verde + cabine envidracada + rodas grandes atras
                const P = off(c, 0.6, 0);
                m4.compose(v3(P.x, P.y, 0.9), qt, sc.set(3.4, 1.4, 1.6));
                corpo.setMatrixAt(i, m4); corpo.setColorAt(i, new THREE.Color("#2e9b45"));
                const Q = off(c, -0.9, 0);
                m4.compose(v3(Q.x, Q.y, 2.3), qt, sc.set(1.6, 1.6, 1.8));
                cab.setMatrixAt(i, m4); cab.setColorAt(i, new THREE.Color("#bfe3f5"));
                for (const [dl, dt, R] of [[-1.0, 1.25, 1.7], [-1.0, -1.25, 1.7], [1.5, 1.05, 1.0], [1.5, -1.05, 1.0]]) {
                    const W = off(c, dl, dt);
                    m4.compose(v3(W.x, W.y, R / 2 + 0.05), qt, sc.set(R, R, 0.6));
                    rodas.setMatrixAt(kr++, m4);
                }
                return;
            }
            const L = c.tipo === 1 ? 12 : c.tipo === 2 ? 3.6 : 5, W = c.tipo === 1 ? 3 : 2.2, H = c.tipo === 1 ? 3.6 : 1.5;
            m4.compose(v3(c.x, c.y, 0.35), qt, sc.set(L, H, W));
            corpo.setMatrixAt(i, m4);
            corpo.setColorAt(i, c.tipo === 2 ? new THREE.Color("#f4c20d") : c.tipo === 1 ? new THREE.Color("#dfe4ea") : coresCarro[Math.floor(c.cor * coresCarro.length) % coresCarro.length]);
            const dx = c.tipo === 1 ? L / 2 - 1.2 : 0;
            m4.compose(v3(c.x + Math.cos(c.ang) * dx, c.y + Math.sin(c.ang) * dx, 0.35 + H), qt, sc.set(c.tipo === 1 ? 2.4 : L * 0.55, c.tipo === 1 ? 1.4 : 1.1, W * 0.92));
            cab.setMatrixAt(i, m4);
            cab.setColorAt(i, c.tipo === 1 ? coresCaminhao[Math.floor(c.cor * coresCaminhao.length) % coresCaminhao.length] : new THREE.Color("#a9d6f5"));
        });
        rodas.count = kr;
        for (const im of [corpo, cab, rodas]) {
            im.instanceMatrix.needsUpdate = true;
            if (im.instanceColor) im.instanceColor.needsUpdate = true;
            im.castShadow = true;
            im.computeBoundingSphere();
            grp.add(im);
        }
    }

    // ---------------- vertice: predios de apoio e estacionamento nos espacos livres da plataforma ----------------
    if (op.terreno) {
        const r = rng(9);
        let n = 0;
        const livre = (P: V2, raio: number) => planta.predios.every(p => sdfPredio(P.x, P.y, p) > raio - folga + 18 + 6) && dist(P.x, P.y) < -raio;
        for (let a = 20; a < WB + 120 && n < 7; a += 34) {
            for (let b = 20; b < WA + 120 && n < 7; b += 34) {
                const P = XY(a, b);
                if (!livre(P, 26) || sdfCaixa(a, b, caixas[11]) < 16) continue;
                const tipo = n % 3;
                if (tipo === 2) {
                    bloco(a, b, 34, 22, 0.25, "#525a66", angB, 0.05, false);
                    const cores = ["#e74c3c", "#f1c40f", "#3498db", "#ecf0f1", "#2ecc71", "#9b59b6"];
                    for (let k = 0; k < 10; k++) bloco(a - 12 + (k % 5) * 6, b - 5 + Math.floor(k / 5) * 10, 2.2, 4.4, 1.6, cores[Math.floor(r() * cores.length)], angB, 0.3, false);
                } else bloco(a, b, 16 + r() * 10, 12 + r() * 8, 7 + r() * 5, tipo ? "#f4efe3" : "#e3ebf3", angB, 0);
                n++;
            }
        }
    }

    // ---------------- mirante (topo do morro) ----------------
    if (op.terreno) {
        const topoH = hBaseMorro + ALT_M * DEG_M;
        bloco(mAc + 8, mBc - 10, 22, 12, 7, "#f2efe6", angB, topoH);
        bloco(mAc - 16, mBc + 14, 16, 10, 6, "#e7e1d3", angB, topoH);
        const P = XY(mAc - 6, mBc - 26);
        // mastro com a bandeira do Brasil
        const H_MASTRO = 26, FW = 12, FH = FW * 0.7;
        cilindro(P, 2.2, 1.2, "#cfd5dc", topoH);
        cilindro(P, 0.45, H_MASTRO, "#eef1f4", topoH + 1.2);
        cilindro(P, 0.8, 0.8, "#d4a017", topoH + 1.2 + H_MASTRO);
        {
            const cv = document.createElement("canvas"); cv.width = 200; cv.height = 140;
            const c = cv.getContext("2d");
            if (c) {
                c.fillStyle = "#009c3b"; c.fillRect(0, 0, 200, 140);
                c.fillStyle = "#ffdf00"; c.beginPath(); c.moveTo(17, 70); c.lineTo(100, 12); c.lineTo(183, 70); c.lineTo(100, 128); c.closePath(); c.fill();
                c.fillStyle = "#002776"; c.beginPath(); c.arc(100, 70, 35, 0, Math.PI * 2); c.fill();
                c.strokeStyle = "#ffffff"; c.lineWidth = 6; c.beginPath(); c.arc(100, 148, 82, Math.PI * 1.32, Math.PI * 1.68); c.stroke();
            }
            const tex = new THREE.CanvasTexture(cv);
            const ban = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH, 8, 1), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
            const pos = ban.geometry.attributes.position as THREE.BufferAttribute;
            for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setZ(i, Math.sin((x / FW + 0.5) * Math.PI * 1.6) * 0.7 * (x / FW + 0.5)); }
            pos.needsUpdate = true;
            const gb = new THREE.Group();
            gb.position.copy(v3(P.x, P.y, topoH + 1.2 + H_MASTRO - FH / 2 - 0.3));
            gb.rotation.y = angB + 0.5;
            ban.position.x = FW / 2 + 0.45;
            gb.add(ban);
            grp.add(gb);
            pecas.push({ grupo: gb, pid: null });
        }
        // tanques azuis (como na foto)
        for (const k of [0, 1, 2]) cilindro(XY(mAc + 16 + k * 9, mBc + 16), 3.5, 7, "#3f8fe0", topoH, 2);
        // arvores nas bermas (menos do lado da rampa)
        const rr = rng(404);
        const naBerma = (k: number, t: number): [number, number] => {
            const r = 1 - k * PASSO_M - FACE_M - (PASSO_M - FACE_M) / 2;
            const cs = Math.cos(t), sn = Math.sin(t);
            return [mAc + mRa * r * Math.sign(cs) * Math.pow(Math.abs(cs), 2 / 2.6), mBc + mRb * r * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / 2.6)];
        };
        void naBerma;
        for (let k = 0; k < 0; k++) for (let i = 0; i < 9; i++) {
            const t = (i + rr() * 0.6) / 9 * Math.PI * 2;
            if (Math.abs(Math.atan2(Math.sin(t), Math.cos(t)) - Math.PI) < 0.45 || Math.abs(Math.atan2(Math.sin(t), Math.cos(t)) + Math.PI) < 0.45) continue;
            const [a, b] = naBerma(k, t);
            arvore(a, b, hBaseMorro + (k + 1) * ALT_M, 2.4 + rr() * 1.2);
        }
        // deck de observacao na borda virada pras salas (lado da rampa), com guarda-corpo, bancos e quiosque
        const rTop = 1 - (DEG_M - 1) * PASSO_M - FACE_M;
        const aD = A_CUT + S_TOP + 10, bD = mBc; void rTop;
        bloco(aD, bD, 12, 26, 0.6, "#a6784f", angB, topoH);                                  // piso de madeira
        bloco(aD - 6, bD, 0.4, 26, 1.2, "#e9edf1", angB, topoH + 0.6, false);                 // guarda-corpo
        for (const db of [-13, 13]) bloco(aD, bD + db, 12, 0.4, 1.2, "#e9edf1", angB, topoH + 0.6, false);
        for (const db of [-7, 0, 7]) bloco(aD + 3, bD + db, 1.2, 4, 0.5, "#7a5a3a", angB, topoH + 0.6, false);   // bancos
        cilindro(XY(aD + 2, bD - 30), 5.5, 3.2, "#efe9dc", topoH);                            // quiosque
        cilindro(XY(aD + 2, bD - 30), 7, 0.4, "#b5654a", topoH + 3.2, 3);
        bloco((aD + mAc) / 2, mBc + 2, 2.5, 60, 0.15, "#e8e2d2", angA, topoH + 0.05, false);   // caminho ate os predios
        for (const [da, db] of [[30, -40], [42, 30], [-10, 45], [20, 52]]) arvore(mAc + da, mBc + db, topoH, 3);
    }

    // ---------------- ETAI, patio de materiais, subestacao oeste e patio de bauxita (fotos de satelite) ----------------
    if (op.terreno) {
        const r = rng(31);
        const meiaEsfera = new THREE.SphereGeometry(1, 18, 7, 0, Math.PI * 2, 0, Math.PI / 2);
        // monte alongado (pilha): comprimento ao longo de "ang"
        const monte = (a: number, b: number, comp: number, larg: number, h: number, cor: string, ang: number, y0: number) => {
            const P = XY(a, b);
            const m = new THREE.Mesh(meiaEsfera, toon(cor));
            m.position.copy(v3(P.x, P.y, y0)); m.rotation.y = ang + Math.PI / 2; m.scale.set(larg / 2, h, comp / 2);
            m.castShadow = true; m.receiveShadow = true;
            grp.add(m); pecas.push({ grupo: m, pid: null });
        };
        // subestacao de cada sala: transformadores/retificadores em fileira, porticos e a casa de comando
        for (const c of new Set(subsSalas.map(o => o.cx))) {
            const longA = (c.a1 - c.a0) > (c.b1 - c.b0);
            const lenL = longA ? c.a1 - c.a0 : c.b1 - c.b0, lenW = longA ? c.b1 - c.b0 : c.a1 - c.a0;
            const nL = Math.max(4, Math.floor(lenL / 13)), nW = Math.max(2, Math.floor((lenW - 14) / 16));
            for (let i = 0; i < nL; i++) for (let j = 0; j < nW; j++) {
                const t = (i + 0.5) / nL, u = (j + 0.5) / nW;
                const a = longA ? c.a0 + 4 + t * (c.a1 - c.a0 - 8) : c.a0 + 6 + u * (c.a1 - c.a0 - 20);
                const b = longA ? c.b0 + 6 + u * (c.b1 - c.b0 - 20) : c.b0 + 4 + t * (c.b1 - c.b0 - 8);
                bloco(a, b, 6, 7, 5.5, j === 0 ? "#7c8a96" : "#8e9ba6", angA, 0);
            }
            // portico ao longo do lado comprido, do lado oposto aos transformadores
            const pa = longA ? null : c.a1 - 6, pb = longA ? c.b1 - 6 : null;
            for (let i = 0; i < 3; i++) {
                const t = c.a0 + 6 + i * (c.a1 - c.a0 - 12) / 2, u = c.b0 + 6 + i * (c.b1 - c.b0 - 12) / 2;
                bloco(pa ?? t, pb ?? u, 1.1, 1.1, 14, "#9aa3ad", angA, 0, false);
            }
            if (longA) bloco((c.a0 + c.a1) / 2, c.b1 - 6, 0.9, c.a1 - c.a0 - 12, 0.8, "#9aa3ad", angA, 13.6, false);
            else bloco(c.a1 - 6, (c.b0 + c.b1) / 2, 0.9, c.b1 - c.b0 - 12, 0.8, "#9aa3ad", angB, 13.6, false);
            bloco(longA ? c.a1 - 9 : c.a0 + 9, longA ? c.b0 + 7 : c.b1 - 9, 10, 8, 4.5, "#eef1f4", angA, 0);   // casa de comando
        }
        // deposito de sucata de aluminio (entre a S05 e o mirante): fileiras de pilhas prateadas e fardos prensados
        {
            const m = caixas[11];
            const prata = ["#c3c8ce", "#b3b8bf", "#a9aeb5", "#cfd3d8", "#9ea3aa"];
            let n = 0;
            for (let a = m.a0 + 16; a < m.a1 - 14; a += 24) for (let b = m.b0 + 16; b < m.b1 - 40; b += 22) {
                monte(a + (r() - 0.5) * 4, b + (r() - 0.5) * 4, 18 + r() * 6, 13 + r() * 4, 3 + r() * 2.5, prata[n++ % prata.length], angA, 0);
            }
            // fardos prensados empilhados (perto do lado da S05)
            for (let i = 0; i < 9; i++) for (let j = 0; j < 2; j++) {
                const alt = 1 + Math.floor(r() * 3);
                for (let z = 0; z < alt; z++) bloco(m.a0 + 14 + i * 18, m.b1 - 26 + j * 10, 6, 6, 1.6, z % 2 ? "#aeb3b9" : "#c0c5cb", angA, z * 1.65, false);
            }
            bloco(m.a1 - 10, m.b0 + 10, 10, 12, 5, "#e3e7ec", angA, 0);   // guarita/balanca do deposito
        }
        // depois da portaria (foto): estacionamento de onibus azuis, estacionamento de carros, refeitorio e o campo com "Empresa"
        {
            const e = caixas[12];
            // onibus: fileiras de onibus azuis/brancos
            for (let i = 0; i < 4; i++) for (let j = 0; j < 9; j++) {
                if (r() < 0.12) continue;
                const a = e.a0 + 16 + i * 7, b = e.b0 + 18 + j * 15;
                bloco(a, b, 2.8, 12, 3.4, r() < 0.7 ? "#2f6fd1" : "#e8edf3", angB, 0.15, false);
                bloco(a, b, 2.9, 12.1, 0.3, "#f4f6f8", angB, 3.55, false);
            }
            // estacionamento de carros (2 bolsoes)
            const cores = ["#e74c3c", "#3498db", "#ecf0f1", "#2c3e50", "#f39c12", "#95a5a6", "#ecf0f1"];
            for (const [a0c, b0c] of [[e.a0 + 46, e.b0 + 12]] as [number, number][]) {
                bloco(a0c + 16, b0c + 55, 36, 112, 0.12, "#a9aaa6", angB, 0.05, false);
                for (let i = 0; i < 6; i++) for (let j = 0; j < 22; j++) if (r() < 0.78)
                    bloco(a0c + 3 + i * 6, b0c + 4 + j * 4.8, 4.2, 2, 1.4, cores[Math.floor(r() * cores.length)], angB, 0.15, false);
            }
            for (let b = e.b0 + 8; b < e.b0 + 130; b += 16) arvore(e.a0 + 90, b, 0, 2.8);
            // refeitorio: galpao grande de telhado bege
            galpaozinho(e.a0 + 50, e.b0 + 158, 40, 44, 8, 0, 0, "#ece6d8", "#cdb98f");
            bloco(e.a0 + 76, e.b0 + 158, 10, 20, 4, "#f4f6f8", angB, 0);
            // campo gramado com o nome da empresa escrito
            {
                const ac = e.a0 + 52, bc = e.b0 + 250;
                const cv = document.createElement("canvas"); cv.width = 256; cv.height = 256;
                const c2 = cv.getContext("2d");
                if (c2) {
                    c2.fillStyle = "#6fae4f"; c2.fillRect(0, 0, 256, 256);
                    c2.fillStyle = "#88c063"; for (let k = 0; k < 8; k++) c2.fillRect(0, k * 32, 256, 16);
                    c2.fillStyle = "#f4f6f8"; c2.font = "bold 92px sans-serif"; c2.textAlign = "center"; c2.textBaseline = "middle";
                    c2.save(); c2.translate(128, 128); c2.rotate(-Math.PI / 2); c2.fillText("ABC", 0, 0); c2.restore();
                }
                const P = XY(ac, bc);
                const pl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv) }));
                pl.position.copy(v3(P.x, P.y, 0.3)); pl.scale.set(56, 1, 60); pl.rotation.y = angA; pl.receiveShadow = true;
                grp.add(pl);
            }
        }
        // ETAI: em cima do mirante, na borda do corte (como na foto): 3 tanques, decantador redondo e casa de controle
        {
            const hT = hBaseMorro + ALT_M * DEG_M;
            const aC = A_CUT + S_TOP + 24, b0 = B0C + 18;
            const aguas = ["#7a6a45", "#4f7f5a", "#6b6a4a"];
            for (let k = 0; k < 3; k++) {
                bloco(aC, b0 + k * 30, 30, 26, 1.8, "#a7aaa8", angB, hT);
                bloco(aC, b0 + k * 30, 27, 23, 0.2, aguas[k], angB, hT + 1.65, false);
            }
            const Pd = XY(aC + 4, b0 + 104);
            cilindro(Pd, 11, 2.4, "#a9aeb4", hT);
            cilindro(Pd, 10, 0.2, "#5d7f6a", hT + 2.3);
            bloco(aC + 30, b0 + 10, 12, 14, 5, "#eef1f4", angB, hT);
        }
        // subestacao oeste (patio de manobra): fileiras de equipamentos, porticos e a casa de comando
        {
            const s2 = caixas[9];
            for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
                const a = s2.a0 + 18 + i * (s2.a1 - s2.a0 - 36) / 5, b = s2.b0 + 16 + j * 24;
                bloco(a, b, 6, 7, 5.5, j === 1 ? "#7c8a96" : "#8e9ba6", angA, 0);
                bloco(a, b + 9, 2, 2, 7, "#b3bcc6", angA, 0, false);
            }
            for (let j = 0; j < 3; j++) {
                const b = s2.b0 + 16 + j * 24;
                for (const a of [s2.a0 + 8, s2.a1 - 8]) bloco(a, b, 1.2, 1.2, 16, "#9aa3ad", angA, 0, false);
                bloco((s2.a0 + s2.a1) / 2, b, 1, s2.a1 - s2.a0 - 16, 0.8, "#9aa3ad", angA, 15.5, false);
            }
            bloco(s2.a1 - 16, s2.b1 - 8, 16, 10, 5, "#eef1f4", angA, 0);
        }
        // patio de bauxita do lado do virador: 2 pilhas compridas e o portico (empilhadeira/recuperadora)
        {
            const v = caixas[6];
            for (const [b, h] of [[LB + 812, 8], [LB + 838, 7]] as [number, number][]) monte((v.a0 + v.a1) / 2 - 6, b, v.a1 - v.a0 - 24, 20, h, b < LB + 820 ? "#b4552f" : "#c0643a", angA, v.nivel);
            const aP = v.a0 + 50;
            for (const b of [LB + 798, LB + 852]) bloco(aP, b, 2, 2, 16, "#f2b134", angA, v.nivel, false);
            bloco(aP, LB + 825, 3, 58, 2, "#f2b134", angB, v.nivel + 16, false);
        }
    }

    // ---------------- cidade, a leste ----------------
    const casasOk = (px: number, py: number, a: number, b: number): boolean => {
        if (b < LB + 200 || b > LB + 1100 || a < -420 || a > 0.9 * LA) return false;
        if (montanha(a, b) > 18 || rDep(a, b) < 1.2) return false;
        if (morro(a, b) > 1 && !(a > ENG.a0 && a < ENG.a1 && b > B_MURO)) return false;
        if (a > ENG.a0 - 15 && a < ENG.a1 + 15 && b > B_MURO - 10 && b < ENG.b1 + 15) return false;
        for (const cx of caixas) if (sdfCaixa(a, b, cx) < 18) return false;   // nada de casa em cima de plato/area da fabrica
        if (dist(px, py) < 25) return false;
        for (const lg of lagos) if (dLago(lg, a, b) < 1.4) return false;
        for (const v of viasXY) if (pertoVia(px, py, v.xy).d < v.larg / 2 + 5) return false;
        return true;
    };
    if (op.terreno) {
        const r = rng(77);
        const casas: { P: V2; h: number; w: number; l: number; alt: number; rot: number; c: number }[] = [];
        // estadio com pista de atletismo (na foto da cidade): lugar plano mais perto de a -180, b LB + 780
        let est: { a: number; b: number; h: number } | null = null;
        {
            let melhor = 1e9;
            for (let a = -330; a < 0.6 * LA; a += 30) for (let b = LB + 320; b < LB + 1020; b += 30) {
                const pts9 = [[0, 0], [40, 0], [-40, 0], [0, 62], [0, -62], [28, 44], [-28, 44], [28, -44], [-28, -44]];
                let ok = true, hmin = 1e9, hmax = -1e9;
                for (const [da, db] of pts9) {
                    const P = XY(a + da, b + db);
                    if (!casasOk(P.x, P.y, a + da, b + db)) { ok = false; break; }
                    const h = altura(P.x, P.y); hmin = Math.min(hmin, h); hmax = Math.max(hmax, h);
                }
                if (!ok || hmax - hmin > 3) continue;
                const dd = Math.hypot(a + 180, b - LB - 780);
                if (dd < melhor) { melhor = dd; est = { a, b, h: hmax }; }
            }
            if (est) {
                const P = XY(est.a, est.b);
                const oval = (ra: number, rb: number, cor: string, y: number) => {
                    const m = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), toon(cor));
                    m.position.copy(v3(P.x, P.y, y)); m.scale.set(ra, 1, rb); m.rotation.y = angA; m.receiveShadow = true; grp.add(m);
                };
                oval(37, 59, "#b5553a", est.h + 0.35);     // pista
                oval(27, 47, "#5fae4a", est.h + 0.45);     // campo
                bloco(est.a + 45, est.b, 9, 70, 5, "#d9dde2", angB, est.h);   // arquibancada
            }
        }
        let ia = 0;
        for (let a = -420; a < 0.9 * LA; a += 21, ia++) {
            let ib = 0;
            for (let b = LB + 200; b < LB + 1100; b += 21, ib++) {
                if (ia % 4 === 3 || ib % 5 === 4) continue;   // ruas da quadra
                const aa = a + (r() - 0.5) * 3, bb = b + (r() - 0.5) * 3;
                if (fbm(aa / 180, bb / 180, 21, 2) < -0.15 + 0.2 * r()) continue;
                if (est && Math.hypot((aa - est.a) / 50, (bb - est.b) / 72) < 1) continue;
                const P = XY(aa, bb);
                if (!casasOk(P.x, P.y, aa, bb)) continue;
                const h = altura(P.x, P.y);
                const e2 = 4;
                if (Math.abs(altura(P.x + e2, P.y) - h) + Math.abs(altura(P.x, P.y + e2) - h) > 3.5) continue;
                casas.push({ P, h, w: 8 + r() * 5, l: 9 + r() * 6, alt: 5 + r() * 2.5, rot: angB + (r() < 0.5 ? 0 : Math.PI / 2), c: r() });
                if (casas.length > 1100) break;
            }
            if (casas.length > 1100) break;
        }
        if (casas.length) {
            const paredes = ["#f7f1e3", "#fbe8c8", "#e8f1f7", "#f6d9c9", "#fff8ea", "#e6efd9"].map(h => new THREE.Color(h));
            const telhas = ["#c2502e", "#d07a4f", "#8f8a84", "#b5654a", "#7d8590", "#c98a5a"].map(h => new THREE.Color(h));
            const corpo = new THREE.InstancedMesh(caixaGeo, toon(0xffffff), casas.length);
            const tg = new THREE.CylinderGeometry(0.5, 0.5, 1, 3).rotateZ(Math.PI / 2).rotateX(Math.PI / 6).translate(0, 0.25, 0);
            const teto = new THREE.InstancedMesh(tg, toon(0xffffff), casas.length);
            const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3();
            casas.forEach((k, i) => {
                qt.setFromEuler(new THREE.Euler(0, k.rot, 0));
                m4.compose(v3(k.P.x, k.P.y, k.h - 0.3), qt, sc.set(k.w, k.alt, k.l));
                corpo.setMatrixAt(i, m4);
                corpo.setColorAt(i, paredes[Math.floor(k.c * paredes.length) % paredes.length]);
                m4.compose(v3(k.P.x, k.P.y, k.h - 0.3 + k.alt), qt, sc.set(k.w * 1.1, 4.2, k.l * 1.12));
                teto.setMatrixAt(i, m4);
                teto.setColorAt(i, telhas[Math.floor(k.c * 97) % telhas.length]);
            });
            for (const im of [corpo, teto]) {
                im.instanceMatrix.needsUpdate = true;
                if (im.instanceColor) im.instanceColor.needsUpdate = true;
                im.castShadow = true; im.receiveShadow = true;
                im.computeBoundingSphere();
                grp.add(im);
            }
        }
        // ruas da cidade: nas linhas de quadra sem casa, so onde tem bairro (mesmo criterio das casas, sem olhar as vias)
        const bairro = (a: number, b: number): boolean => {
            if (b < LB + 200 || b > LB + 1100 || a < -420 || a > 0.9 * LA) return false;
            if (montanha(a, b) > 18 || rDep(a, b) < 1.2 || fbm(a / 180, b / 180, 21, 2) < -0.1) return false;
            if ((morro(a, b) > 1 && hCasas(a, b) < 1) || (a > ENG.a0 - 15 && a < ENG.a1 + 15 && b > B_MURO - 10 && b < ENG.b1 + 15)) return false;
            if (est && Math.hypot((a - est.a) / 46, (b - est.b) / 68) < 1) return false;
            for (const cx of caixas) if (sdfCaixa(a, b, cx) < 18) return false;
            for (const lg of lagos) if (dLago(lg, a, b) < 1.4) return false;
            const P = XY(a, b);
            if (dist(P.x, P.y) <= 25) return false;
            const h = altura(P.x, P.y);   // morro ingreme (onde nao entra casa) tambem fica sem rua
            return Math.abs(altura(P.x + 6, P.y) - h) + Math.abs(altura(P.x, P.y + 6) - h) < 4;
        };
        const linha = (pts: [number, number][]) => {
            let run: { x: number; y: number }[] = [];
            const fecha = () => { if (run.length >= 3) fita(run, 6, "#b3b4af", 0.3, false); run = []; };
            for (const [a, b] of pts) { if (bairro(a, b)) run.push(XY(a, b)); else fecha(); }
            fecha();
        };
        for (let k = 0; ; k++) {
            const a = -420 + (4 * k + 3) * 21; if (a >= 0.9 * LA) break;
            const pts: [number, number][] = []; for (let b = LB + 200; b < LB + 1100; b += 10.5) pts.push([a, b]); linha(pts);
        }
        for (let k = 0; ; k++) {
            const b = LB + 200 + (5 * k + 4) * 21; if (b >= LB + 1100) break;
            const pts: [number, number][] = []; for (let a = -420; a < 0.9 * LA; a += 10.5) pts.push([a, b]); linha(pts);
        }
    }

    // ---------------- floresta ----------------
    if (op.floresta) {
        const r = rng(2026);
        const passo = 19;
        const raio = tam / 2 + 1700;
        const pts: { x: number; y: number; h: number; s: number; tipo: number; cor: number }[] = [];
        for (let gx = C.x - raio; gx < C.x + raio; gx += passo) {
            for (let gy = C.y - raio; gy < C.y + raio; gy += passo) {
                const px = gx + r() * passo, py = gy + r() * passo;
                const d = dist(px, py);
                if (d < 60 || Math.hypot(px - C.x, py - C.y) > raio) continue;
                const [a, b] = AB(px, py);
                if (noTopo(a, b) || noCorte(a, b)) continue;
                const mmo = morro(a, b);
                const mata = fbm(px / 230, py / 230, 11, 3);
                const terracos = suave(-5, -70, Math.min(a, b)) * (1 - suave(110, 150, d));
                let dens = suave(-0.35, 0.05, mata) * (1 - 0.92 * terracos);
                if (b > LB + 200 && b < LB + 1100 && a > -420 && a < 0.9 * LA && montanha(a, b) < 18) dens *= 0.12;   // cidade
                dens = Math.max(dens, 0.9 * suave(20, 50, montanha(a, b)));                                       // montanha fechada de mata
                const euc = d > 380 && montanha(a, b) < 18 && fbm(px / 420, py / 420, 57, 2) > 0.3 && !(b > LB + 200 && b < LB + 1100 && a > -420 && a < 0.9 * LA);
                if (euc) dens = 0.97;
                if (mmo > 1.5) dens = Math.max(dens, 0.88);
                if (a > ENG.a0 && a < ENG.a1 && b > B_MURO && b < ENG.b1) dens = 0.08;                                                                             // talhao de eucalipto (fechado)
                if (rDep(a, b) < 1.12) continue;                                                                 // deposito sem arvore
                if (r() > dens) continue;
                let bloqueado = false;
                for (const lg of lagos) if (dLago(lg, a, b) < 1.35) { bloqueado = true; break; }
                if (bloqueado) continue;
                for (const cx of caixas) if (sdfCaixa(a, b, cx) < (cx === caixas[8] ? 40 : 12)) { bloqueado = true; break; }   // diretoria: clareira maior
                if (bloqueado) continue;
                if (d < 700) for (const v of viasXY) if (pertoVia(px, py, v.xy).d < v.larg / 2 + 6) { bloqueado = true; break; }
                if (bloqueado) continue;
                const h = op.terreno ? altura(px, py) : 0;
                pts.push({ x: px, y: py, h, s: 6.5 + r() * 5.5, tipo: euc ? 2 : r() < 0.16 ? 1 : 0, cor: r() });
                if (pts.length > 22000) break;
            }
            if (pts.length > 22000) break;
        }
        // mata ciliar: arvores dos dois lados do corrego (as vias bloqueiam arvore perto, entao entram aqui)
        const faixaMata = [{ larg: 7, xy: ([[-190, 0.06 * LB], [-187, 0.28 * LB], [-192, 0.52 * LB], [-188, 0.76 * LB], [-191, LB + 18]] as [number, number][]).map(([a, b]) => XY(a, b)) }];
        for (const v of faixaMata) {
            for (let i = 0; i + 1 < v.xy.length; i++) {
                const A = v.xy[i], B = v.xy[i + 1], L = Math.hypot(B.x - A.x, B.y - A.y);
                const ux = (B.x - A.x) / L, uy = (B.y - A.y) / L;
                for (let t = 0; t < L; t += 8) for (const lado of [-1, 1]) {
                    const off = lado * (v.larg / 2 + 4 + r() * 6);
                    const px = A.x + ux * t - uy * off, py = A.y + uy * t + ux * off;
                    const [a, b] = AB(px, py);
                    let livre = true;
                    for (const cx of caixas) if (sdfCaixa(a, b, cx) < 6) { livre = false; break; }
                    if (livre) for (const w of viasXY) if (pertoVia(px, py, w.xy).d < w.larg / 2 + 3) { livre = false; break; }
                    if (livre) pts.push({ x: px, y: py, h: op.terreno ? altura(px, py) : 0, s: 5 + r() * 3, tipo: 0, cor: r() });
                }
            }
        }
        const paleta = ["#24713a", "#2f8040", "#3a8f47", "#1f6431", "#46a04f", "#2b7a3d"].map(h => new THREE.Color(h));
        const paletaEuc = ["#6f9a5e", "#7aa868", "#668f58", "#80ad6e"].map(h => new THREE.Color(h));
        const copa = new THREE.IcosahedronGeometry(1, 1);
        const pinho = new THREE.ConeGeometry(0.75, 2.4, 7).translate(0, 0.6, 0);
        const tronco = new THREE.CylinderGeometry(0.12, 0.16, 1, 5).translate(0, 0.5, 0);
        const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
        for (const tipo of [0, 1, 2]) {
            const lista = pts.filter(p => p.tipo === tipo);
            if (!lista.length) continue;
            const im = new THREE.InstancedMesh(tipo === 1 ? pinho : copa, toon(0xffffff), lista.length);
            lista.forEach((p, k) => {
                e.set(0, p.cor * 6.28, 0); qq.setFromEuler(e);
                if (tipo === 0) sc.set(p.s, p.s * (0.82 + p.cor * 0.3), p.s); else if (tipo === 2) sc.set(p.s * 0.42, p.s * 1.7, p.s * 0.42); else sc.set(p.s * 0.75, p.s * 1.25, p.s * 0.75);
                m.compose(v3(p.x, p.y, p.h + p.s * (p.tipo === 2 ? 1.9 : 0.95)), qq, sc);
                im.setMatrixAt(k, m);
                im.setColorAt(k, tipo === 2 ? paletaEuc[Math.floor(p.cor * paletaEuc.length) % paletaEuc.length] : paleta[Math.floor(p.cor * paleta.length) % paleta.length]);
            });
            im.instanceMatrix.needsUpdate = true;
            if (im.instanceColor) im.instanceColor.needsUpdate = true;
            im.castShadow = true;
            im.computeBoundingSphere();
            grp.add(im);
        }
        const it = new THREE.InstancedMesh(tronco, toon("#7a5636"), pts.length);
        pts.forEach((p, k) => { m.compose(v3(p.x, p.y, p.h - 0.5), new THREE.Quaternion(), sc.set(p.s * 0.5, p.s * 0.75, p.s * 0.5)); it.setMatrixAt(k, m); });
        it.instanceMatrix.needsUpdate = true;
        it.computeBoundingSphere();
        grp.add(it);
    }

    // pecas que somem no raio X do galpao (filtros e chamines do lado dele)
    for (const pc of pecas) {
        if (pc.pid === null) continue;
        const lst = porPredio.get(pc.pid) || [];
        pc.grupo.traverse(o => {
            const mt = (o as THREE.Mesh).material as THREE.Material;
            if (mt) { mt.transparent = true; lst.push(o); }
        });
        porPredio.set(pc.pid, lst);
    }

    // camera "foto aerea": de fora do vertice olhando pra dentro do V
    let vx = -(q.ua.x + q.ub.x), vy = -(q.ua.y + q.ub.y);
    const n = Math.hypot(vx, vy) || 1; vx /= n; vy /= n;
    void angB;
    return { altura, dist, quadro: q, dirVista: { x: vx, y: vy }, vertice: XY(0, 0), porPredio };
}

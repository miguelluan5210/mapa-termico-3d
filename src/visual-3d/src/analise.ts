"use strict";

// Modos de analise, classes de cor, vizinhanca e agrupamentos.
// Nada aqui inventa indicador: cada modo so le medidas que vieram do modelo e aplica faixas documentadas.

import { Posicao, TipoForno } from "./layout";

export interface Forno {
    idx: number;
    num: number;
    rotulo: string;
    sala: string;
    pos: Posicao | null;
    tipo: TipoForno;
    temp: number | null;
    zona: string;
    rec: number | null;
    tend: number | null;
    vaz: number | null;
    ultVaz: string;
    vazHoje: number | null;   // vazamentos com data de hoje (aviso ao abrir)
    status: string;
    vazPartida: number | null;
    situacao: string;
    zonas: (number | null)[] | null;
    extras: { nome: string; valor: string }[];
    destacado: boolean | null;
    // calculados
    atencao: boolean;
    vizinhos: number[];
    conc: number;
    cluster: number;
}

export type ModoId = "temp" | "rec" | "tend" | "vaz" | "status" | "cruz" | "conc";

export interface Classe { id: string; rotulo: string; cor: string; sev: number; }

export interface ConfigAnalise {
    lim250: number;
    lim300: number;
    incluir: boolean;        // true = ">=" (criterio da tela de Temperatura de Carcaca deste BI)
    corNormal: string;
    corAlerta: string;
    corCritico: string;
    corSemDado: string;
    tendNeutra: number;
    tendForte: number;
    raio: number;
    minAgr: number;
}

export interface ModoDef {
    id: ModoId;
    nome: string;
    descricao: (c: ConfigAnalise, periodo: string) => string;
    classes: (c: ConfigAnalise) => Classe[];
    classe: (f: Forno, c: ConfigAnalise) => Classe;
    alerta: (f: Forno, c: ConfigAnalise) => boolean;
    alertaTexto: (c: ConfigAnalise) => string;
    metrica: (f: Forno) => number;
    valorTexto: (f: Forno) => string;
}

export const fmt = (v: number | null | undefined, casas = 0): string =>
    v === null || v === undefined || !isFinite(v) ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: casas, minimumFractionDigits: 0 });

const sinal = (v: number | null): string => v === null ? "—" : (v > 0 ? "+" : "") + fmt(v, 0);

export function acimaDe(v: number | null, lim: number, incluir: boolean): boolean {
    if (v === null) return false;
    return incluir ? v >= lim : v > lim;
}

const op = (c: ConfigAnalise) => (c.incluir ? "≥" : ">");

function semAcento(s: string): string {
    return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

// classes do status atual = mesmas cores da medida [Cor_Status_Hex] do BI
const STATUS: { chave: string; rotulo: string; cor: string; sev: number }[] = [
    { chave: "vazado e nao remendado", rotulo: "Vazado e não remendado", cor: "#B90000", sev: 4 },
    { chave: "vazado e remendado", rotulo: "Vazado e remendado", cor: "#FE9666", sev: 3 },
    { chave: "anel monolitico integro", rotulo: "Anel monolítico íntegro", cor: "#0FD3E8", sev: 2 },
    { chave: "sem ocorrencias", rotulo: "Sem ocorrências", cor: "#000064", sev: 1 }
];
const STATUS_OUTRO: Classe = { id: "st_outro", rotulo: "Sem status", cor: "#808080", sev: 0 };

function classeStatus(f: Forno): Classe {
    const k = semAcento(f.status);
    const s = STATUS.find(x => x.chave === k);
    return s ? { id: "st_" + s.sev, rotulo: s.rotulo, cor: s.cor, sev: s.sev } : STATUS_OUTRO;
}

function classesTemp(c: ConfigAnalise): Classe[] {
    return [
        { id: "t3", rotulo: `${op(c)} ${fmt(c.lim300)} °C`, cor: c.corCritico, sev: 3 },
        { id: "t2", rotulo: `${op(c)} ${fmt(c.lim250)} °C`, cor: c.corAlerta, sev: 2 },
        { id: "t1", rotulo: `< ${fmt(c.lim250)} °C`, cor: c.corNormal, sev: 1 },
        { id: "t0", rotulo: "Sem medição", cor: c.corSemDado, sev: 0 }
    ];
}

const CL_REC: Classe[] = [
    { id: "r3", rotulo: "4 ou mais", cor: "#C92A2A", sev: 3 },
    { id: "r2", rotulo: "2 a 3", cor: "#F08C00", sev: 2 },
    { id: "r1", rotulo: "1", cor: "#FCC419", sev: 1 },
    { id: "r0", rotulo: "Nenhuma", cor: "#8CC5A0", sev: 0 },
    { id: "rn", rotulo: "Sem medição", cor: "#CED4DA", sev: -1 }
];

function classesTend(c: ConfigAnalise): Classe[] {
    return [
        { id: "d4", rotulo: `Aquecendo ≥ +${fmt(c.tendForte)} °C`, cor: "#C92A2A", sev: 4 },
        { id: "d3", rotulo: `Aquecendo +${fmt(c.tendNeutra)} a +${fmt(c.tendForte)}`, cor: "#FF922B", sev: 3 },
        { id: "d2", rotulo: `Estável (±${fmt(c.tendNeutra)} °C)`, cor: "#CED4DA", sev: 2 },
        { id: "d1", rotulo: `Esfriando −${fmt(c.tendNeutra)} a −${fmt(c.tendForte)}`, cor: "#74C0FC", sev: 1 },
        { id: "d0", rotulo: `Esfriando ≤ −${fmt(c.tendForte)} °C`, cor: "#1864AB", sev: 0 },
        { id: "dn", rotulo: "Sem comparação", cor: "#E9ECEF", sev: -1 }
    ];
}

const CL_VAZ: Classe[] = [
    { id: "v2", rotulo: "2 ou mais", cor: "#C92A2A", sev: 2 },
    { id: "v1", rotulo: "1 vazamento", cor: "#FF922B", sev: 1 },
    { id: "v0", rotulo: "Nenhum", cor: "#CED4DA", sev: 0 }
];

const CL_CRUZ: Classe[] = [
    { id: "c3", rotulo: "Temperatura + vazamento", cor: "#C92A2A", sev: 3 },
    { id: "c2", rotulo: "Só temperatura", cor: "#F08C00", sev: 2 },
    { id: "c1", rotulo: "Só vazamento", cor: "#7048E8", sev: 1 },
    { id: "c0", rotulo: "Nenhum", cor: "#CED4DA", sev: 0 }
];

const CL_CONC: Classe[] = [
    { id: "k3", rotulo: "3 ou mais em atenção", cor: "#C92A2A", sev: 3 },
    { id: "k2", rotulo: "2 em atenção", cor: "#FF922B", sev: 2 },
    { id: "k1", rotulo: "1 em atenção", cor: "#FFE066", sev: 1 },
    { id: "k0", rotulo: "Nenhum em atenção", cor: "#E9ECEF", sev: 0 }
];

export const MODOS: ModoDef[] = [
    {
        id: "temp",
        nome: "Temperatura máxima",
        descricao: (c, per) => `Maior temperatura de carcaça do forno (todas as zonas) ${per ? "nos últimos " + per : "no período"}. Faixas iguais às da tela Temperatura de Carcaça.`,
        classes: classesTemp,
        classe: (f, c) => {
            const cl = classesTemp(c);
            if (f.temp === null) return cl[3];
            if (acimaDe(f.temp, c.lim300, c.incluir)) return cl[0];
            if (acimaDe(f.temp, c.lim250, c.incluir)) return cl[1];
            return cl[2];
        },
        alerta: (f, c) => acimaDe(f.temp, c.lim250, c.incluir),
        alertaTexto: c => `${op(c)} ${fmt(c.lim250)} °C`,
        metrica: f => f.temp ?? -Infinity,
        valorTexto: f => f.temp === null ? "sem medição" : `${fmt(f.temp)} °C`
    },
    {
        id: "rec",
        nome: "Recorrência ≥ 250 °C",
        descricao: (c, per) => `Quantidade de medições ${op(c)} ${fmt(c.lim250)} °C (qualquer zona) ${per ? "nos últimos " + per : "no período"}.`,
        classes: () => CL_REC,
        classe: f => {
            if (f.temp === null && !f.rec) return CL_REC[4];
            const r = f.rec ?? 0;
            return r >= 4 ? CL_REC[0] : r >= 2 ? CL_REC[1] : r >= 1 ? CL_REC[2] : CL_REC[3];
        },
        alerta: f => (f.rec ?? 0) >= 1,
        alertaTexto: () => "com recorrência",
        metrica: f => f.rec ?? -Infinity,
        valorTexto: f => `${fmt(f.rec ?? 0)} medição(ões)`
    },
    {
        id: "tend",
        nome: "Tendência da temperatura",
        descricao: (c, per) => `Máxima da 2ª metade ${per ? "dos últimos " + per : "do período"} menos a máxima da 1ª metade. Mostra se o forno está aquecendo ou esfriando.`,
        classes: classesTend,
        classe: (f, c) => {
            const cl = classesTend(c);
            const d = f.tend;
            if (d === null) return cl[5];
            if (d >= c.tendForte) return cl[0];
            if (d >= c.tendNeutra) return cl[1];
            if (d > -c.tendNeutra) return cl[2];
            if (d > -c.tendForte) return cl[3];
            return cl[4];
        },
        alerta: (f, c) => f.tend !== null && f.tend >= c.tendNeutra,
        alertaTexto: c => `aquecendo ≥ +${fmt(c.tendNeutra)} °C`,
        metrica: f => f.tend ?? -Infinity,
        valorTexto: f => f.tend === null ? "sem comparação" : `${sinal(f.tend)} °C`
    },
    {
        id: "vaz",
        nome: "Vazamentos no período",
        descricao: (c, per) => `Vazamentos registrados ${per ? "nos últimos " + per : "no período"} (mesmo critério do Dashboard: exclui repartida S02).`,
        classes: () => CL_VAZ,
        classe: f => {
            const v = f.vaz ?? 0;
            return v >= 2 ? CL_VAZ[0] : v >= 1 ? CL_VAZ[1] : CL_VAZ[2];
        },
        alerta: f => (f.vaz ?? 0) >= 1,
        alertaTexto: () => "com vazamento",
        metrica: f => f.vaz ?? 0,
        valorTexto: f => `${fmt(f.vaz ?? 0)} vazamento(s)`
    },
    {
        id: "status",
        nome: "Status atual de vazamento",
        descricao: () => "Situação atual do forno na tabela Consolidado (mesmas cores da tela Status Atual dos Fornos). Não depende do período.",
        classes: () => STATUS.map(s => ({ id: "st_" + s.sev, rotulo: s.rotulo, cor: s.cor, sev: s.sev })).concat([STATUS_OUTRO]),
        classe: f => classeStatus(f),
        alerta: f => classeStatus(f).sev === 4,
        alertaTexto: () => "vazados e não remendados",
        metrica: f => classeStatus(f).sev * 1000 + (f.vazPartida ?? 0),
        valorTexto: f => classeStatus(f).rotulo
    },
    {
        id: "cruz",
        nome: "Temperatura × vazamento",
        descricao: (c, per) => `Cruza temperatura ${op(c)} ${fmt(c.lim250)} °C com vazamento ${per ? "nos últimos " + per : "no período"}. Mostra coincidência, não causa.`,
        classes: () => CL_CRUZ,
        classe: (f, c) => {
            const t = acimaDe(f.temp, c.lim250, c.incluir);
            const v = (f.vaz ?? 0) >= 1;
            return t && v ? CL_CRUZ[0] : t ? CL_CRUZ[1] : v ? CL_CRUZ[2] : CL_CRUZ[3];
        },
        alerta: (f, c) => acimaDe(f.temp, c.lim250, c.incluir) && (f.vaz ?? 0) >= 1,
        alertaTexto: () => "temperatura + vazamento",
        metrica: f => (f.temp ?? 0) + (f.vaz ?? 0) * 1000,
        valorTexto: f => `${f.temp === null ? "sem medição" : fmt(f.temp) + " °C"} · ${fmt(f.vaz ?? 0)} vaz.`
    },
    {
        id: "conc",
        nome: "Concentração (vizinhança)",
        descricao: (c) => `Quantos fornos em atenção (${op(c)} ${fmt(c.lim250)} °C ou vazamento no período) existem num raio de ${fmt(c.raio)} m, contando o próprio. Agrupamentos com ${fmt(c.minAgr)}+ fornos vizinhos aparecem na lista.`,
        classes: () => CL_CONC,
        classe: f => f.conc >= 3 ? CL_CONC[0] : f.conc === 2 ? CL_CONC[1] : f.conc === 1 ? CL_CONC[2] : CL_CONC[3],
        alerta: f => f.cluster >= 0,
        alertaTexto: () => "em agrupamento",
        metrica: f => f.conc * 1000 + (f.temp ?? 0),
        valorTexto: f => `${fmt(f.conc)} em atenção no raio`
    }
];

export function modoPorId(id: string): ModoDef {
    return MODOS.find(m => m.id === id) || MODOS[0];
}

export interface Agrupamento {
    id: number;
    sala: string;
    predio: string;
    fornos: number[];        // indices na lista de fornos
    menor: number;
    maior: number;
    tempMax: number | null;
    vaz: number;
}

// vizinhanca: fornos do mesmo galpao com centro a ate "raio" metros
export function calcularVizinhanca(fornos: Forno[], c: ConfigAnalise): Agrupamento[] {
    const raio = Math.max(1, c.raio);
    const cel = new Map<string, number[]>();
    const chave = (ix: number, iy: number, pid: number) => `${pid}|${ix}|${iy}`;
    fornos.forEach((f, i) => {
        f.vizinhos = [];
        f.atencao = acimaDe(f.temp, c.lim250, c.incluir) || (f.vaz ?? 0) >= 1;
        f.conc = 0;
        f.cluster = -1;
        if (!f.pos) return;
        const k = chave(Math.floor(f.pos.xc / raio), Math.floor(f.pos.yc / raio), f.pos.predio.id);
        if (!cel.has(k)) cel.set(k, []);
        cel.get(k).push(i);
    });
    const r2 = raio * raio;
    fornos.forEach((f, i) => {
        if (!f.pos) return;
        const ix = Math.floor(f.pos.xc / raio), iy = Math.floor(f.pos.yc / raio);
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const lista = cel.get(chave(ix + dx, iy + dy, f.pos.predio.id));
                if (!lista) continue;
                for (const j of lista) {
                    if (j === i) continue;
                    const g = fornos[j];
                    const d2 = (g.pos.xc - f.pos.xc) ** 2 + (g.pos.yc - f.pos.yc) ** 2;
                    if (d2 <= r2 + 1e-6) f.vizinhos.push(j);
                }
            }
        }
        f.vizinhos.sort((a, b) => fornos[a].num - fornos[b].num);
    });
    fornos.forEach(f => {
        f.conc = (f.atencao ? 1 : 0) + f.vizinhos.reduce((s, j) => s + (fornos[j].atencao ? 1 : 0), 0);
    });

    // agrupamentos: componentes conexas de fornos em atencao
    const pai = fornos.map((_, i) => i);
    const raiz = (i: number): number => { while (pai[i] !== i) { pai[i] = pai[pai[i]]; i = pai[i]; } return i; };
    fornos.forEach((f, i) => {
        if (!f.atencao || !f.pos) return;
        for (const j of f.vizinhos) {
            if (fornos[j].atencao) {
                const a = raiz(i), b = raiz(j);
                if (a !== b) pai[a] = b;
            }
        }
    });
    const comp = new Map<number, number[]>();
    fornos.forEach((f, i) => {
        if (!f.atencao || !f.pos) return;
        const r = raiz(i);
        if (!comp.has(r)) comp.set(r, []);
        comp.get(r).push(i);
    });
    const grupos: Agrupamento[] = [];
    comp.forEach(lista => {
        if (lista.length < Math.max(2, c.minAgr)) return;
        const nums = lista.map(i => fornos[i].num);
        const temps = lista.map(i => fornos[i].temp).filter((v): v is number => v !== null);
        const p = fornos[lista[0]].pos.predio;
        grupos.push({
            id: grupos.length,
            sala: fornos[lista[0]].sala,
            predio: p.nome,
            fornos: lista.sort((a, b) => fornos[a].num - fornos[b].num),
            menor: Math.min(...nums),
            maior: Math.max(...nums),
            tempMax: temps.length ? Math.max(...temps) : null,
            vaz: lista.reduce((s, i) => s + (fornos[i].vaz ?? 0), 0)
        });
    });
    grupos.sort((a, b) => b.fornos.length - a.fornos.length || (b.tempMax ?? 0) - (a.tempMax ?? 0));
    grupos.forEach((g, k) => { g.id = k; g.fornos.forEach(i => { fornos[i].cluster = k; }); });
    return grupos;
}

// escala absoluta pra pintar as zonas da carcaca (mesma leitura das faixas do BI)
// cor da zona: mesmas faixas/cores da legenda do forno (critico/alerta), abaixo do limite um degrade frio
export function corZona(v: number | null, c: ConfigAnalise): string {
    if (v === null) return "#DEE2E6";
    if (acimaDe(v, c.lim300, c.incluir)) return c.corCritico;
    if (acimaDe(v, c.lim250, c.incluir)) return c.corAlerta;
    // abaixo do limite: azul frio -> amarelo perto do limite
    const t = Math.max(0, Math.min(1, (v - (c.lim250 - 120)) / 120));
    const a = [76, 110, 245], m = [116, 192, 252], b = [255, 212, 59];
    const mix = (x: number[], y: number[], k: number) => x.map((q, i) => Math.round(q + (y[i] - q) * k));
    const rgb = t < 0.5 ? mix(a, m, t * 2) : mix(m, b, (t - 0.5) * 2);
    return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
}

// texto legivel em cima de uma cor (#rrggbb ou rgb(r,g,b)): branco no escuro, azul-marinho no claro
export function textoSobre(cor: string): string {
    let r = 0, g = 0, b = 0;
    const h = /^#([0-9a-f]{6})$/i.exec(cor.trim());
    const m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i.exec(cor.trim());
    if (h) { const n = parseInt(h[1], 16); r = (n >> 16) & 255; g = (n >> 8) & 255; b = n & 255; }
    else if (m) { r = +m[1]; g = +m[2]; b = +m[3]; }
    else return "#11163d";
    const lin = (x: number) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    // contraste com branco (1.05/(L+0.05)) vs com o azul-marinho (L~0.011)
    return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.061) ? "#ffffff" : "#11163d";
}

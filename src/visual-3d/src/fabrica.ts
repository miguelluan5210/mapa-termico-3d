"use strict";

// Fabrica em volta dos fornos: fachada dos galpoes, chamines, silos, passagens entre salas, correias e rampas de veiculo.
// So desenho: nada daqui entra nas contas das analises.

import * as THREE from "three";
import { Planta, Predio, centroEntrada, sForno } from "./layout";
import { toon } from "./cenario";

// o galpao cresce no desenho pra ficar mais facil de ler; o forno continua na altura de sempre
export const ESC_LARG = 1.22;
export const ESC_ALT = 1.35;
const ESC_BLOCO = 1.5;       // blocos de equipamento esticados ao longo da sala
const ALT_TERREO = 3.8;      // vao de baixo, entre os pilares

type Cor = THREE.ColorRepresentation;
type Malha = THREE.Mesh<THREE.BufferGeometry, THREE.MeshToonMaterial>;

export interface GalpaoFabrica {
    p: Predio;
    grupo: THREE.Group;
    casca: THREE.Mesh[];
    fachada: THREE.Mesh[];
    detalhe: THREE.Group;
    alvoClique: THREE.Mesh;
    alturaTopo: number;
    alvoRaioX: number;
}

interface Par { a: string; b: string; chamine: string; filtros: number[]; silos: number[]; casas: number[]; passagens: number[]; }

// posicoes = fracao do comprimento da sala (0 = inicio, 1 = fim), tiradas da vista aerea
const PARES: Par[] = [
    { a: "S04", b: "S02", chamine: "#a0493c", filtros: [.076, .199, .319, .475, .597, .76, .90], silos: [.389, .682], casas: [.433, .537, .638, .723, .82], passagens: [.975] },
    { a: "S01 desligada", b: "S03", chamine: "#a0493c", filtros: [], silos: [], casas: [.398, .641], passagens: [.525, .982] },
    { a: "S06 A", b: "S06 B", chamine: "#5b87a6", filtros: [.192, .374, .688, .91], silos: [.46], casas: [.273, .75], passagens: [.03, .82] },
    { a: "S05 A", b: "S05 B", chamine: "#5b87a6", filtros: [.118, .228, .407, .589, .768, .866], silos: [.278, .369, .717], casas: [.175, .325, .537, .68, .819], passagens: [.025, .49, .972] },
    { a: "S07 A", b: "S07 B", chamine: "#5b87a6", filtros: [.209, .363, .633, .828], silos: [.432], casas: [.258, .5, .54, .706, .895], passagens: [.044, .953] }
];
// silos do lado de fora: [sala, lado da normal, posicoes]
const SILOS_FORA: [string, number, number[]][] = [
    ["S01 desligada", 1, [.259, .402, .695, .84]], ["S06 B", -1, [.45, .5]], ["S05 A", 1, [.34, .38]], ["S05 A", 1, [.69, .72]], ["S07 A", 1, [.39, .43]]
];
// filtros que ficam na rua, encostados na sala
const FILTROS_RUA: [string, number, number[]][] = [["S02", -1, [.325, .76]]];
// correias por cima dos telhados: [de, ate, posicao na primeira, recuo inicial, sobra final]
const CORREIAS: [string, string, number, number, number][] = [
    ["S01 desligada", "S03", .259, 28, 0], ["S04", "S03", .387, 0, 0], ["S04", "S03", .682, 0, 0], ["S01 desligada", "S03", .84, 28, 0],
    ["S06 A", "S06 B", .46, 0, 28], ["S06 A", "S06 B", .52, 0, 28], ["S05 A", "S05 B", .36, 28, 0], ["S05 A", "S05 B", .70, 28, 0],
    ["S07 A", "S07 B", .40, 28, 0], ["S07 A", "S07 B", .45, 28, 0]
];

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const caixa = (w: number, h: number, l: number) => new THREE.BoxGeometry(w, h, l);
const pintura = (cor: Cor, brilho = 0.14, extra: THREE.MeshToonMaterialParameters = {}) =>
    toon(cor as string, { emissive: new THREE.Color(cor), emissiveIntensity: brilho, ...extra });
const comSombra = <T extends THREE.Mesh>(m: T): T => { m.castShadow = true; m.receiveShadow = true; return m; };

export class Fabrica {
    private equipamentos = new THREE.Group();
    private rampas = new THREE.Group();
    private blocos: THREE.Group[] = [];
    private porNome: Map<string, Predio>;
    private estaAberta = false;
    private ruaLimpa = "";
    private matrizes = new Map<THREE.InstancedMesh, Float32Array>();
    private originais = new Map<THREE.Material, { op: number; tr: boolean; dw: boolean }>();

    constructor(private cena: THREE.Scene, private terreno: THREE.Group, private galpoes: GalpaoFabrica[], planta: Planta,
        private extras: Map<number, THREE.Object3D[]>, private altura: (x: number, y: number) => number) {
        this.porNome = new Map(planta.predios.map(p => [p.nome, p]));
        for (const g of galpoes) {
            g.grupo.scale.set(ESC_LARG, ESC_ALT, 1);
            g.detalhe.scale.y = 1 / ESC_ALT;
            g.alturaTopo *= ESC_ALT;
            if (!g.p.contexto) this.montarFachada(g);
        }
        // os equipamentos simples do cenario dao lugar aos daqui
        for (const lista of extras.values()) for (const o of lista) o.visible = false;
        this.ampliarCenario();
        this.montarEquipamentos();
        this.montarRampas();
        this.juntarPorCor();
        cena.add(this.equipamentos, this.rampas);
    }

    public destruir(descartar: (o: THREE.Object3D) => void): void {
        for (const g of [this.equipamentos, this.rampas]) { this.cena.remove(g); descartar(g); }
    }

    // com uma sala aberta, o que fica em volta some e os predios de referencia ficam transparentes
    public abrir(aberta: boolean): void {
        if (aberta !== this.estaAberta) {
            this.estaAberta = aberta;
            this.equipamentos.visible = !aberta;
            this.rampas.visible = !aberta;
            for (const g of this.galpoes) if (g.p.contexto) this.apagarPredio(g, aberta);
        }
        this.limparRua();
    }

    // ---------- fachada ----------
    private montarFachada(g: GalpaoFabrica): void {
        const p = g.p, d = p.largura / 2, L = p.comp, n = p.nLinha;
        for (const m of g.casca.slice(0, 6)) m.visible = false;   // paredes lisas
        const material = (cor: Cor) => pintura(cor, 0.18, { transparent: true });
        const peca = (w: number, h: number, l: number, cor: Cor, x: number, y: number, z: number) => {
            const m = comSombra(new THREE.Mesh(caixa(w, h, l), material(cor)));
            m.position.set(x, y, z);
            g.grupo.add(m); g.fachada.push(m);
        };
        const m4 = new THREE.Matrix4();
        const varias = (w: number, h: number, l: number, cor: Cor, pos: [number, number, number][]) => {
            if (!pos.length) return;
            const m = comSombra(new THREE.InstancedMesh(caixa(w, h, l), material(cor), pos.length));
            pos.forEach((q, i) => m.setMatrixAt(i, m4.makeTranslation(q[0], q[1], q[2])));
            m.computeBoundingSphere();
            g.grupo.add(m); g.fachada.push(m);
        };
        const pilares: [number, number, number][] = [], janelas: [number, number, number][] = [];
        const canos: [number, number, number][] = [], vaos: [number, number, number][] = [];
        const z0 = sForno(p, 0) - p.passo / 2, z1 = sForno(p, n - 1) + p.passo / 2;
        for (const s of [1, -1]) {
            peca(.5, 10.6, L, "#dfe5ec", s * (d - .1), 16.6, L / 2);
            peca(.45, 3.2, L, "#8b8575", s * (d - .1), 9.8, L / 2);
            peca(.5, 4.4, L, "#a39d93", s * (d - .2), 6, L / 2);
            peca(.5, .35, L, "#d9d3c2", s * (d + .25), 8.2, L / 2);
            peca(.35, .3, L, "#d9d3c2", s * (d + .25), 4.5, L / 2);
            peca(3.4, .3, L, "#b9b3a7", s * (d + 1.5), .12, L / 2);
            peca(.3, ALT_TERREO, L, "#2e3034", s * (d - 5.5), ALT_TERREO / 2, L / 2);
            peca(3.2, 1.3, L, "#4b4a49", s * (d - 4), .5, L / 2);
            for (let i = 0; i < n; i++) {
                const z = sForno(p, i), h = p.passo / 2;
                const ultimo = i === n - 1 || (!!p.grupo && (i + 1) % p.grupo === 0);
                pilares.push([s * (d - 1.1), ALT_TERREO / 2, z - h]);
                if (ultimo) pilares.push([s * (d - 1.1), ALT_TERREO / 2, z + h]);
                if (ultimo && i < n - 1) vaos.push([s * (d - .5), ALT_TERREO / 2, (z + sForno(p, i + 1)) / 2]);
                janelas.push([s * (d + .08), 6.5, z + (i % 2 ? .9 : -.9)]);
                if (i % 2 === 0) canos.push([s * (d + .45), 11, z - h], [s * (d + .45), 11, z - h + .55]);
            }
            for (const [a, b] of [[0, z0], [z1, L]]) peca(1, ALT_TERREO, b - a, "#a39d93", s * (d - .5), ALT_TERREO / 2, (a + b) / 2);
        }
        for (const z of [.2, L - .2]) peca(p.largura, 21.8, .5, "#cfd6de", 0, 10.9, z);
        varias(2.4, ALT_TERREO, .8, "#aaa499", pilares);
        varias(.2, 1.7, 3, "#4c7fa8", janelas);
        varias(.28, 21.5, .28, "#eceef0", canos);
        if (p.vao > 0) varias(.9, ALT_TERREO, p.vao, "#a39d93", vaos);
    }

    // ---------- arvores, casas e predios do cenario na mesma proporcao ----------
    private ampliarCenario(): void {
        const k = 1.28, m = new THREE.Matrix4(), pos = v3(0, 0, 0);
        for (const o of this.terreno.children) {
            const geo = (o as THREE.Mesh).geometry;
            const tipo = geo ? geo.type : "";
            if (o instanceof THREE.InstancedMesh) {
                if (!/Icosa|Sphere|Cone|Cylinder/.test(tipo)) continue;
                if (tipo === "ConeGeometry" && (geo as THREE.ConeGeometry).parameters?.radialSegments < 5) continue;
                for (let i = 0; i < o.count; i++) {
                    o.getMatrixAt(i, m);
                    pos.setFromMatrixPosition(m);
                    const chao = this.altura(pos.x, -pos.z), e = m.elements;
                    for (let j = 0; j < 11; j++) e[j] *= k;
                    e[13] = chao + (e[13] - chao) * k;
                    o.setMatrixAt(i, m);
                }
                o.instanceMatrix.needsUpdate = true;
                o.computeBoundingSphere();
            } else if (tipo === "IcosahedronGeometry" && o.position.y > 25) o.visible = false;   // fumaca solta
            else if (o.type === "Group" && o.position.lengthSq() > 1 && o.position.y < 20) o.scale.multiplyScalar(k);
        }
        this.murosDeArrimo();
    }

    // predio que fica no alto do morro e passa da beirada ganha um muro ate o chao
    private murosDeArrimo(): void {
        for (const g of this.terreno.children) {
            if (g.type !== "Group" || g.position.y < 20) continue;
            g.updateWorldMatrix(true, true);
            for (const f of [...g.children] as THREE.Mesh[]) {
                if (f.geometry?.type !== "BoxGeometry") continue;
                f.geometry.computeBoundingBox();
                const b = f.geometry.boundingBox, t = b.max.clone().sub(b.min).multiply(f.scale);
                if (t.x * t.z < 200) continue;
                const borda = [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.min.x, b.max.z], [b.max.x, b.max.z], [0, b.min.z], [0, b.max.z], [b.min.x, 0], [b.max.x, 0]];
                const solto = Math.max(...borda.map(([x, z]) => {
                    const q = v3(x, b.min.y, z).applyMatrix4(f.matrixWorld);
                    return q.y - this.altura(q.x, -q.z);
                }));
                if (solto < 2) continue;
                const muro = comSombra(new THREE.Mesh(caixa(t.x, solto + 1.5, t.z), toon("#9a968c")));
                muro.position.copy(f.position);
                muro.position.y += b.min.y * f.scale.y - (solto + 1.5) / 2 + .05;
                muro.rotation.copy(f.rotation);
                g.add(muro);
            }
        }
    }

    // ---------- equipamentos ----------
    private bloco(x: number, y: number): THREE.Group {
        const g = new THREE.Group();
        g.position.set(x, 0, -y);
        g.scale.y = 1.2;
        this.blocos.push(g);
        return g;
    }

    private por(g: THREE.Group, geo: THREE.BufferGeometry, cor: Cor, pos: THREE.Vector3, p?: Predio): Malha {
        const m = comSombra(new THREE.Mesh(geo, pintura(cor)));
        m.position.copy(pos);
        if (p) { m.rotation.y = Math.atan2(p.uy, p.ux); m.scale.x = ESC_BLOCO; }
        g.add(m);
        return m;
    }

    // u = ao longo da sala, n = atravessado, h = altura, a partir do centro do bloco
    private local(p: Predio) {
        return (u: number, n: number, h: number) => v3(p.ux * u * ESC_BLOCO + p.nx * n, h, -(p.uy * u * ESC_BLOCO + p.ny * n));
    }

    private tubo(g: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, r: number, cor: Cor): void {
        const d = b.clone().sub(a);
        const m = this.por(g, new THREE.CylinderGeometry(r, r, d.length(), 12), cor, a.clone().lerp(b, .5));
        m.quaternion.setFromUnitVectors(v3(0, 1, 0), d.normalize());
    }

    private silo(g: THREE.Group, p: Predio, u: number, r: number, h: number): void {
        const L = this.local(p);
        this.por(g, new THREE.CylinderGeometry(r, r, h, 24), "#3f86c2", L(u, 0, h / 2));
        this.por(g, new THREE.ConeGeometry(r * 1.02, r * .28, 24), "#6ba6d6", L(u, 0, h + r * .14));
        this.por(g, new THREE.CylinderGeometry(r * 1.02, r * 1.02, .5, 24), "#2d6796", L(u, 0, h * .55));
    }

    // filtro de gas: casa, 4 ciclones, dutos dos dois lados, torre e chamine listrada
    private filtro(g: THREE.Group, p: Predio, cor: string, folga: number, esq: number, dir: number): void {
        const L = this.local(p);
        this.por(g, caixa(7, 6, folga * .8), "#b9ab90", L(-13, 0, 3), p);
        this.por(g, caixa(7.4, .5, folga * .84), "#cfccc3", L(-13, 0, 6.2), p);
        for (const n of [-2.6, 2.6]) for (const u of [-4, 0]) {
            this.por(g, new THREE.CylinderGeometry(2.4, 2.4, 8, 14), "#8d5245", L(u, n, 9));
            this.por(g, new THREE.ConeGeometry(2.4, 1.4, 14), "#6d4139", L(u, n, 13.7));
        }
        this.tubo(g, L(-7, -esq, 12.5), L(-7, dir, 12.5), 1.6, "#57504c");
        this.tubo(g, L(-7, 0, 12.5), L(1, 0, 12.5), 1.8, "#57504c");
        this.por(g, caixa(5.5, 17, 5.5), "#8a564a", L(7, 0, 8.5), p);
        this.por(g, caixa(6, 5.5, 6), "#4d4644", L(7, 0, 19.8), p);
        this.por(g, caixa(7, .7, 7.4), "#f2f3f1", L(7, 0, 22.9), p);
        const H = 46;
        this.por(g, new THREE.CylinderGeometry(2.6, 3, H, 16), cor, L(13.5, 0, H / 2));
        for (let k = 0; k < 9; k++) this.por(g, new THREE.CylinderGeometry(3.1, 3.1, .6, 16), k % 2 ? "#3b3f46" : "#c9b49a", L(13.5, 0, 8 + k * 4.4));
    }

    // passagem entre salas: rua por baixo, dois andares e telhado claro
    private passagem(g: THREE.Group, p: Predio, folga: number, azul: boolean): void {
        const L = this.local(p), w = 18, c = folga + 1.4;
        g.scale.y = 1.88;
        for (const u of [-8, 0, 8]) for (const n of [-.42, 0, .42]) this.por(g, caixa(.8, 5, .8), "#8f897c", L(u, n * c, 2.5), p);
        this.por(g, caixa(w, 4.6, c), azul ? "#b5a789" : "#c3cad2", L(0, 0, 7.3), p);
        this.por(g, caixa(w + 1.2, .5, c), "#77736a", L(0, 0, 9.8), p);
        this.por(g, caixa(w - 1.5, 4, c), azul ? "#2f5f9e" : "#d3dae1", L(0, 0, 12), p);
        for (const s of [-1, 1]) for (const n of [-.28, .02, .3]) this.por(g, caixa(.2, 1.5, c * .16), azul ? "#cfe0ee" : "#8fa0ae", L(s * (w / 2 - .7), n * c, 12.2), p);
        this.por(g, caixa(w + 2, .6, c), azul ? "#2b6fb5" : "#aab4be", L(0, 0, 14.2), p);
        this.por(g, caixa(w + 1, 1.6, c), "#f6f7f6", L(0, 0, 15.2), p);
        this.por(g, caixa(w * .55, 1.2, c), "#ffffff", L(0, 0, 16.5), p);
    }

    // ponto da sala b que fica de frente pra posicao f da sala a
    private deFrente(a: Predio, b: Predio, f: number) {
        const ax = a.x + a.ux * f * a.comp, ay = a.y + a.uy * f * a.comp;
        const s = (ax - b.x) * b.ux + (ay - b.y) * b.uy;
        return { ax, ay, bx: b.x + b.ux * s, by: b.y + b.uy * s };
    }

    private montarEquipamentos(): void {
        for (const P of PARES) {
            const a = this.porNome.get(P.a), b = this.porNome.get(P.b);
            if (!a || !b) continue;   // sala que saiu da tabela de layout
            const L = this.local(a);
            const meio = (f: number) => {
                const { ax, ay, bx, by } = this.deFrente(a, b, f);
                return { g: this.bloco((ax + bx) / 2, (ay + by) / 2), folga: Math.hypot(ax - bx, ay - by) - ESC_LARG * (a.largura + b.largura) / 2 };
            };
            for (const f of P.filtros) { const { g, folga } = meio(f); this.filtro(g, a, P.chamine, folga, folga / 2, folga / 2); }
            for (const f of P.silos) {
                const { g } = meio(f);
                for (const u of [-5.6, 5.6]) this.silo(g, a, u, 7.4, 16);
                this.por(g, caixa(3, 27, 3), "#8a6a52", L(0, 0, 13.5), a);
            }
            for (const f of P.casas) {
                const { g, folga } = meio(f);
                this.por(g, caixa(17, 6.5, folga * .72), "#c3b699", L(0, 0, 3.25), a);
                this.por(g, caixa(17.6, .6, folga * .78), "#dcdcd6", L(0, 0, 6.8), a);
                this.por(g, new THREE.CylinderGeometry(1, 1, 1.4, 12), "#3f86c2", L(4, 0, 7.8));
            }
            for (const f of P.passagens) { const { g, folga } = meio(f); this.passagem(g, a, folga, P.b === "S03" && f < .9); }
        }
        const aoLado = (p: Predio, f: number, d: number) => this.bloco(p.x + p.ux * f * p.comp + p.nx * d, p.y + p.uy * f * p.comp + p.ny * d);
        for (const [nome, lado, fs] of SILOS_FORA) {
            const p = this.porNome.get(nome);
            if (!p) continue;
            for (const f of fs) {
                const g = aoLado(p, f, lado * (p.largura / 2 * ESC_LARG + 16));
                for (const u of [-8.4, 8.4]) this.silo(g, p, u, 11, 19);
                this.por(g, caixa(3, 28, 3), "#8a6a52", this.local(p)(0, 0, 14), p);
            }
        }
        for (const [nome, lado, fs] of FILTROS_RUA) {
            const p = this.porNome.get(nome);
            if (!p) continue;
            for (const f of fs) this.filtro(aoLado(p, f, lado * (p.largura / 2 * ESC_LARG + 8)), p, "#a0493c", 11, lado > 0 ? 8 : 0, lado > 0 ? 0 : 8);
        }
        for (const [de, ate, f, recuo, sobra] of CORREIAS) {
            const a = this.porNome.get(de), b = this.porNome.get(ate);
            if (a && b) this.correia(a, b, f, recuo, sobra);
        }
    }

    private correia(a: Predio, b: Predio, f: number, recuo: number, sobra: number): void {
        const { ax, ay, bx, by } = this.deFrente(a, b, f);
        const dist = (bx - ax) * a.nx + (by - ay) * a.ny, sg = Math.sign(dist);
        const n0 = -sg * recuo, n1 = dist + sg * sobra, w = Math.abs(n1 - n0), c = (n0 + n1) / 2;
        const g = this.bloco(ax, ay), L = this.local(a);
        this.por(g, caixa(3.4, .6, w), "#c98f1c", L(0, c, 27), a);
        this.por(g, caixa(3.4, .5, w), "#e0a92e", L(0, c, 29.4), a);
        for (let i = 0; i <= Math.floor(w / 4); i++) for (const u of [-1.1, 1.1]) this.por(g, caixa(.4, 2.4, .4), "#c98f1c", L(u, Math.min(n0, n1) + i * 4, 28), a);
        const pes = w > 60 ? [n0, sg * (a.largura / 2 * ESC_LARG + 2.8)] : [n0];
        for (const n of pes) this.por(g, caixa(1.6, 27, 1.6), "#8a6a52", L(0, n, 13.5), a);
    }

    // junta as pecas da mesma cor numa malha so: ~2.500 desenhos por quadro viram umas 30, sem mudar nada na tela
    private juntarPorCor(): void {
        const cores = new Map<string, Malha[]>();
        for (const g of this.blocos) {
            g.updateWorldMatrix(true, true);
            for (const m of g.children as Malha[]) {
                const k = m.material.color.getHexString();
                if (!cores.has(k)) cores.set(k, []);
                cores.get(k).push(m);
            }
        }
        const v = v3(0, 0, 0);
        for (const malhas of cores.values()) {
            const nv = malhas.reduce((t, m) => t + m.geometry.attributes.position.count, 0);
            const ni = malhas.reduce((t, m) => t + m.geometry.index.count, 0);
            const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
            let a = 0, b = 0;
            for (const m of malhas) {
                const p = m.geometry.attributes.position, n = m.geometry.attributes.normal, ix = m.geometry.index;
                const mn = m.matrixWorld.clone().invert().transpose();
                for (let i = 0; i < ix.count; i++) idx[b++] = ix.getX(i) + a;
                for (let i = 0; i < p.count; i++, a++) {
                    v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).toArray(pos, a * 3);
                    v.fromBufferAttribute(n, i).transformDirection(mn).toArray(nor, a * 3);
                }
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
            geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
            geo.setIndex(new THREE.BufferAttribute(idx, 1));
            this.equipamentos.add(comSombra(new THREE.Mesh(geo, malhas[0].material.clone())));
            for (const m of malhas) { m.geometry.dispose(); m.material.dispose(); }
        }
        this.blocos = [];
    }

    // ---------- rampas ----------
    // uma rampa em cada entrada (perto das pontas e no meio), do lado da rua
    private montarRampas(): void {
        const H = 4.6, W = 8, PL = 20, RL = 34;
        const cunha = (l: number, h: number, w: number) => {
            const g = caixa(l, h, w), a = g.attributes.position;
            for (let i = 0; i < a.count; i++) if (a.getY(i) > 0 && a.getX(i) > 0) a.setY(i, -h / 2 + .15);
            g.computeVertexNormals();
            return g;
        };
        const tipos: Record<string, [THREE.BufferGeometry, string, THREE.Matrix4[]]> = {
            muro: [caixa(PL, H - 1.1, W), "#e6e3d8", []], faixa: [caixa(PL + .3, 1.2, W + .4), "#cfa92c", []], piso: [caixa(PL, .25, W), "#8d8a84", []],
            guarda: [caixa(PL, .9, .2), "#d9b63a", []], sobe: [cunha(RL, H, W - .6), "#97938b", []], lateral: [cunha(RL, H + 1, .5), "#d5b444", []],
            porta: [caixa(11, 6.4, .5), "#25282d", []], marquise: [caixa(13, .35, 2.6), "#59636c", []], escada: [cunha(7, H, 1.8), "#d9b63a", []],
            bau: [caixa(5.5, 2.2, 2.6), "#c23a30", []], cabine: [caixa(2.4, 2.8, 2.6), "#f4f5f5", []]
        };
        for (const g of this.galpoes) {
            const p = g.p;
            const par = PARES.find(q => q.a === p.nome || q.b === p.nome);
            const o = par && this.porNome.get(par.a === p.nome ? par.b : par.a);
            if (p.contexto || !o) continue;
            const meio = (q: Predio) => [q.x + q.ux * q.comp / 2, q.y + q.uy * q.comp / 2];
            const [ox, oy] = meio(o), [px, py] = meio(p);
            const sg = -Math.sign((ox - px) * p.nx + (oy - py) * p.ny);   // lado contrario ao da sala vizinha
            const fora = sg * (p.largura / 2 * ESC_LARG + W / 2 + .6);
            const ent = p.entradas || [];
            ent.forEach((k, i) => {
                const s = centroEntrada(p, k), x = p.x + p.ux * s + p.nx * fora, y = p.y + p.uy * s + p.ny * fora;
                const desce = i === 0 ? [1] : i === ent.length - 1 ? [-1] : [1, -1];   // a do meio desce pros dois lados
                const por = (tipo: string, u: number, n: number, h: number, vira = false) => tipos[tipo][2].push(new THREE.Matrix4().compose(
                    v3(x + p.ux * u + sg * p.nx * n, h, -(y + p.uy * u + sg * p.ny * n)),
                    new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), Math.atan2(p.uy, p.ux) + (vira ? Math.PI : 0)), v3(1, 1, 1)));
                por("muro", 0, 0, (H - 1.1) / 2); por("faixa", 0, 0, H - .6); por("piso", 0, 0, H + .1); por("guarda", 0, W / 2, H + .6);
                por("porta", 0, -W / 2 - .2, H + 3.3); por("marquise", 0, -W / 2 + .9, H + 7);
                for (const d of desce) {
                    por("sobe", d * (PL / 2 + RL / 2), 0, H / 2, d < 0);
                    for (const n of [-1, 1]) por("lateral", d * (PL / 2 + RL / 2), n * W / 2, (H + 1) / 2, d < 0);
                }
                por("escada", -desce[0] * 6, W / 2 + 1.1, H / 2, desce[0] < 0);
                if (i > 0) { por("bau", -desce[0] * 2.6, .6, H + 1.5); por("cabine", desce[0] * 1.8, .6, H + 1.7); }
            });
        }
        this.rampas.scale.y = ESC_ALT;
        for (const [geo, cor, lista] of Object.values(tipos)) {
            const m = comSombra(new THREE.InstancedMesh(geo, pintura(cor), lista.length));
            lista.forEach((q, i) => m.setMatrixAt(i, q));
            m.frustumCulled = false;
            this.rampas.add(m);
        }
    }

    // ---------- sala aberta ----------
    private apagarPredio(g: GalpaoFabrica, apagado: boolean): void {
        g.grupo.traverse(o => {
            const m = (o as THREE.Mesh).material as THREE.Material;
            if (!m || o === g.alvoClique) return;
            if (!this.originais.has(m)) this.originais.set(m, { op: m.opacity, tr: m.transparent, dw: m.depthWrite });
            const u = this.originais.get(m), transp = apagado || u.tr;
            m.opacity = apagado ? u.op * (o instanceof THREE.LineSegments ? .35 : .1) : u.op;
            if (m.transparent !== transp) { m.transparent = transp; m.needsUpdate = true; }
            m.depthWrite = apagado ? false : u.dw;
            if (o instanceof THREE.Mesh) o.castShadow = !apagado;
        });
    }

    // tira arvore, carro e poste que ficariam entre a camera e a sala aberta
    private limparRua(): void {
        const abertas = this.galpoes.filter(g => !g.p.contexto && g.alvoRaioX > .5).map(g => g.p);
        const chave = this.estaAberta ? abertas.map(p => p.id).join() : "";
        if (chave === this.ruaLimpa) return;
        this.ruaLimpa = chave;
        const perto = (v: THREE.Vector3) => chave !== "" && abertas.some(p => {
            const x = v.x - p.x, y = -v.z - p.y, s = x * p.ux + y * p.uy, t = x * p.nx + y * p.ny;
            return s > -12 && s < p.comp + 12 && Math.abs(t) < p.largura / 2 + 48;
        });
        const fixos = new Set([...this.extras.values()].flat());
        const m = new THREE.Matrix4(), pos = v3(0, 0, 0), some = new THREE.Matrix4().makeScale(0, 0, 0);
        for (const o of this.terreno.children) {
            if (o instanceof THREE.InstancedMesh) {
                if (!this.matrizes.has(o)) this.matrizes.set(o, (o.instanceMatrix.array as Float32Array).slice());
                const orig = this.matrizes.get(o);
                for (let i = 0; i < o.count; i++) { m.fromArray(orig, i * 16); pos.setFromMatrixPosition(m); o.setMatrixAt(i, perto(pos) ? some : m); }
                o.instanceMatrix.needsUpdate = true;
            } else if (!fixos.has(o)) {
                const solto = o.position.lengthSq() > 1;
                if (solto) { if (!(o as THREE.Mesh).isMesh || (o as THREE.Mesh).geometry.type !== "IcosahedronGeometry") o.visible = !perto(o.position); }
                else for (const f of o.children) if (f.position.lengthSq() > 1) f.visible = !perto(f.position);
            }
        }
    }
}

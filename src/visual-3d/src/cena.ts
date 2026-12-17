"use strict";

// Cena 3D: terreno com taludes, lago e floresta, galpoes com telhado (mostra o status dos fornos),
// raio X do galpao selecionado, fornos Tipo A / Tipo B, zonas da carcaca do forno selecionado.
// Renderiza so quando algo muda (sem loop continuo), exceto durante animacoes curtas de camera.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Planta, Predio, cantosPredio, limitesPlanta, pontoPredio, Limites, sForno } from "./layout";
import { montarCenario, toon, contorno } from "./cenario";
import { ESC_ALT, ESC_LARG, Fabrica } from "./fabrica";
import { Forno } from "./analise";

export interface EventosCena {
    renderizou: () => void;
    passouForno: (i: number, ev: PointerEvent) => void;
    passouPredio: (pid: number, ev: PointerEvent) => void;
    clicouForno: (i: number, ev: PointerEvent) => void;
    clicouPredio: (pid: number) => void;
    clicouVazio: () => void;
    duploForno: (i: number) => void;
    menu: (i: number, ev: MouseEvent) => void;
    camera: () => void;
}

export interface OpcoesCena {
    terreno: boolean;
    floresta: boolean;
    corSilo: string;
}

const ALT_PAREDE = 22;
const TAN_TELHADO = Math.tan(22 * Math.PI / 180);
const COR_TELHADO = "#E3E7EC";

interface PredioObj {
    p: Predio;
    grupo: THREE.Group;
    casca: THREE.Mesh[];
    fachada: THREE.Mesh[];   // some por completo no raio X
    contorno: THREE.LineSegments;
    alvoClique: THREE.Mesh;
    texCanvas: HTMLCanvasElement | null;
    tex: THREE.CanvasTexture | null;
    detalhe: THREE.Group;
    corpo: THREE.InstancedMesh | null;
    borda: THREE.InstancedMesh | null;
    hit: THREE.InstancedMesh | null;
    mapa: number[];
    slots: number[][];
    raioX: number;
    alvoRaioX: number;
    alturaTopo: number;
    zonas: THREE.Group | null;
}

interface Voo { de: THREE.Vector3; ate: THREE.Vector3; alvoDe: THREE.Vector3; alvoAte: THREE.Vector3; t0: number; dur: number; }

export class Cena {
    public readonly canvas: HTMLCanvasElement;
    private renderer: THREE.WebGLRenderer;
    private scene = new THREE.Scene();
    public camera: THREE.PerspectiveCamera;
    public controls: OrbitControls;
    private sol: THREE.DirectionalLight;
    private raycaster = new THREE.Raycaster();
    private ev: EventosCena;

    private grpTerreno = new THREE.Group();
    private grpPredios = new THREE.Group();
    private predios: PredioObj[] = [];
    private fornos: Forno[] = [];
    private posFornoPredio = new Map<number, { po: PredioObj; inst: number; cx: number; cz: number }>();
    private planta: Planta | null = null;
    public limites: Limites = { minX: -100, maxX: 100, minY: -100, maxY: 100 };
    private contornoHover: THREE.LineSegments;
    private aneis: THREE.Mesh[] = [];
    private predioHover: THREE.LineSegments;
    private alturaTerreno: (x: number, y: number) => number = () => 0;
    private dirVista = { x: -0.7, y: -0.7 };
    private vertice: { x: number; y: number } | null = null;
    private extrasRaioX = new Map<number, THREE.Object3D[]>();
    private refazerVista: (() => void) | null = null;
    private ceu: THREE.Mesh;
    private fabrica: Fabrica | null = null;

    private renderPendente = false;
    private voo: Voo | null = null;
    private animando = false;
    private topo = false;
    private hoverI = -1;
    private hoverP = -1;
    private down: { x: number; y: number; b: number } | null = null;
    private ultimoClique = 0;
    private cores: string[] = [];
    private realce: boolean[] | null = null;
    private margens = { esq: 0, dir: 0, topo: 0, base: 0 };
    private larg = 1;
    private alt = 1;
    private zonaForno = -1;

    constructor(container: HTMLElement, ev: EventosCena) {
        this.ev = ev;
        this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.setClearColor(0x000000, 0);
        this.canvas = this.renderer.domElement;
        this.canvas.className = "mf-canvas3d";
        container.appendChild(this.canvas);

        this.camera = new THREE.PerspectiveCamera(38, 1, 1, 30000);
        this.scene.fog = new THREE.Fog(0xd9ecf7, 2600, 9000);

        // ceu em degrade (cupula que acompanha a camera)
        const gCeu = new THREE.SphereGeometry(1, 32, 16);
        const cc = new Float32Array(gCeu.attributes.position.count * 3);
        const cTopo = new THREE.Color("#5fb0f2"), cHor = new THREE.Color("#d9ecf7"), tmp = new THREE.Color();
        for (let i = 0; i < gCeu.attributes.position.count; i++) {
            const y = gCeu.attributes.position.getY(i);
            tmp.copy(cHor).lerp(cTopo, Math.pow(Math.max(0, y), 0.6));
            cc[i * 3] = tmp.r; cc[i * 3 + 1] = tmp.g; cc[i * 3 + 2] = tmp.b;
        }
        gCeu.setAttribute("color", new THREE.BufferAttribute(cc, 3));
        this.ceu = new THREE.Mesh(gCeu, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
        this.ceu.renderOrder = -1;
        this.scene.add(this.ceu);

        const ceu = new THREE.HemisphereLight(0xf2f8ff, 0x6f8a55, 1.25);
        this.scene.add(ceu);
        this.sol = new THREE.DirectionalLight(0xfff1d6, 2.1);
        this.sol.castShadow = true;
        this.sol.shadow.mapSize.set(2048, 2048);
        this.sol.shadow.bias = -0.0004;
        this.sol.shadow.normalBias = 0.6;
        this.scene.add(this.sol, this.sol.target);
        this.scene.add(this.grpTerreno, this.grpPredios);

        const caixa = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
        this.contornoHover = new THREE.LineSegments(new THREE.EdgesGeometry(caixa), new THREE.LineBasicMaterial({ color: 0x1c7ed6 }));
        this.contornoHover.visible = false;
        this.scene.add(this.contornoHover);
        this.predioHover = new THREE.LineSegments(new THREE.EdgesGeometry(caixa), new THREE.LineBasicMaterial({ color: 0xffffff }));
        this.predioHover.visible = false;
        this.scene.add(this.predioHover);

        this.controls = new OrbitControls(this.camera, this.canvas);
        this.controls.enableDamping = false;
        this.controls.screenSpacePanning = false;
        this.controls.zoomToCursor = true;
        this.controls.maxPolarAngle = 1.45;
        this.controls.minDistance = 8;
        this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
        this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
        this.controls.addEventListener("start", () => { this.refazerVista = null; });
        this.controls.addEventListener("change", () => {
            this.atualizarSombra();
            this.atualizarNeblina();
            this.ev.camera();
            this.pedirRender();
        });

        this.canvas.addEventListener("pointerdown", e => { this.down = { x: e.clientX, y: e.clientY, b: e.button }; });
        this.canvas.addEventListener("pointerup", e => this.aoSoltar(e));
        this.canvas.addEventListener("pointermove", e => this.aoMover(e));
        this.canvas.addEventListener("pointerleave", () => { this.definirHover(-1); this.definirHoverPredio(-1); this.ev.passouForno(-1, null); });
        this.canvas.addEventListener("contextmenu", e => {
            e.preventDefault();
            const arrastou = this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 6;
            if (arrastou) return;
            this.ev.menu(this.pegarForno(e), e);
        });
    }

    // plano da planta (x leste, y norte) -> three (x, h, -y)
    private v3(x: number, y: number, h = 0): THREE.Vector3 { return new THREE.Vector3(x, h, -y); }

    public destruir(): void {
        this.limparTudo();
        this.controls.dispose();
        this.renderer.dispose();
    }

    // ================= construcao =================
    private descartar(obj: THREE.Object3D): void {
        obj.traverse(o => {
            const m = o as THREE.Mesh;
            if (m.geometry) m.geometry.dispose();
            const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
            for (const mt of mats) {
                const anyM = mt as THREE.MeshStandardMaterial;
                if (anyM.map) anyM.map.dispose();
                mt.dispose();
            }
        });
    }

    private limparTudo(): void {
        if (this.fabrica) { this.fabrica.destruir(o => this.descartar(o)); this.fabrica = null; }
        this.descartar(this.grpTerreno); this.grpTerreno.clear();
        this.descartar(this.grpPredios); this.grpPredios.clear();
        this.predios = [];
        this.posFornoPredio.clear();
        for (const a of this.aneis) { this.scene.remove(a); this.descartar(a); }
        this.aneis = [];
        this.hoverI = -1; this.hoverP = -1; this.zonaForno = -1;
        this.contornoHover.visible = false;
        this.predioHover.visible = false;
    }

    public montar(planta: Planta, fornos: Forno[], op: OpcoesCena): void {
        this.limparTudo();
        this.planta = planta;
        this.fornos = fornos;
        this.limites = limitesPlanta(planta.predios, 10);
        const L = this.limites;
        const tam = Math.max(L.maxX - L.minX, L.maxY - L.minY, 50);
        this.controls.maxDistance = tam * 3.2;
        this.camera.far = tam * 14 + 4000;
        this.camera.near = Math.max(0.5, tam / 4000);
        this.camera.updateProjectionMatrix();

        this.montarTerreno(planta, op);
        // predio de contexto em cima de morro (Cota_m > 0): assenta no chao real do terreno, pra nao flutuar nem afundar
        // quando o plato muda de altura no cenario (a Cota_m da tabela vira so a marca de "esta no morro")
        if (op.terreno) for (const p of planta.predios) if (p.cota && p.cota > 0.5) {
            const h = this.alturaTerreno(p.x + p.ux * p.comp / 2, p.y + p.uy * p.comp / 2);
            if (h > 0.5) p.cota = h;
        }
        for (const p of planta.predios) this.predios.push(this.montarPredio(p, op));
        for (const po of this.predios) for (const o of this.extrasRaioX.get(po.p.id) || []) po.casca.push(o as THREE.Mesh);
        this.fabrica = new Fabrica(this.scene, this.grpTerreno, this.predios, planta, this.extrasRaioX, this.alturaTerreno);
        this.atualizarSombra();
    }

    // ---------- cenario (terreno, vias, lagos, fabrica, cidade, floresta): ver cenario.ts ----------
    private montarTerreno(planta: Planta, op: OpcoesCena): void {
        const r = montarCenario(planta, op, this.grpTerreno, (x, y, h) => this.v3(x, y, h));
        this.alturaTerreno = r.altura;
        this.dirVista = r.dirVista;
        this.vertice = r.vertice;
        this.extrasRaioX = r.porPredio;
    }

    // ---------- galpao ----------
    private montarPredio(p: Predio, op: OpcoesCena): PredioObj {
        const g = new THREE.Group();
        const ini = this.v3(p.x, p.y, 0);
        g.position.set(ini.x, p.cota || 0, ini.z);
        g.rotation.y = Math.atan2(p.ux, -p.uy);
        this.grpPredios.add(g);

        const casca: THREE.Mesh[] = [];
        const box = (w: number, h: number, l: number) => new THREE.BoxGeometry(w, h, l);
        const mat = (cor: string, extra: THREE.MeshToonMaterialParameters = {}) => toon(cor, { transparent: true, opacity: 1, ...extra });

        const po: PredioObj = {
            p, grupo: g, casca, fachada: [], contorno: null, alvoClique: null, texCanvas: null, tex: null,
            detalhe: new THREE.Group(), corpo: null, borda: null, hit: null, mapa: [], slots: [],
            raioX: 0, alvoRaioX: 0, alturaTopo: ALT_PAREDE, zonas: null
        };

        if (p.contexto) {
            this.montarContexto(p, g, mat, box);
            const hp = p.baixo ? 11 : ALT_PAREDE;
            po.alturaTopo = /^s0/i.test(p.sala) ? hp + (p.largura / 2 + 0.6) * TAN_TELHADO + 4.8 : /pasta/i.test(p.sala) ? 14 : (p.baixo ? 10 : 12.5) + 3;
            po.contorno = new THREE.LineSegments();
            po.alvoClique = new THREE.Mesh();
            return po;
        }

        const larg = p.largura, comp = p.comp;
        const laje = new THREE.Mesh(box(larg, 0.3, comp), toon("#c9ced6"));
        laje.position.set(0, 0, comp / 2);
        laje.receiveShadow = true;
        g.add(laje);

        const mParede = mat("#cfdbe7");
        const mFaixa = mat("#4f6c8c");
        for (const lado of [-1, 1]) {
            const parede = new THREE.Mesh(box(0.4, ALT_PAREDE, comp), mParede.clone());
            parede.position.set(lado * (larg / 2 - 0.2), 0, comp / 2);
            const faixa = new THREE.Mesh(box(0.5, 4, comp * 0.97), mFaixa.clone());
            faixa.position.set(lado * (larg / 2 - 0.2), 13.5, comp / 2);
            parede.castShadow = true; parede.receiveShadow = true;
            g.add(parede, faixa);
            casca.push(parede, faixa);
        }
        for (const z of [0.2, comp - 0.2]) {
            const fim = new THREE.Mesh(box(larg, ALT_PAREDE, 0.4), mParede.clone());
            fim.position.set(0, 0, z);
            fim.castShadow = true;
            g.add(fim);
            casca.push(fim);
        }
        // oitoes (triangulo do telhado nas pontas)
        const xe = larg / 2 + 0.6;
        const yR = ALT_PAREDE + xe * TAN_TELHADO;
        po.alturaTopo = yR + 1.6;
        const tri = new THREE.BufferGeometry();
        tri.setAttribute("position", new THREE.Float32BufferAttribute([-larg / 2, ALT_PAREDE, 0, larg / 2, ALT_PAREDE, 0, 0, yR, 0], 3));
        tri.computeVertexNormals();
        for (const z of [0, comp]) {
            const o = new THREE.Mesh(tri.clone(), mat("#cfdbe7", { side: THREE.DoubleSide }));
            o.position.z = z;
            g.add(o);
            casca.push(o);
        }

        // telhado: duas aguas com textura = situacao dos fornos (fileira 0 na agua da esquerda)
        const cv = document.createElement("canvas");
        cv.width = Math.max(64, Math.min(2048, p.nLinha * 10));
        cv.height = 32;
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
        po.texCanvas = cv; po.tex = tex;
        const z0 = -0.6, z1 = comp + 0.6;
        const u0 = z0 / comp, u1 = z1 / comp;
        const agua = (lado: number): THREE.BufferGeometry => {
            const gg = new THREE.BufferGeometry();
            const x = lado * xe;
            gg.setAttribute("position", new THREE.Float32BufferAttribute([0, yR, z0, 0, yR, z1, x, ALT_PAREDE, z1, x, ALT_PAREDE, z0], 3));
            const vR = 0.5, vE = lado > 0 ? 1.0 : 0.0;
            gg.setAttribute("uv", new THREE.Float32BufferAttribute([u0, vR, u1, vR, u1, vE, u0, vE], 2));
            gg.setIndex(lado > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
            gg.computeVertexNormals();
            return gg;
        };
        for (const lado of [1, -1]) {
            const t = new THREE.Mesh(agua(lado), toon("#ffffff", {
                map: tex, transparent: true, opacity: 1, side: THREE.DoubleSide,
                emissive: new THREE.Color("#ffffff"), emissiveMap: tex, emissiveIntensity: 0.25
            }));
            t.castShadow = true; t.receiveShadow = true;
            g.add(t);
            casca.push(t);
        }
        const lant = new THREE.Mesh(box(6.5, 4.2, comp - 8), mat("#8fa1b5"));
        lant.position.set(0, yR - 0.1, comp / 2);
        lant.castShadow = true;
        g.add(lant);
        casca.push(lant);
        // contorno cartoon: paredes, oitoes, cumeeira e lanternim
        const lp: number[] = [];
        const seg = (a: number[], b: number[]) => lp.push(...a, ...b);
        const hx = larg / 2;
        for (const z of [0, comp]) { seg([-hx, 0, z], [hx, 0, z]); seg([-hx, 0, z], [-hx, ALT_PAREDE, z]); seg([hx, 0, z], [hx, ALT_PAREDE, z]); seg([-xe, ALT_PAREDE, z], [0, yR, z]); seg([xe, ALT_PAREDE, z], [0, yR, z]); }
        for (const x of [-hx, hx]) { seg([x, 0, 0], [x, 0, comp]); }
        for (const x of [-xe, xe]) seg([x, ALT_PAREDE, z0], [x, ALT_PAREDE, z1]);
        seg([0, yR, z0], [0, yR, z1]);
        for (const x of [-3.25, 3.25]) seg([x, yR + 2, 4], [x, yR + 2, comp - 4]);
        const gl = new THREE.BufferGeometry();
        gl.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
        const linhas = new THREE.LineSegments(gl, new THREE.LineBasicMaterial({ color: 0x1f2a3a, transparent: true, opacity: 0.7 }));
        g.add(linhas);
        casca.push(linhas as unknown as THREE.Mesh);

        const geoContorno = new THREE.EdgesGeometry(new THREE.BoxGeometry(larg, yR, comp).translate(0, yR / 2, comp / 2));
        po.contorno = new THREE.LineSegments(geoContorno, new THREE.LineBasicMaterial({ color: 0x4dabf7, transparent: true, opacity: 0 }));
        po.contorno.visible = false;
        g.add(po.contorno);

        po.alvoClique = new THREE.Mesh(new THREE.BoxGeometry(larg, yR + 1.6, comp).translate(0, (yR + 1.6) / 2, comp / 2), new THREE.MeshBasicMaterial());
        po.alvoClique.visible = false;
        po.alvoClique.userData.pid = p.id;
        g.add(po.alvoClique);

        g.add(po.detalhe);
        po.detalhe.visible = false;
        this.montarFornos(po, op);
        return po;
    }

    // ---------- predios de contexto (sem fornos) ----------
    // "Painel..." (sala desligada / Painel's 70/90): galpao igual aos das salas, telhado de duas aguas e lanternim, mais apagado.
    // resto (fundicao, sala auxiliar): galpao industrial com telhado em shed (dente de serra), igual as fotos.
    private montarContexto(p: Predio, g: THREE.Group,
        mat: (cor: string, extra?: THREE.MeshToonMaterialParameters) => THREE.MeshToonMaterial,
        box: (w: number, h: number, l: number) => THREE.BoxGeometry): void {
        const larg = p.largura, comp = p.comp;
        const add = (m: THREE.Mesh, x: number, y: number, z: number) => { m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
        if (/pasta/i.test(p.sala)) { this.montarSalaPasta(p, add, mat, box); return; }
        if (/^s0/i.test(p.sala)) {
            const H = p.baixo ? 11 : ALT_PAREDE;
            add(new THREE.Mesh(box(larg, H, comp), mat("#c9d0d8")), 0, H / 2, comp / 2);
            add(new THREE.Mesh(box(0.5, Math.min(4, H * 0.2), comp * 0.97), mat("#7f8d9c")), larg / 2, H * 0.62, comp / 2);
            add(new THREE.Mesh(box(0.5, Math.min(4, H * 0.2), comp * 0.97), mat("#7f8d9c")), -larg / 2, H * 0.62, comp / 2);
            const xe = larg / 2 + 0.6, ang = Math.atan(TAN_TELHADO);
            const aba = xe / Math.cos(ang);
            for (const lado of [-1, 1]) {
                const t = add(new THREE.Mesh(box(aba, 0.6, comp + 1.2), mat("#aab3bd")), lado * xe / 2, H + (xe / 2) * TAN_TELHADO, comp / 2);
                t.rotation.z = -lado * ang;
            }
            const yR = H + xe * TAN_TELHADO;
            add(new THREE.Mesh(box(6.5, 4.2, comp * 0.96), mat("#b8c0c9")), 0, yR + 1.6, comp / 2);
            g.add(contorno(new THREE.BoxGeometry(larg + 1, H, comp + 1).translate(0, H / 2, comp / 2)));
            return;
        }
        const alt = p.baixo ? 10 : 12.5, hDente = 3.2, passo = 11;
        add(new THREE.Mesh(box(larg, alt, comp), mat("#dfe4ea")), 0, alt / 2, comp / 2);
        add(new THREE.Mesh(box(larg + 0.2, 1.2, comp + 0.2), mat("#9aa6b4")), 0, 1.6, comp / 2);
        // dentes do shed: prisma (face inclinada cinza claro) + face vertical de vidro azulado, atravessando a largura
        const n = Math.max(1, Math.floor((comp - 2) / passo));
        const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(passo, 0), new THREE.Vector2(passo, hDente)]);
        const prisma = new THREE.ExtrudeGeometry(sh, { depth: larg - 1, bevelEnabled: false }).rotateY(-Math.PI / 2).translate((larg - 1) / 2, 0, 0);
        const vidro = new THREE.BoxGeometry(larg - 1.4, hDente * 0.8, 0.25).translate(0, hDente * 0.42, 0);
        const imP = new THREE.InstancedMesh(prisma, toon("#eef1f4"), n), imV = new THREE.InstancedMesh(vidro, toon("#7fa9c9"), n);
        const m4 = new THREE.Matrix4(), off = (comp - n * passo) / 2;
        for (let i = 0; i < n; i++) {
            m4.makeTranslation(0, alt, off + i * passo);
            imP.setMatrixAt(i, m4);
            m4.makeTranslation(0, alt, off + (i + 1) * passo - 0.15);
            imV.setMatrixAt(i, m4);
        }
        for (const im of [imP, imV]) { im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); g.add(im); }
        g.add(contorno(new THREE.BoxGeometry(larg, alt, comp).translate(0, alt / 2, comp / 2)));
    }

    // sala pasta (vista de cima igual a foto): z = ao longo do predio (0 = ponta longe da portaria), x = largura.
    // ~58% do comprimento = deposito de briquetes de pasta (montes pretos de piche + coque entre muros);
    // resto = fabrica: torre alta (refinaria vertical), predio anexo, 2 tanques de coque, tanques de piche mais baixos,
    // tubos e a correia que sobe do deposito pra torre
    private montarSalaPasta(p: Predio, add: (m: THREE.Mesh, x: number, y: number, z: number) => THREE.Mesh,
        mat: (cor: string, extra?: THREE.MeshToonMaterialParameters) => THREE.MeshToonMaterial,
        box: (w: number, h: number, l: number) => THREE.BoxGeometry): void {
        const L = p.comp, W = p.largura, zD = 0.58 * L, zF = 0.63 * L;
        const cil = (r: number, h: number) => new THREE.CylinderGeometry(r, r, h, 18);
        add(new THREE.Mesh(box(W, 0.3, L), mat("#a19e97")), 0, 0.15, L / 2);
        // deposito: muros de arrimo dos 2 lados e no fundo, montes pretos alongados
        for (const lado of [-1, 1]) add(new THREE.Mesh(box(1.4, 4.5, zD - 4), mat("#8d8a84")), lado * (W / 2 - 1), 2.25, 4 + (zD - 4) / 2);
        add(new THREE.Mesh(box(W - 2, 4.5, 1.4), mat("#8d8a84")), 0, 2.25, 4);
        const monte = new THREE.IcosahedronGeometry(1, 1);
        const montes: [number, number, number, number, number, string][] = [   // x, z, largura, altura, comprimento, cor
            [-11, 0.12, 22, 7, 0.16, "#2a2a2d"], [9, 0.14, 20, 6, 0.14, "#313135"], [-10, 0.31, 24, 8.5, 0.2, "#262629"],
            [10, 0.33, 21, 7.5, 0.18, "#2e2e31"], [-3, 0.49, 30, 9, 0.12, "#29292c"], [14, 0.5, 12, 4, 0.06, "#38383c"]];
        for (const [x, zr, w, h, lr, cor] of montes) {
            const m = add(new THREE.Mesh(monte, mat(cor)), x, 0.3, zr * L);
            m.scale.set(w / 2, h, lr * L / 2);
        }
        // correia: sai do fim do deposito e sobe ate a torre
        const zT = zF + 16, hT = 40;
        {
            const z0 = zD - 6, y0 = 3, z1 = zT - 10, y1 = hT - 8;
            const comp2 = Math.hypot(z1 - z0, y1 - y0);
            const c = add(new THREE.Mesh(box(3.2, 2.6, comp2), mat("#cfd4da")), -4, (y0 + y1) / 2, (z0 + z1) / 2);
            c.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
            for (const f of [0.35, 0.7]) add(new THREE.Mesh(box(1, y0 + (y1 - y0) * f, 1), mat("#8f9aa6")), -4, (y0 + (y1 - y0) * f) / 2, z0 + (z1 - z0) * f);
        }
        // torre alta (refinaria vertical) com o topo mais escuro e casa de maquinas
        add(new THREE.Mesh(box(18, hT, 20), mat("#8e959d")), -4, hT / 2, zT);
        add(new THREE.Mesh(box(18.4, 6, 20.4), mat("#5f666e")), -4, hT - 3, zT);
        add(new THREE.Mesh(box(9, 5, 9), mat("#b5bcc4")), -6, hT + 2.5, zT + 2);
        // predio anexo (mistura/prensa), mais baixo
        add(new THREE.Mesh(box(24, 15, 46), mat("#b9c0c8")), 2, 7.5, zT + 36);
        add(new THREE.Mesh(box(24.4, 1.2, 46.4), mat("#7f8a96")), 2, 15.2, zT + 36);
        // 2 tanques de coque (altos, topo conico)
        for (const k of [0, 1]) {
            const z = zF + 4 + k * 14;
            add(new THREE.Mesh(cil(6, 22), mat("#a9aeb4")), 17, 11, z);
            add(new THREE.Mesh(new THREE.ConeGeometry(6, 4, 18), mat("#959ba2")), 17, 24, z);
        }
        // tanques de piche (baixos e escuros) na ponta da portaria
        for (let k = 0; k < 3; k++) {
            const z = L - 30 + k * 10;
            add(new THREE.Mesh(cil(4.2, 9), mat("#3e4348")), -17, 4.5, z);
            add(new THREE.Mesh(cil(4.4, 0.6), mat("#2b2f33")), -17, 9.2, z);
        }
        // tubos de piche: dos tanques ate o anexo, num suporte
        for (const dy of [0, 1.3]) add(new THREE.Mesh(box(0.8, 0.8, 34), mat(dy ? "#c8b27a" : "#9fb3c8")), -11, 7 + dy, L - 42);
        for (const z of [L - 56, L - 42, L - 28]) add(new THREE.Mesh(box(0.8, 7, 0.8), mat("#8f9aa6")), -11, 3.5, z);
        // galpaozinho de briquetes prontos (saida pro deposito)
        add(new THREE.Mesh(box(14, 8, 18), mat("#c9cfd6")), 14, 4, zF - 2);
    }

    // ---------- fornos (instanced por galpao, no referencial local do galpao) ----------
    private montarFornos(po: PredioObj, op: OpcoesCena): void {
        const p = po.p;
        po.slots = [new Array(p.nLinha).fill(-1), new Array(p.nLinha).fill(-1)];
        const lista: { i: number; cx: number; cz: number }[] = [];
        this.fornos.forEach((f, i) => {
            if (!f.pos || f.pos.predio !== p) return;
            const cx = (p.corredor / 2 + p.fornoLarg / 2) * (f.pos.linha === 0 ? 1 : -1);
            const cz = sForno(p, f.pos.pos);
            po.slots[f.pos.linha][f.pos.pos] = i;
            lista.push({ i, cx, cz });
        });
        if (!lista.length) return;
        const W = p.fornoLarg, L = p.fornoComp, u = W / 4.47;
        const hC = 1.3 * u, eb = 0.14 * u, topo = hC + eb;
        const pf = p.tipo === "pf";
        const caixa = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
        const cil = new THREE.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0);
        const cone = new THREE.ConeGeometry(0.5, 1, 10).translate(0, 0.5, 0);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
        type Peca = [number, number, number, number, number, number];
        const criar = (geo: THREE.BufferGeometry, cor: string | null, pecas: Peca[], sombra = true): THREE.InstancedMesh => {
            const total = lista.length * pecas.length;
            const mt = toon(0xffffff);
            if (cor) mt.color.set(cor);
            const im = new THREE.InstancedMesh(geo, mt, total);
            let k = 0;
            for (const it of lista) {
                for (const [x, y, z, sx, sy, sz] of pecas) {
                    m4.compose(v.set(it.cx + x, y, it.cz + z), q, s.set(sx, sy, sz));
                    im.setMatrixAt(k++, m4);
                }
            }
            im.instanceMatrix.needsUpdate = true;
            im.castShadow = sombra; im.receiveShadow = true;
            im.computeBoundingSphere();
            po.detalhe.add(im);
            return im;
        };
        po.corpo = criar(caixa.clone(), null, [[0, 0, 0, W, hC, L]]);
        po.borda = criar(caixa.clone(), null, [[0, hC, 0, W * 1.04, eb, L * 1.02]]);
        po.mapa = lista.map(it => it.i);
        lista.forEach((it, k) => this.posFornoPredio.set(it.i, { po, inst: k, cx: it.cx, cz: it.cz }));
        criar(caixa.clone(), "#5b6573", [[0, 0, L / 2 + 0.15 * u, W * 0.33, hC * 0.85, 0.3 * u], [0, 0, -L / 2 - 0.15 * u, W * 0.33, hC * 0.85, 0.3 * u]]);
        let alturaTotal: number;
        if (!pf) {
            const hAn = 1.5 * u;
            criar(caixa.clone(), "#343a42", [[0, topo, 0, W * 0.5, hAn, L * 0.78]]);
            criar(caixa.clone(), "#8a94a3", [[W * 0.21, topo + hAn, 0, W * 0.07, 0.35 * u, L * 0.95], [-W * 0.21, topo + hAn, 0, W * 0.07, 0.35 * u, L * 0.95]]);
            const pinos: Peca[] = [];
            for (const fx of [-0.09, 0.09]) for (let j = 0; j < 4; j++) pinos.push([fx * W, topo + hAn, (-0.3 + j * 0.2) * L, 0.18 * u, 0.6 * u, 0.18 * u]);
            criar(cil.clone(), "#aeb6c1", pinos, false);
            const port: Peca[] = [];
            for (const sz of [-1, 1]) {
                const z = sz * L * 0.44;
                port.push([W * 0.3, topo, z, 0.16 * u, hAn + 0.9 * u, 0.16 * u], [-W * 0.3, topo, z, 0.16 * u, hAn + 0.9 * u, 0.16 * u], [0, topo + hAn + 0.9 * u, z, W * 0.66, 0.22 * u, 0.22 * u]);
            }
            criar(caixa.clone(), "#7b8696", port);
            alturaTotal = topo + hAn + 1.12 * u;
        } else {
            const hCap = 0.9 * u, hViga = 1.2 * u;
            criar(caixa.clone(), "#6e7887", [[0, topo, 0, W * 0.8, hCap, L * 0.94]]);
            criar(caixa.clone(), "#56606d", [[0, topo + hCap, 0, W * 0.26, hViga, L * 0.9]]);
            const yS = topo + hCap + hViga * 0.35;
            criar(cil.clone(), op.corSilo, [[W * 0.06, yS, L * 0.3, 1.1 * u, 1.1 * u, 1.1 * u], [W * 0.06, yS, -L * 0.3, 1.1 * u, 1.1 * u, 1.1 * u]]);
            criar(cone.clone(), op.corSilo, [[W * 0.06, yS + 1.1 * u, L * 0.3, 1.1 * u, 0.45 * u, 1.1 * u], [W * 0.06, yS + 1.1 * u, -L * 0.3, 1.1 * u, 0.45 * u, 1.1 * u]]);
            criar(caixa.clone(), "#3f4651", [[-W * 0.2, yS, L * 0.3, 0.6 * u, 0.7 * u, 0.6 * u], [-W * 0.2, yS, -L * 0.3, 0.6 * u, 0.7 * u, 0.6 * u]]);
            alturaTotal = yS + 1.55 * u;
        }
        // caixa invisivel de clique (pega silo, pino etc.)
        const hit = new THREE.InstancedMesh(caixa.clone(), new THREE.MeshBasicMaterial(), lista.length);
        lista.forEach((it, k) => { m4.compose(v.set(it.cx, 0, it.cz), q, s.set(W * 1.05, alturaTotal, L + 0.6 * u)); hit.setMatrixAt(k, m4); });
        hit.instanceMatrix.needsUpdate = true;
        hit.visible = false;
        hit.computeBoundingSphere();
        po.hit = hit;
        po.detalhe.add(hit);
        po.detalhe.userData.alturaForno = alturaTotal;
    }

    // ================= cores, raio X, selecao =================
    public atualizarCores(cores: string[], apagado: boolean[], realce?: boolean[]): void {
        this.cores = cores;
        this.realce = realce || null;
        const c = new THREE.Color(), cb = new THREE.Color(), cinza = new THREE.Color("#4a5563"), fundo = new THREE.Color("#e9ecef");
        for (const po of this.predios) {
            if (po.corpo) {
                po.mapa.forEach((i, k) => {
                    c.set(cores[i] || "#adb5bd");
                    cb.copy(c).lerp(cinza, 0.4);
                    if (apagado[i]) { c.lerp(fundo, 0.7); cb.lerp(fundo, 0.7); }
                    po.corpo.setColorAt(k, c);
                    po.borda.setColorAt(k, cb);
                });
                if (po.corpo.instanceColor) po.corpo.instanceColor.needsUpdate = true;
                if (po.borda.instanceColor) po.borda.instanceColor.needsUpdate = true;
            }
            this.pintarTelhado(po, cores, apagado);
        }
        this.pedirRender();
    }

    private pintarTelhado(po: PredioObj, cores: string[], apagado: boolean[]): void {
        const cv = po.texCanvas;
        if (!cv) return;
        const ctx = cv.getContext("2d");
        const p = po.p;
        ctx.fillStyle = COR_TELHADO;
        ctx.fillRect(0, 0, cv.width, cv.height);
        const meio = cv.height / 2;
        for (let linha = 0; linha < 2; linha++) {
            for (let pos = 0; pos < p.nLinha; pos++) {
                const i = po.slots[linha] ? po.slots[linha][pos] : -1;
                const s0 = sForno(p, pos) - p.fornoComp / 2, s1 = s0 + p.fornoComp;
                const x0 = (s0 / p.comp) * cv.width, x1 = (s1 / p.comp) * cv.width;
                const y0 = linha === 0 ? 2 : meio + 2;
                if (i < 0) {
                    ctx.fillStyle = "#d3d8de";
                    ctx.fillRect(x0, y0, Math.max(1, x1 - x0 - 1), meio - 4);
                    continue;
                }
                const col = new THREE.Color(cores[i] || "#adb5bd");
                if (this.realce && !this.realce[i]) col.lerp(new THREE.Color(COR_TELHADO), 0.55);
                if (apagado[i]) col.lerp(new THREE.Color(COR_TELHADO), 0.75);
                ctx.fillStyle = "#" + col.getHexString();
                ctx.fillRect(x0, y0, Math.max(1, x1 - x0 - 1), meio - 4);
            }
        }
        po.tex.needsUpdate = true;
    }

    public definirRaioX(pids: Set<number>, animar = true): void {
        for (const po of this.predios) {
            if (po.p.contexto) continue;
            po.alvoRaioX = pids.has(po.p.id) ? 1 : 0;
            if (!animar) po.raioX = po.alvoRaioX;
        }
        this.aplicarRaioX();
        this.iniciarAnimacao();
    }

    private aplicarRaioX(): boolean {
        let mudando = false;
        // com uma sala aberta, as outras ficam quase transparentes
        const salas = this.predios.filter(po => !po.p.contexto);
        const aberta = salas.some(po => po.alvoRaioX > 0.5) && salas.some(po => po.alvoRaioX < 0.5);
        if (this.fabrica) this.fabrica.abrir(aberta);
        for (const po of this.predios) {
            if (po.p.contexto) continue;
            if (Math.abs(po.raioX - po.alvoRaioX) > 0.001) {
                po.raioX += Math.sign(po.alvoRaioX - po.raioX) * Math.min(0.12, Math.abs(po.alvoRaioX - po.raioX));
                mudando = true;
            } else po.raioX = po.alvoRaioX;
            const k = po.raioX;
            const fraco = aberta && po.alvoRaioX < 0.5 ? 0.1 : 1;
            for (const m of po.casca) {
                const mt = m.material as THREE.MeshStandardMaterial;
                mt.opacity = (1 - 0.9 * k) * fraco;
                mt.depthWrite = m.castShadow = k < 0.5 && fraco === 1;
            }
            for (const m of po.fachada) {
                const mt = m.material as THREE.MeshToonMaterial;
                mt.opacity = (1 - k) * fraco;
                m.visible = mt.opacity > 0.02;
                mt.depthWrite = m.castShadow = mt.opacity > 0.5;
            }
            const cm = po.contorno.material as THREE.LineBasicMaterial;
            cm.opacity = k;
            po.contorno.visible = k > 0.01;
            po.detalhe.visible = k > 0.01;
        }
        return mudando;
    }

    public definirHover(i: number): void {
        if (i === this.hoverI) return;
        this.hoverI = i;
        const info = i >= 0 ? this.posFornoPredio.get(i) : null;
        if (!info || info.po.raioX < 0.5) {
            this.contornoHover.visible = false;
        } else {
            const p = info.po.p;
            const h = (info.po.detalhe.userData.alturaForno as number) * 1.04;
            this.contornoHover.position.copy(this.localParaMundo(info.po, info.cx, 0, info.cz));
            this.contornoHover.rotation.set(0, info.po.grupo.rotation.y, 0);
            this.contornoHover.scale.set(p.fornoLarg * 1.15 * ESC_LARG, h, p.fornoComp * 1.1);
            this.contornoHover.visible = true;
        }
        this.pedirRender();
    }

    public definirHoverPredio(pid: number): void {
        if (pid === this.hoverP) return;
        this.hoverP = pid;
        const po = pid >= 0 ? this.predios[pid] : null;
        if (!po || po.p.contexto || po.raioX > 0.5) {
            this.predioHover.visible = false;
        } else {
            const p = po.p;
            this.predioHover.position.copy(this.localParaMundo(po, 0, 0, 0));
            this.predioHover.rotation.set(0, po.grupo.rotation.y, 0);
            this.predioHover.scale.set(p.largura * ESC_LARG + 1.5, po.alturaTopo + 1, p.comp + 1.5);
            // a caixa de contorno esta centrada em x e com base em y=0: desloca pro meio do comprimento
            const meio = this.localParaMundo(po, 0, 0, p.comp / 2);
            this.predioHover.position.copy(meio);
            this.predioHover.visible = true;
        }
        this.pedirRender();
    }

    public definirSelecao(idxs: number[]): void {
        for (const a of this.aneis) { this.scene.remove(a); this.descartar(a); }
        this.aneis = [];
        for (const i of idxs.slice(0, 400)) {
            const info = this.posFornoPredio.get(i);
            if (!info) continue;
            const p = info.po.p;
            // varios selecionados: anel menor pra nao encavalar com o vizinho (passo ~7,5 m)
            const multi = idxs.length > 1;
            const r = Math.max(p.fornoLarg, p.fornoComp) * (multi ? 0.47 : 0.6);
            const anel = new THREE.Mesh(
                new THREE.RingGeometry(r, r + (multi ? 0.32 : 0.45), 48).rotateX(-Math.PI / 2),
                new THREE.MeshBasicMaterial({ color: 0x1c7ed6, transparent: true, opacity: 0.95, depthWrite: false })
            );
            anel.position.copy(this.localParaMundo(info.po, info.cx, 0.35, info.cz));
            anel.renderOrder = 5;
            this.scene.add(anel);
            this.aneis.push(anel);
        }
        this.pedirRender();
    }

    // zonas da carcaca do forno selecionado, pintadas nas faces do forno
    public definirZonas(i: number, ordem: string[], cores: (string | null)[]): void {
        for (const po of this.predios) {
            if (po.zonas) { po.detalhe.remove(po.zonas); this.descartar(po.zonas); po.zonas = null; }
        }
        this.zonaForno = -1;
        const info = i >= 0 ? this.posFornoPredio.get(i) : null;
        if (!info || !cores || !ordem.length) { this.pedirRender(); return; }
        const po = info.po, p = po.p;
        const W = p.fornoLarg, L = p.fornoComp, u = W / 4.47, hC = 1.3 * u;
        const linha = this.fornos[i].pos.linha;
        // lado interno = face voltada pro corredor central; cabeceira A = ponta do inicio do galpao
        const sInt = linha === 0 ? -1 : 1;
        const g = new THREE.Group();
        const esp = 0.08, gap = 0.06;
        const caixa = new THREE.BoxGeometry(1, 1, 1);
        const painel = (cor: string, x: number, z: number, sx: number, sz: number) => {
            const m = new THREE.Mesh(caixa, new THREE.MeshStandardMaterial({ color: cor, roughness: 0.5, emissive: new THREE.Color(cor), emissiveIntensity: 0.35 }));
            m.position.set(info.cx + x, hC * 0.5, info.cz + z);
            m.scale.set(sx, hC * 0.86, sz);
            g.add(m);
        };
        ordem.forEach((nome, k) => {
            const cor = cores[k];
            if (!cor) return;
            const z = nome.toLowerCase();
            const mLat = /^(int|ext)(\d)$/.exec(z);
            const mCab = /^cab([ab])(int|ext)?(\d)$/.exec(z);
            if (mLat) {
                const n = Number(mLat[2]);
                if (n < 1 || n > 6) return;
                const lado = mLat[1] === "int" ? sInt : -sInt;
                const zc = -L / 2 + (n - 0.5) * (L / 6);
                painel(cor, lado * (W / 2 + esp / 2 + 0.02), zc, esp, L / 6 - gap);
            } else if (mCab) {
                // ordem na cabeceira: Int1, Int2, 1, 2, 3, Ext2, Ext1 (do lado interno pro externo)
                const sub = mCab[2] || "";
                const n = Number(mCab[3]);
                let slot: number;
                if (sub === "int") slot = n === 1 ? 0 : 1;
                else if (sub === "ext") slot = n === 1 ? 6 : 5;
                else slot = 1 + n;
                if (slot < 0 || slot > 6) return;
                const xIntFace = sInt * W / 2;
                const x = xIntFace - sInt * (slot + 0.5) * (W / 7);
                const ponta = mCab[1] === "a" ? -1 : 1;
                painel(cor, x, ponta * (L / 2 + esp / 2 + 0.02), W / 7 - gap, esp);
            }
        });
        po.detalhe.add(g);
        po.zonas = g;
        this.zonaForno = i;
        this.pedirRender();
    }

    // posicao no mundo de uma zona (pra rotulo do valor)
    public posicaoZona(i: number, nome: string): THREE.Vector3 | null {
        const info = this.posFornoPredio.get(i);
        if (!info) return null;
        const p = info.po.p, W = p.fornoLarg, L = p.fornoComp, hC = 1.3 * W / 4.47;
        const sInt = this.fornos[i].pos.linha === 0 ? -1 : 1;
        const z = nome.toLowerCase();
        const mLat = /^(int|ext)(\d)$/.exec(z);
        const mCab = /^cab([ab])(int|ext)?(\d)$/.exec(z);
        let x = 0, zz = 0;
        if (mLat) {
            const n = Number(mLat[2]);
            const lado = mLat[1] === "int" ? sInt : -sInt;
            x = lado * (W / 2 + 0.4); zz = -L / 2 + (n - 0.5) * (L / 6);
        } else if (mCab) {
            const sub = mCab[2] || "", n = Number(mCab[3]);
            const slot = sub === "int" ? (n === 1 ? 0 : 1) : sub === "ext" ? (n === 1 ? 6 : 5) : 1 + n;
            x = sInt * W / 2 - sInt * (slot + 0.5) * (W / 7);
            zz = (mCab[1] === "a" ? -1 : 1) * (L / 2 + 0.4);
        } else return null;
        return this.localParaMundo(info.po, info.cx + x, hC * 0.5 / ESC_ALT, info.cz + zz);
    }

    private localParaMundo(po: PredioObj, x: number, y: number, z: number): THREE.Vector3 {
        po.grupo.updateMatrixWorld(true);
        return new THREE.Vector3(x, y, z).applyMatrix4(po.grupo.matrixWorld);
    }

    // ================= consultas pro overlay / minimapa =================
    public centroForno(i: number, topo = true): THREE.Vector3 | null {
        const info = this.posFornoPredio.get(i);
        if (!info) return null;
        const h = topo ? (info.po.detalhe.userData.alturaForno as number) / ESC_ALT : 0;
        return this.localParaMundo(info.po, info.cx, h, info.cz);
    }

    public predioVisivelRaioX(pid: number): boolean {
        const po = this.predios[pid];
        return !!po && po.raioX > 0.5;
    }

    public alturaTopoPredio(pid: number): number {
        const po = this.predios[pid];
        return po ? po.alturaTopo + (po.p.cota || 0) : ALT_PAREDE;
    }

    public projetar(v: THREE.Vector3): { x: number; y: number; ok: boolean } {
        const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
        const p = v.clone().project(this.camera);
        const ok = p.z > -1 && p.z < 1;
        return { x: (p.x + 1) / 2 * w, y: (1 - p.y) / 2 * h, ok };
    }

    public mundo(x: number, y: number, h = 0): THREE.Vector3 { return this.v3(x, y, h); }

    public distanciaAlvo(): number { return this.camera.position.distanceTo(this.controls.target); }

    public alvoPlanta(): { x: number; y: number } {
        return { x: this.controls.target.x, y: -this.controls.target.z };
    }

    // pegada da camera no chao (pro minimapa)
    public pegada(): { x: number; y: number }[] {
        const pts: { x: number; y: number }[] = [];
        const plano = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        const lim = Math.max(this.limites.maxX - this.limites.minX, this.limites.maxY - this.limites.minY) * 3;
        for (const [nx, ny] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
            const alvo = new THREE.Vector3();
            const hit = this.raycaster.ray.intersectPlane(plano, alvo);
            if (hit) {
                const d = alvo.clone().sub(this.camera.position);
                if (d.length() > lim) alvo.copy(this.camera.position).add(d.setLength(lim));
                pts.push({ x: alvo.x, y: -alvo.z });
            } else {
                const dir = this.raycaster.ray.direction.clone(); dir.y = 0;
                const a = this.camera.position.clone().add(dir.setLength(lim));
                pts.push({ x: a.x, y: -a.z });
            }
        }
        return pts;
    }

    // ================= camera =================
    private enquadrar(pontos: THREE.Vector3[], dir: THREE.Vector3, alvo: THREE.Vector3, folga = 0.86): THREE.Vector3 {
        const cam = this.camera.clone();
        cam.updateProjectionMatrix();
        const W = this.larg, H = this.alt, m = this.margens;
        const lw = Math.max(40, W - m.esq - m.dir), lh = Math.max(40, H - m.topo - m.base);
        const x0 = m.esq + lw * (1 - folga) / 2, x1 = W - m.dir - lw * (1 - folga) / 2;
        const y0 = m.topo + lh * (1 - folga) / 2, y1 = H - m.base - lh * (1 - folga) / 2;
        const cabe = (dist: number) => {
            cam.position.copy(alvo).addScaledVector(dir, dist);
            cam.lookAt(alvo);
            cam.updateMatrixWorld(true);
            return pontos.every(pt => {
                const vc = pt.clone().applyMatrix4(cam.matrixWorldInverse);
                if (vc.z > -cam.near) return false; // atras da camera
                const q = pt.clone().project(cam);
                const sx = (q.x + 1) / 2 * W, sy = (1 - q.y) / 2 * H;
                return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1;
            });
        };
        let lo = 5, hi = Math.max(50, Math.min(60000, this.camera.far * 0.8));
        for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (cabe(m)) hi = m; else lo = m; }
        return alvo.clone().addScaledVector(dir, hi);
    }

    // vista padrao parecida com a foto aerea: de fora do vertice olhando pra dentro do V
    private direcaoVista(elevGraus: number): THREE.Vector3 {
        const e = elevGraus * Math.PI / 180;
        return new THREE.Vector3(this.dirVista.x * Math.cos(e), Math.sin(e), -this.dirVista.y * Math.cos(e)).normalize();
    }

    public vistaPlanta(animar = true): void {
        this.refazerVista = animar ? null : () => this.vistaPlanta(false);
        const L = this.limites;
        let alvo = this.v3((L.minX + L.maxX) / 2, (L.minY + L.maxY) / 2, 0);
        let pts = [this.v3(L.minX, L.minY), this.v3(L.maxX, L.minY), this.v3(L.maxX, L.maxY), this.v3(L.minX, L.maxY)];
        // na vista 3D enquadra os cantos reais de todos os galpoes com fornos, inteiros (vista mais ampla, os 2 bracos
        // completos ate a S07). Mesma direcao de antes: de fora do vertice olhando pro V
        if (!this.topo && this.planta) {
            pts = [];
            for (const p of this.planta.predios) {
                if (p.contexto) continue;
                for (const sp of [0, p.comp]) for (const t of [-p.largura / 2, p.largura / 2]) {
                    const k = pontoPredio(p, sp, t);
                    pts.push(this.v3(k.x, k.y, 0), this.v3(k.x, k.y, ALT_PAREDE));
                }
            }
            if (!pts.length) pts = this.planta.predios.flatMap(p => cantosPredio(p, 6).map(k => this.v3(k.x, k.y, 0)));
            alvo = pts.reduce((acc, v) => acc.add(v), new THREE.Vector3()).multiplyScalar(1 / pts.length);
            alvo.y = 0;
        }
        const dir = this.topo ? new THREE.Vector3(0, 1, 0.0001).normalize() : this.direcaoVista(22);
        this.irPara(this.enquadrar(pts, dir, alvo, this.topo ? 0.92 : 1.08), alvo, animar);   // 1.08: zoom maior, as pontas dos bracos podem encostar na borda
    }

    public vistaPredio(pid: number, animar = true): void { this.vistaPredios([pid], animar); }

    // "abre" a sala: camera desce perto da cabeceira inicial e olha ao longo do galpao (perspectiva 3/4),
    // os fornos da frente ficam grandes e o resto da sala some no fundo. Na vista de topo, enquadra tudo.
    public vistaPredios(pids: number[], animar = true): void {
        this.refazerVista = animar ? null : () => this.vistaPredios(pids, false);
        const objs = pids.map(id => this.predios[id]).filter(po => !!po);
        if (!objs.length) return;
        const p = objs[0].p;
        if (this.topo) {
            const pts: THREE.Vector3[] = [];
            let sx = 0, sy = 0;
            for (const po of objs) for (const q of cantosPredio(po.p, 4)) { pts.push(this.v3(q.x, q.y, 0)); sx += q.x; sy += q.y; }
            const alvo = this.v3(sx / pts.length, sy / pts.length, 0);
            this.irPara(this.enquadrar(pts, new THREE.Vector3(0, 1, 0.0001).normalize(), alvo, 0.92), alvo, animar);
            return;
        }
        // alvo no primeiro terco do(s) galpao(oes); enquadra a metade inicial
        const pts: THREE.Vector3[] = [];
        let ax = 0, ay = 0;
        for (const po of objs) {
            const q = po.p;
            const c = pontoPredio(q, q.comp * 0.16, 0);
            ax += c.x; ay += c.y;
            for (const s of [0, q.comp * 0.32]) for (const t of [-q.largura / 2, q.largura / 2]) {
                const k = pontoPredio(q, s, t);
                pts.push(this.v3(k.x, k.y, 0), this.v3(k.x, k.y, po.alturaTopo));
            }
        }
        const alvo = this.v3(ax / objs.length, ay / objs.length, 2);
        const e = 30 * Math.PI / 180;
        const dirLado = (sinal: number) => {
            const eixo = new THREE.Vector3(p.ux, 0, -p.uy).normalize();
            const lado = new THREE.Vector3(p.nx, 0, -p.ny).normalize();
            const d = eixo.multiplyScalar(-0.78).addScaledVector(lado, 0.62 * sinal);
            d.y = 0; d.normalize();
            d.multiplyScalar(Math.cos(e)); d.y = Math.sin(e); return d.normalize();
        };
        // olha pelo lado q nao tem outro predio na frente (ex.: S03 tem a S01 desligada de um lado).
        // Testa os 2 lados: conta quantos raios camera -> fornos batem em outro predio e fica com o mais livre
        const amostras: THREE.Vector3[] = [];
        for (const po of objs) {
            const q = po.p;
            for (const f of [0.04, 0.1, 0.16, 0.22, 0.3]) for (const t of [-q.largura / 4, q.largura / 4]) {
                const k = pontoPredio(q, q.comp * f, t);
                amostras.push(this.v3(k.x, k.y, (q.cota || 0) + 3));
            }
        }
        const outros = this.predios.filter(po => pids.indexOf(po.p.id) < 0);
        const opcoes = [1, -1].map(sinal => {
            const d = dirLado(sinal);
            const pos = this.enquadrar(pts, d, alvo, 0.94);
            let bloq = 0;
            for (const a of amostras) if (outros.some(po => this.segmentoCortaPredio(pos, a, po))) bloq++;
            return { pos, bloq };
        });
        const melhor = opcoes[1].bloq < opcoes[0].bloq ? opcoes[1] : opcoes[0];   // empate: lado padrao
        this.irPara(melhor.pos, alvo, animar);
    }

    // o segmento a->b (mundo) atravessa a caixa do predio? (caixa no referencial do galpao: s ao longo, t de lado, h altura)
    private segmentoCortaPredio(a: THREE.Vector3, b: THREE.Vector3, po: PredioObj): boolean {
        const p = po.p;
        const loc = (v: THREE.Vector3) => {
            const x = v.x - p.x, y = -v.z - p.y;
            return [x * p.ux + y * p.uy, x * p.nx + y * p.ny, v.y];
        };
        const la = loc(a), lb = loc(b);
        const cota = p.cota || 0;
        const min = [0, -p.largura / 2, cota], max = [p.comp, p.largura / 2, cota + po.alturaTopo];
        let t0 = 0, t1 = 1;
        for (let k = 0; k < 3; k++) {
            const d = lb[k] - la[k];
            if (Math.abs(d) < 1e-9) { if (la[k] < min[k] || la[k] > max[k]) return false; continue; }
            let u = (min[k] - la[k]) / d, w = (max[k] - la[k]) / d;
            if (u > w) { const tmp = u; u = w; w = tmp; }
            t0 = Math.max(t0, u); t1 = Math.min(t1, w);
            if (t0 > t1) return false;
        }
        return true;
    }

    public vistaForno(i: number, animar = true): void {
        this.refazerVista = null;
        const info = this.posFornoPredio.get(i);
        if (!info) return;
        const p = info.po.p;
        const alvo = this.localParaMundo(info.po, info.cx, 1.5, info.cz);
        const dist = Math.max(28, p.passo * 5.2);
        if (this.topo) {
            this.irPara(alvo.clone().addScaledVector(new THREE.Vector3(0, 1, 0.0001).normalize(), dist), alvo, animar);
            return;
        }
        // camera do lado da fileira do proprio forno (pelo deslocamento lateral dele no galpao), senao a outra fileira
        // fica entre a camera e o forno
        const ladoPref = info.cx >= 0 ? 1 : -1;
        const dirDe = (lado: number, elevGraus: number) => {
            const nrm = new THREE.Vector3(p.nx, 0, -p.ny).multiplyScalar(lado);
            const eixo = new THREE.Vector3(p.ux, 0, -p.uy);
            const d = nrm.multiplyScalar(0.92).addScaledVector(eixo, -0.38);
            d.y = 0; d.normalize();
            const e = elevGraus * Math.PI / 180;
            d.multiplyScalar(Math.cos(e)); d.y = Math.sin(e); return d.normalize();
        };
        // a camera nao pode ficar atras/dentro de outro galpao (ex.: S04 tem a S01/S02 do lado).
        // Testa o lado da fileira, depois o outro lado, depois mais alto; fica com o 1o q nao tem nada na frente
        const amostras = [-1, 0, 1].map(k => this.localParaMundo(info.po, info.cx, 1.5, info.cz + k * p.passo));
        const outros = this.predios.filter(po => po !== info.po);
        let melhor: { pos: THREE.Vector3; bloq: number } | null = null;
        for (const elev of [34, 48, 62]) {
            for (const lado of [ladoPref, -ladoPref]) {
                const pos = alvo.clone().addScaledVector(dirDe(lado, elev), dist);
                let bloq = 0;
                for (const a of amostras) if (outros.some(po => this.segmentoCortaPredio(pos, a, po))) bloq++;
                if (!melhor || bloq < melhor.bloq) melhor = { pos, bloq };
                if (bloq === 0) break;
            }
            if (melhor && melhor.bloq === 0) break;
        }
        this.irPara(melhor ? melhor.pos : alvo.clone().addScaledVector(dirDe(ladoPref, 34), dist), alvo, animar);
    }

    public irParaPonto(x: number, y: number): void {
        const alvo = this.v3(x, y, 0);
        const delta = this.camera.position.clone().sub(this.controls.target);
        this.irPara(alvo.clone().add(delta), alvo, true);
    }

    public definirTopo(on: boolean): void {
        this.topo = on;
        this.controls.enableRotate = !on;
        this.controls.maxPolarAngle = on ? 0.0001 : 1.45;
        this.controls.minPolarAngle = 0;
        const alvo = this.controls.target.clone();
        const d = this.distanciaAlvo();
        const pos = on ? alvo.clone().add(new THREE.Vector3(0, d, 0.001)) : alvo.clone().addScaledVector(this.direcaoVista(36), d);
        this.irPara(pos, alvo, true);
    }

    public ehTopo(): boolean { return this.topo; }

    private irPara(pos: THREE.Vector3, alvo: THREE.Vector3, animar: boolean): void {
        if (!animar) {
            this.camera.position.copy(pos);
            this.controls.target.copy(alvo);
            this.controls.update();
            this.atualizarSombra();
            this.atualizarNeblina();
            this.ev.camera();
            this.pedirRender();
            return;
        }
        this.voo = {
            de: this.camera.position.clone(), ate: pos.clone(),
            alvoDe: this.controls.target.clone(), alvoAte: alvo.clone(),
            t0: performance.now(), dur: 950
        };
        this.iniciarAnimacao();
    }

    private iniciarAnimacao(): void {
        if (this.animando) return;
        this.animando = true;
        const passo = () => {
            let continuar = false;
            if (this.voo) {
                const t = Math.min(1, (performance.now() - this.voo.t0) / this.voo.dur);
                const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
                // arco suave: sobe um pouco no meio do voo
                const pos = this.voo.de.clone().lerp(this.voo.ate, e);
                const alvo = this.voo.alvoDe.clone().lerp(this.voo.alvoAte, e);
                const subida = Math.sin(Math.PI * e) * this.voo.de.distanceTo(this.voo.ate) * 0.12;
                pos.y += subida;
                this.camera.position.copy(pos);
                this.controls.target.copy(alvo);
                this.camera.lookAt(alvo);
                if (t >= 1) { this.voo = null; this.controls.update(); }
                else continuar = true;
                this.atualizarSombra();
                this.atualizarNeblina();
                this.ev.camera();
            }
            if (this.aplicarRaioX()) continuar = true;
            this.renderAgora();
            if (continuar) requestAnimationFrame(passo);
            else this.animando = false;
        };
        requestAnimationFrame(passo);
    }

    private atualizarNeblina(): void {
        const f = this.scene.fog as THREE.Fog;
        const d = this.distanciaAlvo();
        f.near = Math.max(400, d * 1.05);
        f.far = Math.max(1600, d * 3.6);
    }

    // sombra acompanha a regiao que a camera olha (nitida de perto, ampla de longe)
    private atualizarSombra(): void {
        const alvo = this.controls.target;
        const d = this.distanciaAlvo();
        const tam = Math.max(60, Math.min(2200, d * 1.3));
        const sc = this.sol.shadow.camera as THREE.OrthographicCamera;
        sc.left = -tam; sc.right = tam; sc.top = tam; sc.bottom = -tam;
        sc.near = 1; sc.far = tam * 4 + 3000;
        sc.updateProjectionMatrix();
        const dirSol = new THREE.Vector3(0.45, 0.78, 0.43).normalize();
        this.sol.position.copy(alvo).addScaledVector(dirSol, tam * 1.5 + 1200);
        this.sol.target.position.copy(alvo);
        this.sol.target.updateMatrixWorld();
    }

    // ================= render =================
    // resolucao interna do canvas (pixels por px CSS). O visual sobe ela quando o relatorio ta com zoom (ex.: 123% no Servico)
    public definirResolucao(r: number): void {
        if (Math.abs(this.renderer.getPixelRatio() - r) < 0.01) return;
        this.renderer.setPixelRatio(r);
        this.renderer.setSize(this.larg, this.alt, false);
        this.pedirRender();
    }

    public redimensionar(w: number, h: number): void {
        this.renderer.setSize(w, h, false);
        this.larg = Math.max(1, w); this.alt = Math.max(1, h);
        this.aplicarOffset();
        this.pedirRender();
    }

    // area livre (sem os paineis): o centro da camera vai pro meio dela
    public definirMargens(m: { esq: number; dir: number; topo: number; base: number }): void {
        const mud = m.esq !== this.margens.esq || m.dir !== this.margens.dir || m.topo !== this.margens.topo || m.base !== this.margens.base;
        this.margens = { ...m };
        if (mud) {
            this.aplicarOffset();
            // a vista automatica (sem animacao) foi calculada antes dos paineis existirem: refaz com as margens certas
            if (this.refazerVista) { const f = this.refazerVista; this.refazerVista = null; f(); }
            this.ev.camera(); this.pedirRender();
        }
    }

    private aplicarOffset(): void {
        const W = this.larg, H = this.alt, m = this.margens;
        const sx = (m.esq - m.dir) / 2, sy = (m.topo - m.base) / 2;
        if (Math.abs(sx) < 0.5 && Math.abs(sy) < 0.5) {
            this.camera.aspect = W / H;
            this.camera.clearViewOffset();
        } else {
            const fw = W + 2 * Math.abs(sx), fh = H + 2 * Math.abs(sy);
            this.camera.aspect = fw / fh;
            this.camera.setViewOffset(fw, fh, sx < 0 ? 2 * Math.abs(sx) : 0, sy < 0 ? 2 * Math.abs(sy) : 0, W, H);
        }
        this.camera.updateProjectionMatrix();
    }

    public pedirRender(): void {
        if (this.renderPendente || this.animando) return;
        this.renderPendente = true;
        requestAnimationFrame(() => { this.renderPendente = false; this.renderAgora(); });
    }

    private renderAgora(): void {
        this.ceu.position.copy(this.camera.position);
        this.ceu.scale.setScalar(this.camera.far * 0.85);
        this.renderer.render(this.scene, this.camera);
        this.ev.renderizou();
    }

    // ================= interacao =================
    private ndc(e: MouseEvent): THREE.Vector2 {
        const r = this.canvas.getBoundingClientRect();
        return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    }

    public pegarForno(e: MouseEvent): number {
        this.raycaster.setFromCamera(this.ndc(e), this.camera);
        let melhor: { d: number; i: number } | null = null;
        for (const po of this.predios) {
            if (!po.hit || po.raioX < 0.5) continue;
            const hit = this.raycaster.intersectObject(po.hit, false)[0];
            if (hit && hit.instanceId !== undefined && (!melhor || hit.distance < melhor.d)) melhor = { d: hit.distance, i: po.mapa[hit.instanceId] };
        }
        return melhor ? melhor.i : -1;
    }

    private pegarPredio(e: MouseEvent): number {
        this.raycaster.setFromCamera(this.ndc(e), this.camera);
        const alvos = this.predios.filter(po => !po.p.contexto && po.alvoClique && po.raioX < 0.5).map(po => po.alvoClique);
        const hit = this.raycaster.intersectObjects(alvos, false)[0];
        return hit ? (hit.object.userData.pid as number) : -1;
    }

    private aoMover(e: PointerEvent): void {
        if (e.buttons !== 0) return;
        const i = this.pegarForno(e);
        this.definirHover(i);
        const pid = i >= 0 ? -1 : this.pegarPredio(e);
        this.definirHoverPredio(pid);
        this.canvas.style.cursor = i >= 0 || pid >= 0 ? "pointer" : "";
        this.ev.passouForno(i, e);
        if (i < 0) this.ev.passouPredio(pid, e);
    }

    private aoSoltar(e: PointerEvent): void {
        if (!this.down) return;
        const moveu = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y);
        const botao = this.down.b;
        this.down = null;
        if (moveu > 6 || botao !== 0) return;
        const agora = performance.now();
        const duplo = agora - this.ultimoClique < 320;
        this.ultimoClique = agora;
        const i = this.pegarForno(e);
        if (i >= 0) {
            if (duplo) this.ev.duploForno(i);
            else this.ev.clicouForno(i, e);
            return;
        }
        const pid = this.pegarPredio(e);
        if (pid >= 0) { this.ev.clicouPredio(pid); return; }
        this.ev.clicouVazio();
    }

    public nomeMaisProximo(): number {
        // galpao mais perto do alvo da camera (pra faixa da sala quando o usuario navega livre)
        const a = this.alvoPlanta();
        let melhor = -1, dm = Infinity;
        for (const po of this.predios) {
            if (po.p.contexto) continue;
            const p = po.p;
            const dx = a.x - p.x, dy = a.y - p.y;
            const s = Math.max(0, Math.min(p.comp, dx * p.ux + dy * p.uy));
            const t = dx * p.nx + dy * p.ny;
            const q = pontoPredio(p, s, Math.max(-p.largura / 2, Math.min(p.largura / 2, t)));
            const d = Math.hypot(a.x - q.x, a.y - q.y);
            if (d < dm) { dm = d; melhor = p.id; }
        }
        return melhor;
    }

    public alturaChao(x: number, y: number): number { return this.alturaTerreno(x, y); }
}

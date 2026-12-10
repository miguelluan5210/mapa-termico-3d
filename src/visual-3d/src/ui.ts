"use strict";

// Paineis em DOM por cima da cena: barra (analise, busca, vista), atalhos de sala, cartao do forno,
// lista de atencao, legenda, minimapa e a faixa da sala (todos os fornos da sala em 2 fileiras).
// Sem innerHTML: tudo criado com createElement/textContent.

import { Forno, ModoDef, Classe, Agrupamento, ConfigAnalise, fmt, corZona, textoSobre, MODOS, ModoId } from "./analise";
import { Planta, Predio, cantosPredio, Limites, posDeS } from "./layout";

export interface EventosUI {
    modo: (id: ModoId) => void;
    buscar: (txt: string) => void;
    planta: () => void;
    topo: (on: boolean) => void;
    sala: (nome: string) => void;
    forno: (i: number) => void;
    agrupamento: (id: number) => void;
    fechar: () => void;
    abrirMenu: (i: number, x: number, y: number) => void;
    centralizar: (i: number) => void;
    minimapa: (x: number, y: number) => void;
    faixa: (i: number) => void;
    faixaHover: (i: number, ev: MouseEvent) => void;
    breadcrumb: (nivel: "planta" | "sala") => void;
    voltar: () => void;
    redesenhar: () => void;
    rotulos: (on: boolean) => void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, txt?: string, pai?: HTMLElement): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt !== undefined) e.textContent = txt;
    if (pai) pai.appendChild(e);
    return e;
};
const limpar = (e: HTMLElement) => { while (e.firstChild) e.removeChild(e.firstChild); };

export class UI {
    private ev: EventosUI;
    public raiz: HTMLElement;
    private barra: HTMLDivElement;
    private migalha: HTMLDivElement;
    private selModo: HTMLSelectElement;
    private busca: HTMLInputElement;
    private btnTopo: HTMLButtonElement;
    private btn3d: HTMLButtonElement;
    private chips: HTMLDivElement;
    private painel: HTMLDivElement;
    private legenda: HTMLDivElement;
    private miniWrap: HTMLDivElement;
    private mini: HTMLCanvasElement;
    private faixaWrap: HTMLDivElement;
    private faixaTitulo: HTMLDivElement;
    private faixaCv: HTMLCanvasElement;
    private aviso: HTMLDivElement;
    private avisoFechado = "";
    private alertaVaz: HTMLDivElement;
    private alertaVazFechado = "";
    private msg: HTMLDivElement;
    private toast: HTMLDivElement;
    private toastTimer = 0;
    private miniTransform: { s: number; ox: number; oy: number; girar: boolean } | null = null;
    private faixaCelulas: { x: number; y: number; w: number; h: number; i: number }[] = [];
    private faixaHoverI = -1;
    private chavePainel = "";

    private trocarAssunto(chave: string): void {
        if (chave !== this.chavePainel) { this.chavePainel = chave; this.painel.scrollTop = 0; }
    }

    private btnVoltar: HTMLButtonElement;

    constructor(raiz: HTMLElement, ev: EventosUI) {
        this.raiz = raiz;
        this.ev = ev;

        this.barra = el("div", "mf-barra", undefined, raiz);
        const grpEsq = el("div", "mf-barra-grp", undefined, this.barra);
        // seta de voltar 1 nivel: forno -> raio X do galpao/sala -> planta. So aparece fora da planta
        this.btnVoltar = el("button", "mf-voltar", "←", grpEsq);
        this.btnVoltar.title = "Voltar (forno → fornos do galpão → planta)";
        this.btnVoltar.style.display = "none";
        this.btnVoltar.addEventListener("click", () => this.ev.voltar());
        const esq = el("div", "mf-barra-esq", undefined, grpEsq);
        el("div", "mf-titulo", "Mapa das Salas Fornos", esq);
        this.migalha = el("div", "mf-migalha", undefined, esq);

        const dir = el("div", "mf-barra-dir", undefined, this.barra);
        const grpModo = el("label", "mf-campo", undefined, dir);
        el("span", "mf-campo-rot", "Análise", grpModo);
        this.selModo = el("select", "mf-select", undefined, grpModo);
        for (const m of MODOS) {
            const o = el("option", undefined, m.nome, this.selModo);
            o.value = m.id;
        }
        this.selModo.addEventListener("change", () => this.ev.modo(this.selModo.value as ModoId));

        const grpBusca = el("div", "mf-busca", undefined, dir);
        this.busca = el("input", "mf-input", undefined, grpBusca);
        this.busca.type = "text";
        this.busca.placeholder = "Forno nº";
        this.busca.setAttribute("inputmode", "numeric");
        this.busca.addEventListener("keydown", e => {
            e.stopPropagation();
            if (e.key === "Enter") this.ev.buscar(this.busca.value);
        });
        const ir = el("button", "mf-btn mf-btn-azul", "Ir", grpBusca);
        ir.addEventListener("click", () => this.ev.buscar(this.busca.value));

        const vista = el("div", "mf-seg", undefined, dir);
        this.btn3d = el("button", "mf-seg-btn ativo", "3D", vista);
        this.btnTopo = el("button", "mf-seg-btn", "Topo", vista);
        this.btn3d.addEventListener("click", () => this.ev.topo(false));
        this.btnTopo.addEventListener("click", () => this.ev.topo(true));
        const bRot = el("button", "mf-btn ativo", "Rótulos", dir);   // abre com rotulos
        bRot.title = "Mostrar/esconder os rótulos (nomes, números e temperaturas) pra ver o mapa limpo";
        bRot.addEventListener("click", () => {
            const on = !bRot.classList.contains("ativo");
            bRot.classList.toggle("ativo", on);
            this.ev.rotulos(on);
        });
        const bPlanta = el("button", "mf-btn", "⌂ Planta", dir);
        bPlanta.title = "Voltar pra visão geral da planta";
        bPlanta.addEventListener("click", () => this.ev.planta());

        this.chips = el("div", "mf-chips", undefined, raiz);
        this.painel = el("div", "mf-painel", undefined, raiz);
        this.legenda = el("div", "mf-legenda", undefined, raiz);

        this.miniWrap = el("div", "mf-mini", undefined, raiz);
        this.mini = el("canvas", "mf-mini-cv", undefined, this.miniWrap);
        this.mini.addEventListener("click", e => this.cliqueMini(e));

        this.faixaWrap = el("div", "mf-faixa", undefined, raiz);
        this.faixaTitulo = el("div", "mf-faixa-tit", undefined, this.faixaWrap);
        this.faixaCv = el("canvas", "mf-faixa-cv", undefined, this.faixaWrap);
        this.faixaCv.addEventListener("click", e => {
            const i = this.celulaEm(e);
            if (i >= 0) this.ev.faixa(i);
        });
        this.faixaCv.addEventListener("mousemove", e => {
            const i = this.celulaEm(e);
            this.faixaCv.style.cursor = i >= 0 ? "pointer" : "";
            if (i !== this.faixaHoverI) { this.faixaHoverI = i; }
            this.ev.faixaHover(i, e);
        });
        this.faixaCv.addEventListener("mouseleave", e => { this.faixaHoverI = -1; this.ev.faixaHover(-1, e); });

        this.alertaVaz = el("div", "mf-alerta-vaz", undefined, raiz);
        this.alertaVaz.style.display = "none";
        this.aviso = el("div", "mf-aviso", undefined, raiz);
        this.aviso.title = "Clique pra esconder";
        this.aviso.addEventListener("click", () => { this.avisoFechado = this.aviso.textContent || ""; this.aviso.style.display = "none"; this.ev.redesenhar(); });
        this.msg = el("div", "mf-msg", undefined, raiz);
        this.toast = el("div", "mf-toast", undefined, raiz);
    }

    // ---------- estado geral ----------
    public mensagem(txt: string | null): void {
        this.msg.textContent = txt || "";
        this.msg.style.display = txt ? "" : "none";
        const vis = txt ? "none" : "";
        for (const e of [this.barra, this.chips, this.painel, this.legenda, this.miniWrap]) e.style.display = vis;
        if (txt) this.faixaWrap.style.display = "none";
    }

    public avisar(txt: string): void {
        this.toast.textContent = txt;
        this.toast.classList.add("vis");
        window.clearTimeout(this.toastTimer);
        this.toastTimer = window.setTimeout(() => this.toast.classList.remove("vis"), 3200);
    }

    // aviso vermelho de vazamento no dia: lista os fornos (clique vai pro forno). Fechado pelo usuario, so volta se a lista mudar
    public avisoVazamentoHoje(lista: { idx: number; rotulo: string; sala: string; n: number }[]): void {
        const chave = lista.map(f => f.rotulo + ":" + f.n).join("|");
        limpar(this.alertaVaz);
        if (!lista.length || chave === this.alertaVazFechado) { this.alertaVaz.style.display = "none"; this.aviso.classList.remove("abaixo"); return; }
        const total = lista.reduce((a, f) => a + f.n, 0);
        el("span", "mf-alerta-vaz-tit", `⚠ ${total} vazamento(s) hoje em ${lista.length} forno(s):`, this.alertaVaz);
        const MAX = 8;
        for (const f of lista.slice(0, MAX)) {
            const b = el("button", "mf-alerta-vaz-forno", `${f.rotulo}${f.sala ? " · " + f.sala : ""}${f.n > 1 ? " (" + f.n + ")" : ""}`, this.alertaVaz);
            b.title = "Ir pro forno " + f.rotulo;
            b.addEventListener("click", ev => { ev.stopPropagation(); this.ev.forno(f.idx); });
        }
        if (lista.length > MAX) el("span", "mf-alerta-vaz-mais", `+${lista.length - MAX}`, this.alertaVaz);
        const x = el("button", "mf-alerta-vaz-x", "×", this.alertaVaz);
        x.title = "Fechar aviso";
        x.addEventListener("click", ev => { ev.stopPropagation(); this.alertaVazFechado = chave; this.alertaVaz.style.display = "none"; this.aviso.classList.remove("abaixo"); this.ev.redesenhar(); });
        this.alertaVaz.style.display = "";
        this.aviso.classList.add("abaixo");
    }

    // aviso fixo (ex.: fornos fora do layout). Fechado pelo usuario, so volta se o texto mudar
    public avisoFixo(txt: string | null): void {
        const t = txt ? `${txt}  ✕` : "";
        this.aviso.textContent = t;
        this.aviso.style.display = t && t !== this.avisoFechado ? "" : "none";
    }

    public estado(modo: ModoId, topo: boolean, migalha: { planta: boolean; sala: string; forno: string }): void {
        this.selModo.value = modo;
        this.btn3d.classList.toggle("ativo", !topo);
        this.btnTopo.classList.toggle("ativo", topo);
        limpar(this.migalha);
        this.btnVoltar.style.display = migalha.sala || migalha.forno ? "" : "none";
        const a = el("span", "mf-mig-link", "Planta", this.migalha);
        a.addEventListener("click", () => this.ev.breadcrumb("planta"));
        if (migalha.sala) {
            el("span", "mf-mig-sep", "›", this.migalha);
            const s = el("span", migalha.forno ? "mf-mig-link" : "mf-mig-atual", migalha.sala, this.migalha);
            if (migalha.forno) s.addEventListener("click", () => this.ev.breadcrumb("sala"));
        }
        if (migalha.forno) {
            el("span", "mf-mig-sep", "›", this.migalha);
            el("span", "mf-mig-atual", migalha.forno, this.migalha);
        }
    }

    public chipsSala(salas: { nome: string; alerta: number; total: number; ativo: boolean }[], textoAlerta: string): void {
        limpar(this.chips);
        for (const s of salas) {
            const c = el("button", "mf-chip" + (s.ativo ? " ativo" : ""), undefined, this.chips);
            el("span", "mf-chip-nome", s.nome, c);
            if (s.alerta > 0) {
                const b = el("span", "mf-chip-badge", String(s.alerta), c);
                b.title = `${s.alerta} ${textoAlerta}`;
            }
            c.title = `${s.nome} · ${s.total} fornos no mapa`;
            c.addEventListener("click", () => this.ev.sala(s.nome));
        }
    }

    public mostrarPaineis(cfg: { minimapa: boolean; faixa: boolean; painel: boolean }, temFaixa: boolean): void {
        this.miniWrap.style.display = cfg.minimapa ? "" : "none";
        this.painel.style.display = cfg.painel ? "" : "none";
        this.faixaWrap.style.display = cfg.faixa && temFaixa ? "" : "none";
        this.raiz.classList.toggle("com-faixa", cfg.faixa && temFaixa);
    }

    // ---------- legenda ----------
    public desenharLegenda(modo: ModoDef, cfg: ConfigAnalise, periodo: string, contagem: Map<string, number>): void {
        limpar(this.legenda);
        el("div", "mf-leg-tit", modo.nome, this.legenda);
        el("div", "mf-leg-desc", modo.descricao(cfg, periodo), this.legenda);
        for (const c of modo.classes(cfg)) {
            const n = contagem.get(c.id) || 0;
            const l = el("div", "mf-leg-linha" + (n === 0 ? " zero" : ""), undefined, this.legenda);
            const sw = el("span", "mf-leg-cor", undefined, l);
            sw.style.background = c.cor;
            el("span", "mf-leg-rot", c.rotulo, l);
            el("b", "mf-leg-n", String(n), l);
        }
    }

    // ---------- painel direito ----------
    private cabecalho(tit: string, sub: string, fechar: boolean): HTMLDivElement {
        const h = el("div", "mf-card-cab", undefined, this.painel);
        const t = el("div", "mf-card-tits", undefined, h);
        el("div", "mf-card-tit", tit, t);
        if (sub) el("div", "mf-card-sub", sub, t);
        if (fechar) {
            const x = el("button", "mf-x", "✕", h);
            x.title = "Limpar seleção";
            x.addEventListener("click", () => this.ev.fechar());
        }
        return h;
    }

    public painelResumo(titulo: string, sub: string, linhas: { rot: string; val: string; cor?: string }[],
        lista: { tit: string; itens: { i: number; num: string; sala: string; val: string; cor: string }[] },
        grupos: Agrupamento[] | null, fornos: Forno[], vazioTxt: string): void {
        limpar(this.painel);
        this.trocarAssunto("resumo:" + titulo);
        this.cabecalho(titulo, sub, false);
        if (linhas.length) {
            const g = el("div", "mf-kpis", undefined, this.painel);
            for (const l of linhas) {
                const k = el("div", "mf-kpi", undefined, g);
                const v = el("div", "mf-kpi-v", l.val, k);
                if (l.cor) v.style.color = l.cor;
                el("div", "mf-kpi-r", l.rot, k);
            }
        }
        el("div", "mf-sec", lista.tit, this.painel);
        const ul = el("div", "mf-lista", undefined, this.painel);
        if (grupos) {
            if (!grupos.length) el("div", "mf-vazio", vazioTxt, ul);
            for (const g of grupos.slice(0, 30)) {
                const it = el("button", "mf-item", undefined, ul);
                const dot = el("span", "mf-dot", undefined, it);
                dot.style.background = g.fornos.length >= 4 ? "#C92A2A" : "#FF922B";
                const tx = el("span", "mf-item-tx", undefined, it);
                el("b", undefined, `${g.predio} · ${g.menor}–${g.maior}`, tx);
                el("span", "mf-item-sub", `${g.fornos.length} fornos · máx ${g.tempMax === null ? "—" : fmt(g.tempMax) + " °C"} · ${fmt(g.vaz)} vaz.`, tx);
                it.title = "Selecionar o agrupamento (filtra a página)";
                it.addEventListener("click", () => this.ev.agrupamento(g.id));
            }
        } else {
            if (!lista.itens.length) el("div", "mf-vazio", vazioTxt, ul);
            for (const r of lista.itens) {
                const it = el("button", "mf-item", undefined, ul);
                const dot = el("span", "mf-dot", undefined, it);
                dot.style.background = r.cor;
                const tx = el("span", "mf-item-tx", undefined, it);
                el("b", undefined, `Forno ${r.num}`, tx);
                el("span", "mf-item-sub", `${r.sala} · ${r.val}`, tx);
                it.addEventListener("click", () => this.ev.forno(r.i));
            }
        }
    }

    public painelForno(f: Forno, classe: Classe, modo: ModoDef, cfg: ConfigAnalise, periodo: string,
        zonasOrdem: string[], fornos: Forno[], corDe: (i: number) => string, multi: Forno[]): void {
        limpar(this.painel);
        this.trocarAssunto("forno:" + multi.map(g => g.idx).join(","));
        if (multi.length > 1) {
            this.cabecalho(`${multi.length} fornos selecionados`, "A página está filtrada nesses fornos", true);
            const ul = el("div", "mf-lista", undefined, this.painel);
            for (const g of multi.slice(0, 60)) {
                const it = el("button", "mf-item", undefined, ul);
                const dot = el("span", "mf-dot", undefined, it);
                dot.style.background = corDe(g.idx);
                const tx = el("span", "mf-item-tx", undefined, it);
                el("b", undefined, `Forno ${g.rotulo}`, tx);
                el("span", "mf-item-sub", `${g.sala} · ${modo.valorTexto(g)}`, tx);
                it.addEventListener("click", () => this.ev.forno(g.idx));
            }
            return;
        }
        const tipo = f.tipo === "pf" ? "Tipo B" : "Tipo A";
        this.cabecalho(`Forno ${f.rotulo}`, `${f.sala}${f.pos && f.pos.predio.predio ? " " + f.pos.predio.predio : ""} · ${tipo}`, true);

        const dest = el("div", "mf-dest", undefined, this.painel);
        const chip = el("span", "mf-dest-chip", undefined, dest);
        chip.style.background = classe.cor;
        const dv = el("div", "mf-dest-tx", undefined, dest);
        el("div", "mf-dest-v", f.temp === null ? "Sem medição" : `${fmt(f.temp)} °C`, dv);
        el("div", "mf-dest-r", `Temperatura máx.${periodo ? " · " + periodo : ""}`, dv);
        if (f.zona) el("div", "mf-dest-z", f.zona, dv);

        const grid = el("div", "mf-grid", undefined, this.painel);
        const linha = (r: string, v: string, destaque = false) => {
            el("div", "mf-g-r", r, grid);
            el("div", "mf-g-v" + (destaque ? " forte" : ""), v, grid);
        };
        linha(`Medições ≥ ${fmt(cfg.lim250)} °C`, fmt(f.rec ?? 0), (f.rec ?? 0) > 0);
        linha("Tendência (2ª − 1ª metade)", f.tend === null ? "—" : `${f.tend > 0 ? "+" : ""}${fmt(f.tend)} °C`, f.tend !== null && f.tend >= cfg.tendNeutra);
        linha(`Vazamentos${periodo ? " · " + periodo : ""}`, fmt(f.vaz ?? 0), (f.vaz ?? 0) > 0);
        linha("Último vazamento", f.ultVaz || "—");
        if ((f.vazHoje ?? 0) > 0) linha("Vazamentos hoje", String(f.vazHoje));
        linha("Status atual", f.status || "—", /n[aã]o remendado/i.test(f.status || ""));
        linha("Vaz. desde partida/anel", f.vazPartida === null ? "—" : fmt(f.vazPartida));
        linha("Situação", f.situacao === "Lig" ? "Ligado" : f.situacao === "Desl" ? "Desligado" : (f.situacao || "—"));
        for (const x of f.extras) linha(x.nome, x.valor);

        if (f.zonas && zonasOrdem.length) {
            el("div", "mf-sec", "Mapa térmico da carcaça (máx. no período)", this.painel);
            const cv = el("canvas", "mf-termico", undefined, this.painel);
            this.desenharTermico(cv, f, zonasOrdem, cfg);
        }

        if (f.vizinhos.length) {
            el("div", "mf-sec", `Vizinhos até ${fmt(cfg.raio)} m`, this.painel);
            const vz = el("div", "mf-viz", undefined, this.painel);
            for (const j of f.vizinhos.slice(0, 12)) {
                const g = fornos[j];
                const b = el("button", "mf-viz-chip", undefined, vz);
                const d = el("span", "mf-dot", undefined, b);
                d.style.background = corDe(j);
                el("span", undefined, `${g.rotulo} · ${modo.valorTexto(g)}`, b);
                b.addEventListener("click", () => this.ev.forno(j));
            }
        }

        // detalhe do forno: abre o menu do Power BI (Detalhar -> tela oculta "Forno em detalhe"). As telas normais
        // nao recebem mais drill, so essa tela feita pra isso
        const acoes = el("div", "mf-acoes", undefined, this.painel);
        const abrir = el("button", "mf-btn mf-btn-azul mf-btn-grande", "Detalhe do forno ▸", acoes);
        abrir.title = "Abre o menu do Power BI: Detalhar → Forno em detalhe";
        abrir.addEventListener("click", e => {
            const r = abrir.getBoundingClientRect();
            this.ev.abrirMenu(f.idx, r.left + 8, r.bottom - 4);
            e.stopPropagation();
        });
        const centro = el("button", "mf-btn", "Centralizar", acoes);
        centro.addEventListener("click", () => this.ev.centralizar(f.idx));
    }

    private desenharTermico(cv: HTMLCanvasElement, f: Forno, ordem: string[], cfg: ConfigAnalise): void {
        const W = 236, H = 132, dpr = Math.min(window.devicePixelRatio || 1, 2);
        cv.width = W * dpr; cv.height = H * dpr;
        cv.style.width = W + "px"; cv.style.height = H + "px";
        const ctx = cv.getContext("2d");
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, W, H);
        const val = new Map<string, number | null>();
        ordem.forEach((z, k) => val.set(z.toLowerCase(), f.zonas[k] ?? null));
        const cab = 26, lat = 22;
        const x0 = cab + 4, x1 = W - cab - 4, y0 = lat + 4, y1 = H - lat - 4;
        ctx.fillStyle = "#f1f3f6";
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        ctx.fillStyle = "#8a90a6";
        ctx.font = "600 8px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        ctx.fillText("▲ LADO INT", W / 2, y0 + 11);
        ctx.fillText("CARCAÇA", W / 2, (y0 + y1) / 2 + 3);
        ctx.fillText("▼ LADO EXT", W / 2, y1 - 4);
        const cel = (x: number, y: number, w: number, h: number, nome: string) => {
            const v = val.has(nome.toLowerCase()) ? val.get(nome.toLowerCase()) : null;
            const fundo = corZona(v, cfg);
            ctx.fillStyle = fundo;
            ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
            ctx.fillStyle = v === null ? "#8a90a6" : textoSobre(fundo);
            ctx.font = "700 9px Segoe UI, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(v === null ? "–" : fmt(v), x + w / 2, y + h / 2 + 0.5);
        };
        const lw = (x1 - x0) / 6;
        for (let k = 1; k <= 6; k++) {
            cel(x0 + (k - 1) * lw, 2, lw, lat, "Int" + k);
            cel(x0 + (k - 1) * lw, H - lat - 2, lw, lat, "Ext" + k);
        }
        const nomesCab = (l: string) => [`Cab${l}Int1`, `Cab${l}Int2`, `Cab${l}1`, `Cab${l}2`, `Cab${l}3`, `Cab${l}Ext2`, `Cab${l}Ext1`];
        const ch = (H - 4) / 7;
        nomesCab("A").forEach((n, k) => cel(2, 2 + k * ch, cab, ch, n));
        nomesCab("B").forEach((n, k) => cel(W - cab - 2, 2 + k * ch, cab, ch, n));
        ctx.fillStyle = "#5f6680";
        ctx.font = "600 8px Segoe UI, sans-serif";
        ctx.fillText("A", cab + 12, H / 2);
        ctx.fillText("B", W - cab - 12, H / 2);
    }

    // ---------- minimapa ----------
    public desenharMinimapa(planta: Planta, fornos: Forno[], cores: string[], pegada: { x: number; y: number }[], alvo: { x: number; y: number }, lim: Limites, foco: Set<number>): void {
        if (this.miniWrap.style.display === "none") return;
        const W = this.miniWrap.clientWidth || 170, H = this.miniWrap.clientHeight || 130;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (this.mini.width !== W * dpr || this.mini.height !== H * dpr) {
            this.mini.width = W * dpr; this.mini.height = H * dpr;
            this.mini.style.width = W + "px"; this.mini.style.height = H + "px";
        }
        const ctx = this.mini.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = "rgba(233,240,228,0.95)";
        ctx.fillRect(0, 0, W, H);
        // planta mais alta que larga: gira 90 graus no sentido horario (norte fica pra direita, sem espelhar)
        const girar = (lim.maxY - lim.minY) > (lim.maxX - lim.minX) * 1.15 && W > H;
        const lx = girar ? lim.maxY - lim.minY : lim.maxX - lim.minX;
        const ly = girar ? lim.maxX - lim.minX : lim.maxY - lim.minY;
        const s = Math.min((W - 12) / lx, (H - 12) / ly);
        const ox = girar ? (W - lx * s) / 2 - lim.minY * s : (W - lx * s) / 2 - lim.minX * s;
        const oy = girar ? (H - ly * s) / 2 - lim.minX * s : (H + ly * s) / 2 + lim.minY * s;
        this.miniTransform = { s, ox, oy, girar };
        const PX = (x: number, y: number) => girar ? ox + y * s : ox + x * s;
        const PY = (x: number, y: number) => girar ? oy + x * s : oy - y * s;
        for (const p of planta.predios) {
            const c = cantosPredio(p, 0);
            ctx.beginPath();
            c.forEach((q, k) => (k ? ctx.lineTo(PX(q.x, q.y), PY(q.x, q.y)) : ctx.moveTo(PX(q.x, q.y), PY(q.x, q.y))));
            ctx.closePath();
            ctx.fillStyle = p.contexto ? "#c9cfd6" : (foco.has(p.id) ? "#d0ebff" : "#e9ecef");
            ctx.fill();
            ctx.strokeStyle = foco.has(p.id) ? "#1c7ed6" : "#adb5bd";
            ctx.lineWidth = foco.has(p.id) ? 1.4 : 0.6;
            ctx.stroke();
        }
        const r = Math.max(0.8, Math.min(2.2, 4.5 * s));
        fornos.forEach((f, i) => {
            if (!f.pos) return;
            ctx.fillStyle = cores[i];
            ctx.fillRect(PX(f.pos.x, f.pos.y) - r / 2, PY(f.pos.x, f.pos.y) - r / 2, r, r);
        });
        if (pegada.length === 4) {
            ctx.beginPath();
            pegada.forEach((q, k) => (k ? ctx.lineTo(PX(q.x, q.y), PY(q.x, q.y)) : ctx.moveTo(PX(q.x, q.y), PY(q.x, q.y))));
            ctx.closePath();
            ctx.fillStyle = "rgba(28,126,214,0.10)";
            ctx.fill();
            ctx.strokeStyle = "rgba(28,126,214,0.85)";
            ctx.lineWidth = 1.2;
            ctx.stroke();
        }
        ctx.fillStyle = "#1c7ed6";
        ctx.beginPath(); ctx.arc(PX(alvo.x, alvo.y), PY(alvo.x, alvo.y), 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#5f6680";
        ctx.font = "700 9px Segoe UI, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(girar ? "N →" : "N ↑", 6, 12);
        // nome das salas
        ctx.font = "600 8px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = "#343a40";
        const vistos = new Set<string>();
        const usados: number[][] = [];
        for (const p of planta.predios) {
            if (p.contexto || vistos.has(p.sala)) continue;
            vistos.add(p.sala);
            const fim = cantosPredio(p, 0);
            const mx = (fim[1].x + fim[2].x) / 2, my = (fim[1].y + fim[2].y) / 2;
            const ux = PX(mx, my) - PX(p.x, p.y), uy = PY(mx, my) - PY(p.x, p.y), nn = Math.hypot(ux, uy) || 1;
            const tx = PX(mx, my) + ux / nn * 8, ty = PY(mx, my) + uy / nn * 8 + 3;
            const t = p.sala.replace("Painel-", "");
            const w = ctx.measureText(t).width;
            if (usados.some(r => tx - w / 2 < r[2] && tx + w / 2 > r[0] && ty - 8 < r[3] && ty > r[1])) continue;
            usados.push([tx - w / 2 - 1, ty - 8, tx + w / 2 + 1, ty + 1]);
            ctx.fillText(t, tx, ty);
        }
    }

    private cliqueMini(e: MouseEvent): void {
        if (!this.miniTransform) return;
        const r = this.mini.getBoundingClientRect();
        const { s, ox, oy, girar } = this.miniTransform;
        const sx = e.clientX - r.left, sy = e.clientY - r.top;
        if (girar) this.ev.minimapa((sy - oy) / s, (sx - ox) / s);
        else this.ev.minimapa((sx - ox) / s, (oy - sy) / s);
    }

    // ---------- faixa da sala ----------
    public desenharFaixa(nomeSala: string, predios: Predio[], slots: Map<number, number[][]>, cores: string[], fornos: Forno[], selecionados: Set<number>, hover: number, alvoS: { pid: number; s: number } | null): void {
        if (this.faixaWrap.style.display === "none" || !predios.length) return;
        this.faixaTitulo.textContent = `${nomeSala} · todos os fornos em fileira (início do galpão à esquerda) · clique pra ir até o forno`;
        const W = Math.max(40, this.faixaWrap.clientWidth - 16);
        const rot = 34;
        const maxN = Math.max(...predios.map(p => p.nLinha));
        const cw = (W - rot - 4) / Math.max(1, maxN);
        const dentro = cw >= 22;               // numero cabe dentro da celula
        const hLinha = predios.length > 1 ? 13 : 17;
        const hEixo = dentro ? 0 : 10;
        const bloco = hEixo + 2 * hLinha + hEixo;
        const H = predios.length * bloco + (predios.length - 1) * 5 + 2;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.faixaCv.width = W * dpr; this.faixaCv.height = H * dpr;
        this.faixaCv.style.width = W + "px"; this.faixaCv.style.height = H + "px";
        const ctx = this.faixaCv.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        this.faixaCelulas = [];
        let y = 1;
        predios.forEach(p => {
            const sl = slots.get(p.id) || [[], []];
            const yLinhas = [y + hEixo, y + hEixo + hLinha];
            const rotulos: { x: number; y: number; t: string }[] = [];
            for (let linha = 0; linha < 2; linha++) {
                const yl = yLinhas[linha];
                ctx.fillStyle = "#5f6680";
                ctx.font = "600 9px Segoe UI, sans-serif";
                ctx.textAlign = "left";
                ctx.textBaseline = "middle";
                ctx.fillText(`${p.predio ? p.predio + "·" : ""}F${linha + 1}`, 2, yl + hLinha / 2);
                for (let pos = 0; pos < p.nLinha; pos++) {
                    const i = sl[linha] ? sl[linha][pos] : -1;
                    const x = rot + pos * cw;
                    if (i === undefined || i < 0) {
                        ctx.strokeStyle = "#dee2e6";
                        ctx.lineWidth = 1;
                        ctx.strokeRect(x + 0.5, yl + 1.5, Math.max(1, cw - 1.5), hLinha - 3);
                        continue;
                    }
                    ctx.fillStyle = cores[i];
                    ctx.fillRect(x, yl + 1, Math.max(1, cw - 1), hLinha - 2);
                    this.faixaCelulas.push({ x, y: yl, w: cw, h: hLinha, i });
                    if (dentro) rotulos.push({ x: x + cw / 2, y: yl + hLinha / 2 + 0.5, t: fornos[i].rotulo });
                    else if (pos % 10 === 0 || pos === p.nLinha - 1) rotulos.push({ x: x + cw / 2, y: linha === 0 ? y + hEixo / 2 : yLinhas[1] + hLinha + hEixo / 2, t: fornos[i].rotulo });
                }
            }
            // selecao e hover por cima das celulas
            for (const c of this.faixaCelulas) {
                if (c.y !== yLinhas[0] && c.y !== yLinhas[1]) continue;
                if (selecionados.has(c.i) || hover === c.i) {
                    ctx.strokeStyle = selecionados.has(c.i) ? "#1c7ed6" : "#11163d";
                    ctx.lineWidth = 2;
                    ctx.strokeRect(c.x - 0.5, c.y, Math.max(2, c.w), c.h);
                }
            }
            ctx.font = "600 8px Segoe UI, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            for (const r of rotulos) {
                ctx.fillStyle = dentro ? "rgba(17,22,61,0.78)" : "#5f6680";
                ctx.fillText(r.t, Math.min(W - 10, Math.max(rot + 8, r.x)), r.y);
            }
            if (alvoS && alvoS.pid === p.id) {
                const xs = rot + posDeS(p, alvoS.s) * cw + cw / 2;
                ctx.strokeStyle = "rgba(28,126,214,0.9)";
                ctx.lineWidth = 2;
                ctx.beginPath(); ctx.moveTo(xs, yLinhas[0] - 1); ctx.lineTo(xs, yLinhas[1] + hLinha + 1); ctx.stroke();
            }
            y += bloco + 5;
        });
    }

    public alturaFaixa(): number { return this.faixaWrap.style.display === "none" ? 0 : this.faixaWrap.offsetHeight; }
    public larguraPainel(): number { return this.painel.style.display === "none" ? 0 : this.painel.offsetWidth; }

    private celulaEm(e: MouseEvent): number {
        const r = this.faixaCv.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        for (const c of this.faixaCelulas) {
            if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) return c.i;
        }
        return -1;
    }

    // retangulos dos paineis visiveis (coordenadas do visual) pra overlay nao desenhar por baixo
    public retangulos(): { x0: number; y0: number; x1: number; y1: number }[] {
        const r0 = this.raiz.getBoundingClientRect();
        const out: { x0: number; y0: number; x1: number; y1: number }[] = [];
        for (const e of [this.barra, this.chips, this.painel, this.legenda, this.miniWrap, this.faixaWrap, this.aviso, this.alertaVaz]) {
            if (!e || e.style.display === "none" || !e.offsetWidth) continue;
            const r = e.getBoundingClientRect();
            if (e === this.chips) {
                // chips: so a area dos botoes
                for (const c of Array.from(e.children)) { const q = (c as HTMLElement).getBoundingClientRect(); out.push({ x0: q.left - r0.left, y0: q.top - r0.top, x1: q.right - r0.left, y1: q.bottom - r0.top }); }
                continue;
            }
            out.push({ x0: r.left - r0.left, y0: r.top - r0.top, x1: r.right - r0.left, y1: r.bottom - r0.top });
        }
        return out;
    }

    public focarBusca(): void { this.busca.focus(); }
    public valorBusca(v: string): void { this.busca.value = v; }
}

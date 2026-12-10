"use strict";

// Mapa Salas Fornos - custom visual Power BI
// Planta da fabrica em 3D (terreno, floresta, galpoes). Clique no galpao = raio X da sala.
// Clique no forno = seleciona (filtra a pagina), abre o cartao com mapa termico e vizinhos.
// Botao direito / "Abrir em outra tela" = menu do Power BI com Detalhar (drillthrough).

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import ITooltipService = powerbi.extensibility.ITooltipService;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;
import DataView = powerbi.DataView;
import PrimitiveValue = powerbi.PrimitiveValue;

import { VisualFormattingSettingsModel } from "./settings";
import { Planta, Posicao, lerPlanta, posicionar, plantaPorPosicao, pontoPredio, Predio, TipoForno, sForno } from "./layout";
import { Forno, ModoId, ModoDef, modoPorId, ConfigAnalise, calcularVizinhanca, Agrupamento, fmt, corZona, textoSobre, Classe } from "./analise";
import { Cena } from "./cena";
import { UI } from "./ui";

interface Dados {
    fornos: Forno[];
    planta: Planta | null;
    ids: ISelectionId[];
    foraLayout: number;
    temHighlight: boolean;
    chave: string;
}

const numero = (v: PrimitiveValue): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : Number(v);
    return isFinite(n) ? n : null;
};
const texto = (v: PrimitiveValue): string => (v === null || v === undefined ? "" : String(v));

export class Visual implements IVisual {
    private host: IVisualHost;
    private events: IVisualEventService;
    private selectionManager: ISelectionManager;
    private tooltipService: ITooltipService;
    private fmtService = new FormattingSettingsService();
    private cfgFmt: VisualFormattingSettingsModel;

    private raiz: HTMLElement;
    private palco: HTMLDivElement;
    private overlay: HTMLCanvasElement;
    private cena: Cena | null = null;
    private ui: UI;

    private dados: Dados | null = null;
    private chaveCena = "";
    private modo: ModoId = "temp";
    private modoDoFormato = "";
    private topo = false;
    private salaFoco: string | null = null;
    private predioFoco: number | null = null;   // clique num galpao abre so ele (ex.: S06 B); chip da sala abre a sala inteira
    private rotulos = true;   // abre com rotulos; o botao Rotulos desliga pra ver o mapa limpo
    private res = 1;                       // pixels do canvas por px CSS (dpr x zoom do relatorio)
    private timerRes = 0;
    private selecionados: number[] = [];
    private grupos: Agrupamento[] = [];
    private cores: string[] = [];
    private classes: Classe[] = [];
    private hover = -1;
    private iniciou = false;
    private overlayPendente = false;
    private largura = 0;
    private altura = 0;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = options.host.eventService;
        this.selectionManager = options.host.createSelectionManager();
        this.tooltipService = options.host.tooltipService;
        this.raiz = options.element;
        this.raiz.classList.add("mf-raiz");

        this.palco = document.createElement("div");
        this.palco.className = "mf-palco";
        this.raiz.appendChild(this.palco);

        try {
            this.cena = new Cena(this.palco, {
                renderizou: () => this.agendarOverlay(),
                passouForno: (i, e) => this.aoPassarForno(i, e),
                passouPredio: (pid, e) => this.aoPassarPredio(pid, e),
                clicouForno: (i, e) => this.selecionarForno(i, e.ctrlKey || e.metaKey, true),
                clicouPredio: pid => this.focarPredio(pid),
                clicouVazio: () => this.limparSelecao(),
                duploForno: i => this.cena.vistaForno(i),
                menu: (i, e) => this.abrirMenu(i, e.clientX, e.clientY),
                camera: () => this.agendarOverlay()
            });
        } catch {
            this.cena = null;
        }
        this.overlay = document.createElement("canvas");
        this.overlay.className = "mf-overlay";
        this.palco.appendChild(this.overlay);

        this.ui = new UI(this.raiz, {
            modo: id => { this.modo = id; this.recalcular(); },
            buscar: txt => this.buscar(txt),
            planta: () => this.irPlanta(),
            topo: on => { this.topo = on; if (this.cena) this.cena.definirTopo(on); this.atualizarUI(); },
            sala: nome => this.focarSala(nome, true),
            forno: i => this.selecionarForno(i, false, true),
            agrupamento: id => this.selecionarAgrupamento(id),
            fechar: () => this.limparSelecao(),
            abrirMenu: (i, x, y) => this.abrirMenu(i, x, y),
            centralizar: i => { if (this.cena) this.cena.vistaForno(i); },
            minimapa: (x, y) => this.cliqueMinimapa(x, y),
            faixa: i => this.selecionarForno(i, false, true),
            faixaHover: (i, e) => this.aoPassarForno(i, e as PointerEvent, true),
            voltar: () => this.voltar(),
            breadcrumb: nivel => (nivel === "planta" ? this.irPlanta() : this.focarSala(this.salaFoco, true)),
            redesenhar: () => this.agendarOverlay(),
            rotulos: on => { this.rotulos = on; this.agendarOverlay(); }
        });

        if (!this.cena) this.ui.mensagem("WebGL indisponível neste computador/navegador — o mapa 3D não consegue desenhar aqui.");

        this.selectionManager.registerOnSelectCallback((ids: ISelectionId[]) => {
            this.sincronizarSelecao(ids || []);
            this.atualizarCena();
            this.atualizarUI();
        });
        this.raiz.addEventListener("keydown", e => { if (e.key === "Escape") this.limparSelecao(); });
    }

    // ================= update =================
    public update(options: VisualUpdateOptions): void {
        this.events.renderingStarted(options);
        try {
            const dv: DataView | undefined = options.dataViews && options.dataViews[0];
            this.cfgFmt = this.fmtService.populateFormattingSettingsModel(VisualFormattingSettingsModel, dv);
            this.largura = Math.max(1, options.viewport.width);
            this.altura = Math.max(1, options.viewport.height);
            this.raiz.classList.toggle("compacto", this.largura < 760);
            if (!this.cena) { this.events.renderingFinished(options); return; }
            this.res = this.resolucao();
            this.cena.definirResolucao(this.res);
            this.cena.redimensionar(this.largura, this.altura);
            this.ajustarOverlay();
            if (!this.timerRes) this.timerRes = window.setInterval(() => this.conferirResolucao(), 1000);

            const modoFmt = String(this.cfgFmt.analiseCard.modoInicial.value.value);
            if (modoFmt !== this.modoDoFormato) { this.modoDoFormato = modoFmt; this.modo = modoFmt as ModoId; }

            const soResize = (options.type & (powerbi.VisualUpdateType.Data | powerbi.VisualUpdateType.Style)) === 0 && !!this.dados;
            if (!soResize) {
                this.dados = this.lerDados(dv);
                if (!this.dados || !this.dados.fornos.length || !this.dados.planta) {
                    this.ui.mensagem(this.mensagemVazia(dv));
                    this.events.renderingFinished(options);
                    return;
                }
                this.ui.mensagem(null);
                const ex = this.cfgFmt.exibicaoCard, fc = this.cfgFmt.fornoCard;
                const chave = this.dados.chave + `|${ex.terreno.value}|${ex.floresta.value}|${fc.corSilo.value.value}`;
                if (chave !== this.chaveCena) {
                    this.chaveCena = chave;
                    this.cena.montar(this.dados.planta, this.dados.fornos, { terreno: ex.terreno.value, floresta: ex.floresta.value, corSilo: fc.corSilo.value.value });
                    if (!this.iniciou) {
                        this.iniciou = true;
                        this.topo = String(ex.vistaInicial.value.value) === "topo";
                        if (this.topo) this.cena.definirTopo(true);
                    }
                    if (this.salaFoco && !this.dados.planta.predios.some(p => p.sala === this.salaFoco)) this.salaFoco = null;
                    const pf = this.predioFoco !== null ? this.dados.planta.predios[this.predioFoco] : null;
                    if (!pf || pf.contexto || pf.sala !== this.salaFoco) this.predioFoco = null;
                    if (this.predioFoco !== null) this.cena.vistaPredio(this.predioFoco, false);
                    else if (this.salaFoco) this.focarSala(this.salaFoco, false);
                    else this.cena.vistaPlanta(false);
                }
                this.sincronizarSelecao((this.selectionManager.getSelectionIds() as ISelectionId[]) || []);
                this.recalcular();
            } else {
                this.agendarOverlay();
            }
            this.events.renderingFinished(options);
        } catch (err) {
            console.error("Mapa Salas Fornos: erro no update", err);
            this.events.renderingFailed(options, String(err));
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.fmtService.buildFormattingModel(this.cfgFmt);
    }

    public destroy(): void {
        if (this.timerRes) window.clearInterval(this.timerRes);
        if (this.cena) this.cena.destruir();
    }

    private mensagemVazia(dv: DataView | undefined): string {
        const cat = dv && dv.categorical;
        if (!cat || !cat.categories || !cat.categories.length) return "Arraste o campo Forno (Grupos[Forno]) e as medidas do mapa pro visual.";
        const roles = (cat.values || []).map(c => Object.keys(c.source.roles || {})).flat();
        if (roles.indexOf("layout") < 0 && (roles.indexOf("posX") < 0 || roles.indexOf("posY") < 0))
            return "Falta o layout: arraste a medida [Mapa Layout JSON] em \"Layout da planta\" (ou Posição X e Y).";
        return "Nenhum forno do filtro atual está dentro do layout da planta (confira as faixas na tabela Mapa_Salas).";
    }

    // ================= dados =================
    private lerDados(dv: DataView | undefined): Dados | null {
        const cat = dv && dv.categorical;
        if (!cat || !cat.categories || !cat.categories.length) return null;
        const categoria = cat.categories[0];
        const cols = cat.values || [];
        const col = (papel: string) => cols.find(c => c.source.roles && c.source.roles[papel]);
        const cLayout = col("layout"), cSala = col("sala"), cValor = col("valor"), cZona = col("zona"), cRec = col("recorrencia"),
            cTend = col("tendencia"), cVaz = col("vazamentos"), cUlt = col("ultVaz"), cHoje = col("vazHoje"), cStatus = col("statusVaz"), cPart = col("vazPartida"),
            cSit = col("situacao"), cZonas = col("zonas"), cX = col("posX"), cY = col("posY"), cTipo = col("tipo");
        const cTips = cols.filter(c => c.source.roles && c.source.roles["tooltips"]);
        const cHl = cols.find(c => !!c.highlights);

        let txtLayout = "";
        if (cLayout) for (const v of cLayout.values) { if (v !== null && v !== undefined && String(v).length > 2) { txtLayout = String(v); break; } }
        let planta = lerPlanta(txtLayout);

        const fornos: Forno[] = [];
        const ids: ISelectionId[] = [];
        let foraLayout = 0;
        const reserva: { sala: string; x: number; y: number; tipo: TipoForno; num: number; k: number }[] = [];
        for (let k = 0; k < categoria.values.length; k++) {
            const num = numero(categoria.values[k]);
            if (num === null) continue;
            const zonasTxt = cZonas ? texto(cZonas.values[k]) : "";
            const zonas = zonasTxt ? zonasTxt.split(",").map(s => { const n = Number(s); return s.trim() === "" || !isFinite(n) ? null : n; }) : null;
            const f: Forno = {
                idx: fornos.length, num, rotulo: texto(categoria.values[k]),
                sala: cSala ? texto(cSala.values[k]) : "",
                pos: null, tipo: "sod",
                temp: cValor ? numero(cValor.values[k]) : null,
                zona: cZona ? texto(cZona.values[k]) : "",
                rec: cRec ? numero(cRec.values[k]) : null,
                tend: cTend ? numero(cTend.values[k]) : null,
                vaz: cVaz ? numero(cVaz.values[k]) : null,
                ultVaz: cUlt ? texto(cUlt.values[k]) : "",
                vazHoje: cHoje ? numero(cHoje.values[k]) : null,
                status: cStatus ? texto(cStatus.values[k]) : "",
                vazPartida: cPart ? numero(cPart.values[k]) : null,
                situacao: cSit ? texto(cSit.values[k]) : "",
                zonas: zonas && zonas.some(v => v !== null) ? zonas : null,
                extras: cTips.map(c => ({ nome: c.source.displayName, valor: typeof c.values[k] === "number" ? fmt(c.values[k] as number, 2) : texto(c.values[k]) })),
                destacado: cHl ? cHl.highlights[k] !== null && cHl.highlights[k] !== undefined : null,
                atencao: false, vizinhos: [], conc: 0, cluster: -1
            };
            if (planta) {
                let pos: Posicao | null = null;
                for (const p of planta.predios) { pos = posicionar(p, num); if (pos) break; }
                if (pos) { f.pos = pos; f.sala = pos.predio.sala; f.tipo = pos.predio.tipo; }
                else foraLayout++;
            } else if (cX && cY) {
                const x = numero(cX.values[k]), y = numero(cY.values[k]);
                if (x === null || y === null) { foraLayout++; }
                else reserva.push({ sala: f.sala, x, y, tipo: /point|feeder|\bpf\b/i.test(cTipo ? texto(cTipo.values[k]) : "") ? "pf" : "sod", num, k: fornos.length });
            }
            fornos.push(f);
            ids.push(this.host.createSelectionIdBuilder().withCategory(categoria, k).createSelectionId());
        }
        if (!planta && reserva.length) {
            const fc = this.cfgFmt.fornoCard;
            const larg = fc.usarMetros.value ? Math.max(0.5, fc.largura.value) : 0.6;
            const comp = fc.usarMetros.value ? Math.max(0.5, fc.comprimento.value) : 0.87;
            const r = plantaPorPosicao(reserva, larg, comp);
            planta = r.planta;
            for (const it of reserva) { const f = fornos[it.k]; f.pos = r.posicoes.get(it.num) || null; f.tipo = it.tipo; if (f.pos) f.sala = f.pos.predio.sala; }
        }
        const posicionados = fornos.filter(f => !!f.pos);
        const chave = txtLayout + "|" + posicionados.map(f => f.num).join(",");
        return { fornos, planta, ids, foraLayout, temHighlight: !!cHl, chave };
    }

    private configAnalise(): ConfigAnalise {
        const f = this.cfgFmt.faixasCard, a = this.cfgFmt.analiseCard;
        return {
            lim250: f.limiteAlerta.value, lim300: f.limiteCritico.value, incluir: f.incluirLimite.value,
            corNormal: f.corNormal.value.value, corAlerta: f.corAlerta.value.value, corCritico: f.corCritico.value.value, corSemDado: f.corSemDado.value.value,
            tendNeutra: Math.abs(a.tendNeutra.value), tendForte: Math.abs(a.tendForte.value),
            raio: Math.max(1, a.raio.value), minAgr: Math.max(2, Math.round(a.minAgrupamento.value))
        };
    }

    // ================= analise + cores =================
    private recalcular(): void {
        if (!this.dados || !this.cena) return;
        const cfg = this.configAnalise();
        const m = modoPorId(this.modo);
        this.grupos = calcularVizinhanca(this.dados.fornos, cfg);
        this.classes = this.dados.fornos.map(f => m.classe(f, cfg));
        this.cores = this.classes.map(c => c.cor);
        this.atualizarCena();
        this.atualizarUI();
    }

    private atualizarCena(): void {
        if (!this.dados || !this.cena) return;
        const d = this.dados;
        const apagado = d.fornos.map(f => d.temHighlight && f.destacado === false);
        const cfgA = this.configAnalise();
        const m = modoPorId(this.modo);
        this.cena.atualizarCores(this.cores, apagado, d.fornos.map(f => m.alerta(f, cfgA) || this.classes[f.idx].sev >= 3));
        const ex = this.cfgFmt.exibicaoCard;
        const raioX = new Set<number>();
        if (ex.raioXTodos.value) d.planta.predios.forEach(p => { if (!p.contexto) raioX.add(p.id); });
        else if (this.predioFoco !== null) raioX.add(this.predioFoco);
        else if (this.salaFoco) d.planta.predios.forEach(p => { if (p.sala === this.salaFoco && !p.contexto) raioX.add(p.id); });
        for (const i of this.selecionados) { const f = d.fornos[i]; if (f && f.pos) raioX.add(f.pos.predio.id); }
        this.cena.definirRaioX(raioX);
        this.cena.definirSelecao(this.selecionados);
        // zonas da carcaca do forno selecionado (so quando ha 1 selecionado e a medida de zonas veio)
        const sel = this.selecionados.length === 1 ? d.fornos[this.selecionados[0]] : null;
        if (sel && sel.zonas && d.planta.zonas.length) {
            const cfg = this.configAnalise();
            this.cena.definirZonas(sel.idx, d.planta.zonas, d.planta.zonas.map((_, k) => (sel.zonas[k] === undefined ? null : corZona(sel.zonas[k], cfg))));
        } else this.cena.definirZonas(-1, [], null);
        this.agendarOverlay();
    }

    private escopo(): Forno[] {
        if (!this.dados) return [];
        return this.dados.fornos.filter(f => f.pos && (!this.salaFoco || f.sala === this.salaFoco) && (this.predioFoco === null || f.pos.predio.id === this.predioFoco));
    }

    private atualizarUI(): void {
        if (!this.dados || !this.cena) return;
        const d = this.dados;
        const cfg = this.configAnalise();
        const m = modoPorId(this.modo);
        const periodo = d.planta.periodo;
        const ex = this.cfgFmt.exibicaoCard;

        // migalha
        const sel = this.selecionados.length ? d.fornos[this.selecionados[0]] : null;
        this.ui.estado(this.modo, this.topo, {
            planta: true,
            sala: this.salaFoco || (sel ? sel.sala : ""),
            forno: this.selecionados.length === 1 && sel ? `Forno ${sel.rotulo}` : this.selecionados.length > 1 ? `${this.selecionados.length} fornos` : ""
        });

        // atalhos de sala
        const salas: string[] = [];
        for (const p of d.planta.predios) if (!p.contexto && salas.indexOf(p.sala) < 0) salas.push(p.sala);
        salas.sort((x, y) => x.localeCompare(y, "pt-BR", { numeric: true }));   // chips em ordem: S02, S03, ...
        this.ui.chipsSala(salas.map(s => {
            const doGalpao = d.fornos.filter(f => f.pos && f.sala === s);
            return { nome: s, total: doGalpao.length, alerta: doGalpao.filter(f => m.alerta(f, cfg)).length, ativo: s === this.salaFoco };
        }), m.alertaTexto(cfg));

        // legenda (no escopo da sala em foco ou da planta)
        const esc = this.escopo();
        const cont = new Map<string, number>();
        for (const f of esc) { const c = this.classes[f.idx]; cont.set(c.id, (cont.get(c.id) || 0) + 1); }
        this.ui.desenharLegenda(m, cfg, periodo, cont);

        // painel lateral
        const multi = this.selecionados.map(i => d.fornos[i]).filter(f => !!f);
        if (multi.length) {
            const f = multi[0];
            this.ui.painelForno(f, this.classes[f.idx], m, cfg, periodo, d.planta.zonas, d.fornos, i => this.cores[i], multi);
        } else {
            const alvo = esc.filter(f => m.alerta(f, cfg)).sort((a, b) => m.metrica(b) - m.metrica(a));
            const pf = this.predioFoco !== null ? d.planta.predios[this.predioFoco] : null;
            const titulo = pf ? pf.nome : this.salaFoco ? this.salaFoco : "Planta";
            const tiposSala = this.salaFoco ? (esc.some(f => f.tipo === "pf") ? "Tipo B" : "Tipo A") : `${salas.length} salas`;
            const n250 = esc.filter(f => f.temp !== null && (cfg.incluir ? f.temp >= cfg.lim250 : f.temp > cfg.lim250)).length;
            const nVaz = esc.reduce((s, f) => s + (f.vaz ?? 0), 0);
            const kpis = [
                { rot: "fornos no mapa", val: fmt(esc.length) },
                { rot: m.alertaTexto(cfg), val: fmt(m.id === "conc" ? this.grupos.filter(g => !this.salaFoco || g.sala === this.salaFoco).length : alvo.length), cor: alvo.length ? "#C92A2A" : undefined },
                { rot: `≥ ${fmt(cfg.lim250)} °C${periodo ? " · " + periodo : ""}`, val: fmt(n250) },
                { rot: `vazamentos${periodo ? " · " + periodo : ""}`, val: fmt(nVaz) }
            ];
            if (m.id === "conc") {
                const gs = this.grupos.filter(g => !this.salaFoco || g.sala === this.salaFoco);
                this.ui.painelResumo(titulo, tiposSala, kpis, { tit: `Agrupamentos (${cfg.minAgr}+ fornos em atenção vizinhos)`, itens: [] }, gs, d.fornos,
                    "Nenhum agrupamento no período. Fornos em atenção estão isolados.");
            } else {
                this.ui.painelResumo(titulo, tiposSala, kpis, {
                    tit: `Atenção · ${m.nome.toLowerCase()}`,
                    itens: alvo.slice(0, 15).map(f => ({ i: f.idx, num: f.rotulo, sala: f.sala, val: m.valorTexto(f), cor: this.cores[f.idx] }))
                }, null, d.fornos, "Nenhum forno nessa condição no período. 👍");
            }
        }
        if (d.foraLayout > 0) this.ui.avisoFixo(`${d.foraLayout} forno(s) do cadastro fora das faixas do layout (não aparecem no mapa)`);
        else this.ui.avisoFixo(null);
        // aviso de vazamento do dia (so aparece se o campo "Vazamentos hoje" estiver no visual e tiver algum > 0)
        const hoje = d.fornos.filter(f => (f.vazHoje ?? 0) > 0).sort((x, y) => (y.vazHoje ?? 0) - (x.vazHoje ?? 0) || x.num - y.num);
        this.ui.avisoVazamentoHoje(hoje.map(f => ({ idx: f.idx, rotulo: f.rotulo, sala: f.sala, n: f.vazHoje ?? 0 })));

        const temFaixa = !!this.salaFoco || this.selecionados.length > 0;
        this.ui.mostrarPaineis({ minimapa: ex.minimapa.value && this.largura >= 560, faixa: ex.faixa.value, painel: ex.painel.value }, temFaixa);
        this.agendarOverlay();
        // a camera centraliza na area livre (sem barra, painel e faixa)
        this.cena.definirMargens({ esq: 0, dir: this.ui.larguraPainel() ? this.ui.larguraPainel() + 16 : 0, topo: 92, base: this.ui.alturaFaixa() ? this.ui.alturaFaixa() + 12 : 0 });
    }

    // ================= navegacao e selecao =================
    private sincronizarSelecao(ids: ISelectionId[]): void {
        if (!this.dados) { this.selecionados = []; return; }
        const out: number[] = [];
        for (const s of ids) {
            const k = this.dados.ids.findIndex(id => id.equals(s));
            if (k >= 0) out.push(k);
        }
        this.selecionados = out;
    }

    private selecionarForno(i: number, multi: boolean, voar: boolean): void {
        if (!this.dados || i < 0 || !this.dados.fornos[i]) return;
        const f = this.dados.fornos[i];
        if (f.pos) {
            this.salaFoco = f.sala;
            if (this.predioFoco !== null && f.pos.predio.id !== this.predioFoco) this.predioFoco = f.pos.predio.id;
        }
        const aplicar = (lista: number[]) => {
            this.selecionados = lista;
            this.atualizarCena();
            this.atualizarUI();
        };
        if (this.host.hostCapabilities.allowInteractions) {
            // o Power BI alterna: clicar de novo no forno ja selecionado desmarca
            this.selectionManager.select(this.dados.ids[i], multi).then((ids: ISelectionId[]) => {
                this.sincronizarSelecao(ids || []);
                aplicar(this.selecionados);
            });
        } else {
            aplicar(multi ? Array.from(new Set(this.selecionados.concat([i]))) : [i]);
        }
        if (voar && this.cena && f.pos && !multi) this.cena.vistaForno(i);
    }

    private selecionarAgrupamento(id: number): void {
        const g = this.grupos[id];
        if (!g || !this.dados) return;
        this.salaFoco = g.sala;
        this.predioFoco = null;
        const ids = g.fornos.map(i => this.dados.ids[i]);
        const aplicar = () => { this.selecionados = g.fornos.slice(); this.atualizarCena(); this.atualizarUI(); };
        if (this.host.hostCapabilities.allowInteractions) this.selectionManager.select(ids, false).then(() => aplicar());
        else aplicar();
        const meio = g.fornos[Math.floor(g.fornos.length / 2)];
        if (this.cena) this.cena.vistaForno(meio);
    }

    private limparSelecao(): void {
        if (!this.selecionados.length) return;
        this.selecionados = [];
        if (this.host.hostCapabilities.allowInteractions) this.selectionManager.clear();
        this.atualizarCena();
        this.atualizarUI();
    }

    private focarPredio(pid: number): void {
        if (!this.dados) return;
        const p = this.dados.planta.predios[pid];
        if (!p || p.contexto) return;
        this.salaFoco = p.sala;
        this.predioFoco = pid;
        this.atualizarCena();
        this.atualizarUI();
        if (this.cena) this.cena.vistaPredio(pid);
    }

    private focarSala(nome: string | null, voar: boolean): void {
        if (!this.dados || !nome) return;
        const pids = this.dados.planta.predios.filter(p => p.sala === nome && !p.contexto).map(p => p.id);
        if (!pids.length) return;
        this.salaFoco = nome;
        this.predioFoco = null;
        this.atualizarCena();
        this.atualizarUI();
        if (voar && this.cena) this.cena.vistaPredios(pids);
        else if (this.cena) this.cena.vistaPredios(pids, false);
    }

    // seta de voltar: com forno selecionado volta pro raio X do galpao (ou da sala) sem selecao;
    // no raio X volta pra planta
    private voltar(): void {
        if (!this.dados) return;
        if (this.selecionados.length) {
            const pf = this.predioFoco, sala = this.salaFoco;
            this.limparSelecao();
            if (!this.cena) return;
            if (pf !== null) this.cena.vistaPredio(pf);
            else if (sala) this.focarSala(sala, true);
            else this.irPlanta();
            return;
        }
        this.irPlanta();
    }

    private irPlanta(): void {
        this.salaFoco = null;
        this.predioFoco = null;
        this.atualizarCena();
        this.atualizarUI();
        if (this.cena) this.cena.vistaPlanta();
    }

    private buscar(txt: string): void {
        if (!this.dados) return;
        const n = Number(String(txt || "").replace(/\D/g, ""));
        if (!n) { this.ui.avisar("Digite o número do forno (ex.: 416)"); return; }
        const f = this.dados.fornos.find(x => x.num === n);
        if (!f) { this.ui.avisar(`Forno ${n} não está nos dados do filtro atual`); return; }
        if (!f.pos) { this.ui.avisar(`Forno ${n} está fora das faixas do layout (tabela Mapa_Salas)`); return; }
        this.selecionarForno(f.idx, false, true);
    }

    private cliqueMinimapa(x: number, y: number): void {
        if (!this.dados || !this.cena) return;
        for (const p of this.dados.planta.predios) {
            if (p.contexto) continue;
            const dx = x - p.x, dy = y - p.y;
            const s = dx * p.ux + dy * p.uy, t = dx * p.nx + dy * p.ny;
            if (s >= -8 && s <= p.comp + 8 && Math.abs(t) <= p.largura / 2 + 8) { this.focarPredio(p.id); return; }
        }
        this.cena.irParaPonto(x, y);
    }

    private abrirMenu(i: number, x: number, y: number): void {
        const id = this.dados && i >= 0 ? this.dados.ids[i] : {};
        this.selectionManager.showContextMenu(id, { x, y });
    }

    // ================= tooltip =================
    private coords(e: MouseEvent): number[] {
        const r = this.raiz.getBoundingClientRect();
        return [e.clientX - r.left, e.clientY - r.top];
    }

    private itensTooltip(f: Forno): VisualTooltipDataItem[] {
        const cfg = this.configAnalise();
        const m = modoPorId(this.modo);
        const itens: VisualTooltipDataItem[] = [
            { displayName: "Forno", value: `${f.rotulo} · ${f.sala}${f.pos && f.pos.predio.predio ? " " + f.pos.predio.predio : ""}` },
            { displayName: m.nome, value: m.valorTexto(f), color: this.cores[f.idx] }
        ];
        if (m.id !== "temp") itens.push({ displayName: "Temperatura máx.", value: f.temp === null ? "sem medição" : `${fmt(f.temp)} °C` });
        if (f.zona) itens.push({ displayName: "Zona / data da máx.", value: f.zona });
        itens.push({ displayName: `Medições ≥ ${fmt(cfg.lim250)} °C`, value: fmt(f.rec ?? 0) });
        if (f.tend !== null) itens.push({ displayName: "Tendência", value: `${f.tend > 0 ? "+" : ""}${fmt(f.tend)} °C` });
        itens.push({ displayName: "Vazamentos no período", value: fmt(f.vaz ?? 0) });
        if (f.ultVaz) itens.push({ displayName: "Último vazamento", value: f.ultVaz });
        if (f.status) itens.push({ displayName: "Status atual", value: f.status });
        if (f.situacao) itens.push({ displayName: "Situação", value: f.situacao === "Lig" ? "Ligado" : f.situacao === "Desl" ? "Desligado" : f.situacao });
        for (const x of f.extras) itens.push({ displayName: x.nome, value: x.valor });
        return itens;
    }

    private aoPassarForno(i: number, e: PointerEvent | null, daFaixa = false): void {
        if (i !== this.hover) {
            this.hover = i;
            if (daFaixa && this.cena) this.cena.definirHover(i);
            this.agendarOverlay();
        }
        if (!e) { this.tooltipService.hide({ immediately: true, isTouchEvent: false }); return; }
        if (i >= 0 && this.dados) {
            const f = this.dados.fornos[i];
            this.tooltipService.show({ coordinates: this.coords(e), isTouchEvent: e.pointerType === "touch", dataItems: this.itensTooltip(f), identities: [this.dados.ids[i]] });
        } else this.tooltipService.hide({ immediately: true, isTouchEvent: false });
    }

    private aoPassarPredio(pid: number, e: PointerEvent): void {
        if (!this.dados || !e) return;
        if (pid < 0) { this.tooltipService.hide({ immediately: true, isTouchEvent: false }); return; }
        const p = this.dados.planta.predios[pid];
        const cfg = this.configAnalise();
        const m = modoPorId(this.modo);
        const doGalpao = this.dados.fornos.filter(f => f.pos && f.pos.predio.id === pid);
        this.tooltipService.show({
            coordinates: this.coords(e), isTouchEvent: false, identities: [],
            dataItems: [
                { displayName: "Galpão", value: `${p.nome} · ${p.tipo === "pf" ? "Tipo B" : "Tipo A"}` },
                { displayName: "Fornos no mapa", value: fmt(doGalpao.length) },
                { displayName: m.nome, value: `${doGalpao.filter(f => m.alerta(f, cfg)).length} ${m.alertaTexto(cfg)}` },
                { displayName: "Clique", value: "abre o galpão em raio X" }
            ]
        });
    }

    // ================= resolucao =================
    // o Power BI escala a pagina com CSS (zoom "Ajustar a pagina", 123% etc.) sem mudar o viewport do visual;
    // sem compensar, o canvas e desenhado no tamanho original e esticado (fica borrado). Aqui mede a escala real.
    private resolucao(): number {
        // dentro do iframe do visual nem sempre da pra medir o zoom da pagina, entao a opcao "Nitidez" renderiza acima da tela
        const dpr = window.devicePixelRatio || 1;
        const w = this.raiz.offsetWidth, rw = this.raiz.getBoundingClientRect().width;
        const escala = w > 0 && rw > 0 ? Math.max(1, Math.min(2.5, rw / w)) : 1;
        const nit = this.cfgFmt ? String(this.cfgFmt.exibicaoCard.nitidez.value.value) : "alta";
        const extra = nit === "normal" ? 1 : nit === "maxima" ? 2 : 1.5;
        const teto = nit === "maxima" ? 3 : 2.5;
        return Math.round(Math.min(teto, dpr * Math.max(escala, extra)) * 100) / 100;
    }

    private conferirResolucao(): void {
        if (!this.cena) return;
        const r = this.resolucao();
        if (Math.abs(r - this.res) < 0.05) return;
        this.res = r;
        this.cena.definirResolucao(r);
        this.ajustarOverlay();
        this.agendarOverlay();
    }

    // ================= overlay 2D (rotulos, numeros, pinos) =================
    private ajustarOverlay(): void {
        const dpr = this.res;
        this.overlay.width = Math.round(this.largura * dpr);
        this.overlay.height = Math.round(this.altura * dpr);
        this.overlay.style.width = this.largura + "px";
        this.overlay.style.height = this.altura + "px";
    }

    private agendarOverlay(): void {
        if (this.overlayPendente) return;
        this.overlayPendente = true;
        requestAnimationFrame(() => { this.overlayPendente = false; this.desenharOverlay(); });
    }

    private desenharOverlay(): void {
        const ctx = this.overlay.getContext("2d");
        const dpr = this.res;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, this.largura, this.altura);
        if (!this.dados || !this.cena || !this.dados.planta) return;
        const d = this.dados, cena = this.cena;
        const cfg = this.configAnalise();
        const m = modoPorId(this.modo);
        // rotulos nao vao pra baixo dos paineis
        const ocupados: { x0: number; y0: number; x1: number; y1: number }[] = this.ui.retangulos();
        const livre = (x0: number, y0: number, x1: number, y1: number) => {
            if (ocupados.some(o => x0 < o.x1 && x1 > o.x0 && y0 < o.y1 && y1 > o.y0)) return false;
            ocupados.push({ x0, y0, x1, y1 });
            return true;
        };
        const pill = (x: number, y: number, txt: string, fundo: string, cor: string, fonte: string, seta: boolean, forcar = false): boolean => {
            ctx.font = fonte;
            const w = ctx.measureText(txt).width + 12, h = 18;
            const x0 = x - w / 2, y0 = y - h - (seta ? 6 : 0);
            if (!forcar && !livre(x0, y0, x0 + w, y0 + h)) return false;
            if (forcar) ocupados.push({ x0, y0, x1: x0 + w, y1: y0 + h });
            ctx.fillStyle = fundo;
            ctx.beginPath();
            const r = 9;
            ctx.moveTo(x0 + r, y0); ctx.lineTo(x0 + w - r, y0); ctx.arc(x0 + w - r, y0 + r, r, -Math.PI / 2, Math.PI / 2);
            ctx.lineTo(x0 + r, y0 + h); ctx.arc(x0 + r, y0 + r, r, Math.PI / 2, -Math.PI / 2);
            ctx.fill();
            if (seta) { ctx.beginPath(); ctx.moveTo(x - 5, y0 + h); ctx.lineTo(x + 5, y0 + h); ctx.lineTo(x, y); ctx.fill(); }
            ctx.fillStyle = cor;
            ctx.textAlign = "center"; ctx.textBaseline = "middle";
            ctx.fillText(txt, x, y0 + h / 2 + 0.5);
            return true;
        };
        const W = this.largura, H = this.altura;
        const naTela = (q: { x: number; y: number; ok: boolean }) => q.ok && q.x > -40 && q.x < W + 40 && q.y > -20 && q.y < H + 40;

        // 1) pinos dos selecionados (sempre)
        const selSet = new Set(this.selecionados);
        for (const i of this.selecionados) {
            const f = d.fornos[i];
            const v = cena.centroForno(i);
            if (!f || !v) continue;
            const q = cena.projetar(v.clone().setY(v.y + 2));
            if (!naTela(q)) continue;
            pill(q.x, q.y, `${f.rotulo} · ${m.valorTexto(f)}`, "#1c7ed6", "#ffffff", "700 11px Segoe UI, sans-serif", true, true);
        }

        // 2) valores das zonas do forno selecionado (de perto)
        const sel = this.selecionados.length === 1 ? d.fornos[this.selecionados[0]] : null;
        if (sel && sel.zonas && d.planta.zonas.length && cena.distanciaAlvo() < 75) {
            d.planta.zonas.forEach((nome, k) => {
                const v = sel.zonas[k];
                if (v === null || v === undefined) return;
                const pz = cena.posicaoZona(sel.idx, nome);
                if (!pz) return;
                const q = cena.projetar(pz);
                if (!naTela(q)) return;
                const fundo = corZona(v, cfg);
                pill(q.x, q.y + 9, fmt(v), fundo, textoSobre(fundo), "700 10px Segoe UI, sans-serif", false);
            });
        }

        // rotulos (numeros, destaques e nomes) podem ser escondidos pelo botao "Rótulos" pra ver o mapa limpo
        if (this.rotulos) {
            // 3) numeros dos fornos nos galpoes em raio X (quando cabe)
            const numerosEm = new Set<number>();
            for (const p of d.planta.predios) {
                if (p.contexto || !cena.predioVisivelRaioX(p.id)) continue;
                const a = pontoPredio(p, p.margem + p.fornoComp / 2, p.corredor / 2 + p.fornoLarg / 2);
                const b = pontoPredio(p, sForno(p, 1), p.corredor / 2 + p.fornoLarg / 2);
                const qa = cena.projetar(cena.mundo(a.x, a.y, 4)), qb = cena.projetar(cena.mundo(b.x, b.y, 4));
                const esp = Math.hypot(qa.x - qb.x, qa.y - qb.y);
                if (esp < 22) continue;
                numerosEm.add(p.id);
                ctx.font = "700 10px Segoe UI, sans-serif";
                for (const f of d.fornos) {
                    if (!f.pos || f.pos.predio !== p || selSet.has(f.idx)) continue;
                    const v = cena.centroForno(f.idx);
                    const q = cena.projetar(v);
                    if (!naTela(q)) continue;
                    const txt = f.rotulo;
                    const w = ctx.measureText(txt).width + 8;
                    if (!livre(q.x - w / 2, q.y - 16, q.x + w / 2, q.y - 2)) continue;
                    ctx.fillStyle = "rgba(255,255,255,0.88)";
                    ctx.fillRect(q.x - w / 2, q.y - 16, w, 14);
                    ctx.fillStyle = this.hover === f.idx ? "#1c7ed6" : "#11163d";
                    ctx.textAlign = "center"; ctx.textBaseline = "middle";
                    ctx.fillText(txt, q.x, q.y - 9);
                }
            }

            // 4) destaques: piores fornos do modo (fora dos galpoes onde ja tem numero)
            const nPinsCfg = Math.max(0, Math.round(this.cfgFmt.analiseCard.pins.value));
            const nPins = cena.distanciaAlvo() > 1200 && !this.salaFoco ? Math.min(nPinsCfg, 6) : nPinsCfg;
            if (nPins > 0) {
                const piores = d.fornos.filter(f => f.pos && m.alerta(f, cfg) && !selSet.has(f.idx) && !numerosEm.has(f.pos.predio.id) && (!this.salaFoco || f.sala === this.salaFoco))
                    .sort((a, b) => m.metrica(b) - m.metrica(a)).slice(0, nPins);
                for (const f of piores) {
                    const v = cena.centroForno(f.idx);
                    if (!v) continue;
                    const p = f.pos.predio;
                    const h = cena.predioVisivelRaioX(p.id) ? v.y : cena.alturaTopoPredio(p.id);
                    const q = cena.projetar(cena.mundo(f.pos.x, f.pos.y, h + 2));
                    if (!naTela(q)) continue;
                    pill(q.x, q.y, `${f.rotulo} · ${m.valorTexto(f)}`, this.cores[f.idx], "#ffffff", "700 10px Segoe UI, sans-serif", true);
                }
            }

            // 5) nome dos galpoes e contexto (contexto com o mesmo nome e vizinho = 1 etiqueta so, no meio do grupo)
            const gruposCtx: { nome: string; xs: number[]; ys: number[]; alt: number }[] = [];
            for (const p of d.planta.predios) {
                if (!p.contexto) continue;
                const c = pontoPredio(p, p.comp / 2, 0);
                const alt = cena.alturaTopoPredio(p.id) + 3;
                const gr = gruposCtx.find(g => g.nome === p.nome && Math.hypot(g.xs[0] - c.x, g.ys[0] - c.y) < 120);
                if (gr) { gr.xs.push(c.x); gr.ys.push(c.y); gr.alt = Math.max(gr.alt, alt); }
                else gruposCtx.push({ nome: p.nome, xs: [c.x], ys: [c.y], alt });
            }
            for (const g of gruposCtx) {
                const mx = g.xs.reduce((a, b) => a + b, 0) / g.xs.length, my = g.ys.reduce((a, b) => a + b, 0) / g.ys.length;
                const q = cena.projetar(cena.mundo(mx, my, g.alt));
                if (naTela(q)) pill(q.x, q.y, g.nome, "rgba(73,80,87,0.78)", "#ffffff", "600 10px Segoe UI, sans-serif", false);
            }
            for (const p of d.planta.predios) {
                const alt = cena.alturaTopoPredio(p.id) + 3;
                if (p.contexto) continue;
                const doGalpao = d.fornos.filter(f => f.pos && f.pos.predio.id === p.id);
                const n = doGalpao.filter(f => m.alerta(f, cfg)).length;
                const foco = this.predioFoco !== null ? this.predioFoco === p.id : this.salaFoco === p.sala;
                const txt = n > 0 ? `${p.nome}  ⚠ ${n}` : p.nome;
                const fundo = foco ? "#1c7ed6" : "rgba(17,22,61,0.86)";
                let ok = false;
                for (const s of [p.comp + 12, p.comp * 0.5, p.comp * 0.25, p.comp * 0.75, -12]) {
                    const c = pontoPredio(p, s, 0);
                    const q = cena.projetar(cena.mundo(c.x, c.y, alt));
                    if (!naTela(q)) continue;
                    if (pill(q.x, q.y, txt, fundo, "#ffffff", "700 11px Segoe UI, sans-serif", true)) { ok = true; break; }
                }
                if (!ok && foco) {
                    const c = pontoPredio(p, p.comp * 0.5, 0);
                    const q = cena.projetar(cena.mundo(c.x, c.y, alt));
                    if (naTela(q)) pill(q.x, q.y, txt, fundo, "#ffffff", "700 11px Segoe UI, sans-serif", true, true);
                }
            }
        }

        // minimapa e faixa acompanham a camera
        this.ui.desenharMinimapa(d.planta, d.fornos, this.cores, cena.pegada(), cena.alvoPlanta(), cena.limites,
            new Set(d.planta.predios.filter(p => p.sala === this.salaFoco).map(p => p.id)));
        const salaFaixa = this.salaFoco || (this.selecionados.length ? d.fornos[this.selecionados[0]].sala : null);
        if (salaFaixa) {
            // galpao em foco (clique no galpao): so a tabela dele; sala inteira (chip): as tabelas de todos os galpoes
            const soGalpao = this.predioFoco !== null && d.planta.predios[this.predioFoco] && d.planta.predios[this.predioFoco].sala === salaFaixa
                ? d.planta.predios[this.predioFoco] : null;
            const preds = d.planta.predios.filter(p => p.sala === salaFaixa && !p.contexto && (!soGalpao || p.id === soGalpao.id));
            const slots = new Map<number, number[][]>();
            for (const p of preds) slots.set(p.id, [new Array(p.nLinha).fill(-1), new Array(p.nLinha).fill(-1)]);
            for (const f of d.fornos) if (f.pos && slots.has(f.pos.predio.id)) slots.get(f.pos.predio.id)[f.pos.linha][f.pos.pos] = f.idx;
            const a = cena.alvoPlanta();
            let alvoS: { pid: number; s: number } | null = null;
            for (const p of preds) {
                const dx = a.x - p.x, dy = a.y - p.y;
                const s = dx * p.ux + dy * p.uy, t = dx * p.nx + dy * p.ny;
                if (Math.abs(t) < p.largura && s > 0 && s < p.comp && cena.distanciaAlvo() < 400) alvoS = { pid: p.id, s };
            }
            this.ui.desenharFaixa(soGalpao ? soGalpao.nome : salaFaixa, preds, slots, this.cores, d.fornos, selSet, this.hover, alvoS);
        }
    }
}

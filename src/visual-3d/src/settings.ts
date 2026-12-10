"use strict";

import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

import FormattingSettingsCard = formattingSettings.SimpleCard;
import FormattingSettingsSlice = formattingSettings.Slice;
import FormattingSettingsModel = formattingSettings.Model;

// Temperatura: padrao igual ao da tela "Temperatura de Carcaca" deste BI (>= 250 e >= 300)
class FaixasCard extends FormattingSettingsCard {
    limiteAlerta = new formattingSettings.NumUpDown({ name: "limiteAlerta", displayName: "Limite de atenção (°C)", value: 250 });
    limiteCritico = new formattingSettings.NumUpDown({ name: "limiteCritico", displayName: "Limite crítico (°C)", value: 300 });
    incluirLimite = new formattingSettings.ToggleSwitch({ name: "incluirLimite", displayName: "Incluir o limite (≥)", value: true });
    corNormal = new formattingSettings.ColorPicker({ name: "corNormal", displayName: "Cor abaixo do limite", value: { value: "#2B8A3E" } });
    corAlerta = new formattingSettings.ColorPicker({ name: "corAlerta", displayName: "Cor atenção", value: { value: "#F08C00" } });
    corCritico = new formattingSettings.ColorPicker({ name: "corCritico", displayName: "Cor crítico", value: { value: "#C92A2A" } });
    corSemDado = new formattingSettings.ColorPicker({ name: "corSemDado", displayName: "Cor sem medição", value: { value: "#ADB5BD" } });

    name: string = "faixas";
    displayName: string = "Temperatura";
    slices: Array<FormattingSettingsSlice> = [this.limiteAlerta, this.limiteCritico, this.incluirLimite, this.corNormal, this.corAlerta, this.corCritico, this.corSemDado];
}

const modos = [
    { value: "temp", displayName: "Temperatura máxima" },
    { value: "rec", displayName: "Recorrência ≥ 250 °C" },
    { value: "tend", displayName: "Tendência" },
    { value: "vaz", displayName: "Vazamentos no período" },
    { value: "status", displayName: "Status atual de vazamento" },
    { value: "cruz", displayName: "Temperatura × vazamento" },
    { value: "conc", displayName: "Concentração (vizinhança)" }
];

class AnaliseCard extends FormattingSettingsCard {
    modoInicial = new formattingSettings.ItemDropdown({ name: "modoInicial", displayName: "Análise inicial", items: modos, value: modos[0] });
    raio = new formattingSettings.NumUpDown({ name: "raio", displayName: "Raio de vizinhança (m)", value: 16 });
    minAgrupamento = new formattingSettings.NumUpDown({ name: "minAgrupamento", displayName: "Fornos p/ agrupamento", value: 3 });
    tendNeutra = new formattingSettings.NumUpDown({ name: "tendNeutra", displayName: "Tendência: faixa estável (±°C)", value: 5 });
    tendForte = new formattingSettings.NumUpDown({ name: "tendForte", displayName: "Tendência: forte (°C)", value: 20 });
    pins = new formattingSettings.NumUpDown({ name: "pins", displayName: "Destaques no mapa (qtd)", value: 12 });

    name: string = "analise";
    displayName: string = "Análise";
    slices: Array<FormattingSettingsSlice> = [this.modoInicial, this.raio, this.minAgrupamento, this.tendNeutra, this.tendForte, this.pins];
}

const vistas = [{ value: "3d", displayName: "3D" }, { value: "topo", displayName: "Topo (2D)" }];
// nitidez do 3D: o Servico do Power BI amplia a pagina com zoom CSS (ex.: 123%) e estica o desenho; renderizar acima da tela compensa
export const nitidezes = [
    { value: "alta", displayName: "Alta (recomendada)" },
    { value: "maxima", displayName: "Máxima (mais pesada)" },
    { value: "normal", displayName: "Normal (mais leve)" }
];

class ExibicaoCard extends FormattingSettingsCard {
    vistaInicial = new formattingSettings.ItemDropdown({ name: "vistaInicial", displayName: "Vista inicial", items: vistas, value: vistas[0] });
    terreno = new formattingSettings.ToggleSwitch({ name: "terreno", displayName: "Relevo e lago", value: true });
    floresta = new formattingSettings.ToggleSwitch({ name: "floresta", displayName: "Floresta", value: true });
    minimapa = new formattingSettings.ToggleSwitch({ name: "minimapa", displayName: "Minimapa", value: true });
    faixa = new formattingSettings.ToggleSwitch({ name: "faixa", displayName: "Faixa da sala", value: true });
    painel = new formattingSettings.ToggleSwitch({ name: "painel", displayName: "Painel lateral", value: true });
    raioXTodos = new formattingSettings.ToggleSwitch({ name: "raioXTodos", displayName: "Raio X em todos os galpões", value: false });
    nitidez = new formattingSettings.ItemDropdown({ name: "nitidez", displayName: "Nitidez do 3D", items: nitidezes, value: nitidezes[0] });

    name: string = "exibicao";
    displayName: string = "Exibição";
    slices: Array<FormattingSettingsSlice> = [this.vistaInicial, this.terreno, this.floresta, this.minimapa, this.faixa, this.painel, this.raioXTodos, this.nitidez];
}

// usado so quando nao tem o campo "Layout da planta" (modo compativel com a v0.2: Posição X/Y por forno)
class FornoCard extends FormattingSettingsCard {
    usarMetros = new formattingSettings.ToggleSwitch({ name: "usarMetros", displayName: "Posição em metros", value: true });
    comprimento = new formattingSettings.NumUpDown({ name: "comprimento", displayName: "Comprimento do forno (m)", value: 6.48 });
    largura = new formattingSettings.NumUpDown({ name: "largura", displayName: "Largura do forno (m)", value: 4.47 });
    corSilo = new formattingSettings.ColorPicker({ name: "corSilo", displayName: "Cor do silo (tipo B)", value: { value: "#F2C94C" } });

    name: string = "forno";
    displayName: string = "Forno";
    slices: Array<FormattingSettingsSlice> = [this.usarMetros, this.comprimento, this.largura, this.corSilo];
}

export class VisualFormattingSettingsModel extends FormattingSettingsModel {
    faixasCard = new FaixasCard();
    analiseCard = new AnaliseCard();
    exibicaoCard = new ExibicaoCard();
    fornoCard = new FornoCard();

    cards = [this.faixasCard, this.analiseCard, this.exibicaoCard, this.fornoCard];
}

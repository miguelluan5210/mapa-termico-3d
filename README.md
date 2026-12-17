# Mapa Térmico 3D · Power BI

Monitoramento da temperatura de carcaça dos fornos de uma planta industrial no **Power BI**. São duas peças minhas:

- as páginas de **Temperatura de Carcaça** e **Forno em detalhe**, com um mapa térmico das zonas da carcaça feito como medida DAX que gera SVG;
- o **Mapa das Salas**, um **custom visual 3D** (Three.js/WebGL) que desenha a planta e os fornos e permite navegar da planta até um forno.

> Versão de portfólio. Essas páginas fazem parte de um dashboard maior da área; aqui está só o que eu desenvolvi. Nas telas do mapa 3D, o layout e os dados são fictícios; na tela do forno em detalhe, nomes, números, datas e a marca da empresa foram borrados.

**In English:** Furnace shell temperature monitoring in Power BI. I built a thermal map of the shell zones as a DAX measure that renders SVG, and a custom 3D visual (TypeScript, Three.js/WebGL) that draws the plant and drills down from the plant to each furnace. Portfolio version: names, data sources and data were replaced or removed.

![Planta inteira no mapa 3D](assets/screenshots/01-planta.png)


## O desafio técnico

Foi meu primeiro custom visual. O Power BI não tem visual pra mostrar centenas de fornos na posição física, então criei um em Three.js/WebGL, com três níveis de navegação (planta, galpão e forno). Pra não deixar a planta presa no código, o layout vem de uma tabela no modelo, que uma medida DAX transforma em JSON. Na página de detalhe, o mapa térmico das zonas da carcaça também é desenhado pelo DAX, como SVG.

---

## Sumário

- [O problema](#o-problema)
- [O que eu fiz](#o-que-eu-fiz)
- [Mapa das Salas (custom visual 3D)](#mapa-das-salas-custom-visual-3d)
- [Temperatura de Carcaça e Forno em detalhe](#temperatura-de-carcaça-e-forno-em-detalhe)
- [Arquitetura](#arquitetura)
- [Decisões técnicas](#decisões-técnicas)
- [Tecnologias](#tecnologias)
- [Limitações conhecidas](#limitações-conhecidas)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Autor](#autor)

---

## O problema

A temperatura da carcaça dos fornos é medida em várias zonas ao redor de cada forno. Temperatura alta e recorrente numa zona é sinal de desgaste do revestimento e risco de vazamento. Com centenas de fornos espalhados em vários galpões, olhar isso só em tabela não mostra **onde** está o problema: se é um forno isolado, uma região do galpão ou um grupo de vizinhos.

## O que eu fiz

| Peça | O que resolve |
|---|---|
| **Mapa das Salas** | Mostra a planta em 3D com cada forno colorido pela análise escolhida. Dá pra ver de longe onde os problemas se concentram e descer até o forno |
| **Temperatura de Carcaça** | Indicadores de máxima, média, mínima e medições acima do limite, com o mapa térmico das zonas, temperatura por região e evolução no tempo |
| **Forno em detalhe** | A mesma análise focada em um forno, com histórico de medições e de vazamentos |

## Mapa das Salas (custom visual 3D)

O visual funciona em três níveis: **planta → galpão → forno**.

| Galpão | Forno selecionado |
|---|---|
| ![Galpão](assets/screenshots/02-sala.png) | ![Forno](assets/screenshots/03-forno-selecionado.png) |

**Análises** (escolhidas no próprio visual): temperatura máxima, recorrência acima do limite, tendência da temperatura, vazamentos no período, status atual de vazamento, temperatura × vazamento e concentração na vizinhança.

**Navegação e recursos:**
- vista 3D ou de topo, rótulos liga/desliga, busca por número do forno;
- a planta tem as fachadas, chaminés, filtros, silos, passagens e rampas de entrada dos galpões, pra quem conhece a área se localizar rápido;
- "raio X" do galpão: quando entra num galpão, a estrutura dele some pra mostrar os fornos e os outros galpões ficam transparentes;
- vão entre os fornos na altura de cada entrada, onde os veículos passam;
- fileira de fornos na parte de baixo, com a cor de cada um; clicar leva até o forno;
- minimapa com a posição da câmera;
- painel lateral com o resumo do nível atual e a lista de atenção ordenada pela análise;
- no forno selecionado: as zonas da carcaça desenhadas em volta do forno com a temperatura de cada uma, o mapa térmico no painel, os indicadores do forno e os vizinhos num raio configurável.

**Configurável pelo painel de formatação do Power BI:** limites de alerta e crítico (e se o limite entra na faixa), cores, análise e vista iniciais, raio da vizinhança, faixas de tendência, terreno, floresta, minimapa, nitidez e medidas do forno.

## Temperatura de Carcaça e Forno em detalhe

![Forno em detalhe](assets/screenshots/04-forno-em-detalhe.png)

- Cartões de máxima, média, mínima, número de medições e medições ≥ 250 °C. O subtítulo de cada cartão diz em qual forno, zona e data cada valor aconteceu.
- **Mapa térmico da carcaça:** as zonas são desenhadas na mesma posição da tela de apontamento do app de medição. A cor segue uma escala relativa ao filtro, a borda vermelha marca ≥ 250 °C e a vinho marca ≥ 300 °C. O mapa também mostra as zonas sem medição e os registros "sujo".
- Seletor de modo: máxima do período, média do período ou última medição.
- Temperatura e quantidade de medições quentes por região da carcaça; clicar numa região filtra a página.
- Evolução da temperatura com a linha de referência de 250 °C.

## Arquitetura

```mermaid
flowchart LR
    SQL[(View de temperatura<br/>de carcaça)] --> PQ[Power Query]
    OC[(Ocorrências de<br/>vazamento)] --> PQ
    LAY[Tabela de layout<br/>dos galpões] --> M
    Z[Tabela de zonas<br/>da carcaça] --> M
    PQ --> M[Modelo + medidas DAX]
    M -->|medida SVG| TC[Temperatura de Carcaça<br/>Forno em detalhe]
    M -->|layout em JSON + medidas por forno| V3D[Custom visual 3D<br/>Three.js / WebGL]
```

Mais em [`docs/arquitetura.md`](docs/arquitetura.md).

## Decisões técnicas

**1. Layout da planta como dado, não como código.** A posição de cada galpão (origem, ângulo, comprimento, largura, passo entre fornos, corredor, passagens, numeração) fica numa tabela no modelo. Uma medida DAX monta isso num JSON e entrega pro visual numa linha só. Ajustar a planta é editar a tabela; o visual redesenha sem recompilar.

**2. Uma medida por papel do visual.** O visual recebe o forno como categoria e uma medida pra cada informação: temperatura máxima, zona e data da máxima, recorrência, tendência, vazamentos, status, situação e as temperaturas de todas as zonas num texto separado por vírgula. As regras de negócio ficam no DAX, e o visual só desenha.

**3. Mapa térmico em SVG montado em DAX.** O mapa das zonas da carcaça é uma única medida que monta o SVG: posição de cada zona, cor pela escala relativa, borda pelos limites, marca de registro sujo, zona mais quente e amplitude entre zonas. Respeita os filtros da página e o modo escolhido.

**4. Tendência simples e explicável.** A tendência é a temperatura máxima da segunda metade do período menos a da primeira metade. É fácil de explicar pra operação e mostra se o forno está esquentando ou esfriando.

**5. Mesmas faixas em todo lugar.** As faixas de cor do visual 3D (< 250, ≥ 250, ≥ 300 °C e sem medição) são as mesmas da página de Temperatura de Carcaça. Quem vê um forno vermelho no mapa encontra o mesmo vermelho na página de detalhe.

**6. Desenho separado da medida.** No mapa, o vão das entradas é mais largo que no cadastro, pra dar pra ver de longe. A análise de vizinhança continua usando a distância do cadastro, então o desenho não muda nenhum resultado.

Mais em [`docs/desenvolvimento.md`](docs/desenvolvimento.md).

## Tecnologias

| Ferramenta | Como usei |
|---|---|
| **Power BI** | Páginas de análise, drill-through pro forno, segmentações e modo de exibição |
| **DAX** | Medidas de temperatura e contexto, SVG do mapa térmico, JSON do layout, tendência |
| **Power BI custom visual** (pbiviz) | Visual próprio com papéis de dados, painel de formatação, tooltips e seleção |
| **Three.js / WebGL** | Renderização 3D da planta, dos galpões e dos fornos, câmera, raio X e minimapa |

## Limitações conhecidas

- O layout dos galpões é aproximado (fotos aéreas e croqui), não um levantamento topográfico. A posição das entradas e a largura dos vãos também são aproximadas.
- O visual depende de WebGL, então precisa de um navegador ou Power BI Desktop com suporte a ele.
- O mapa térmico em SVG é uma medida grande. Mudar a disposição das zonas exige editar a tabela de zonas e a medida juntas.

## Estrutura do repositório

```
├── README.md
├── src/                      código anonimizado (veja src/README.md)
│   ├── powerbi/              medidas e colunas DAX e consulta Power Query
│   └── visual-3d/            código-fonte do custom visual (TypeScript + Three.js)
├── assets/
│   ├── screenshots/          telas do relatório (dados fictícios ou borrados)
│   └── social-preview.png    capa do repositório
└── docs/
    ├── arquitetura.md
    └── desenvolvimento.md
```

O arquivo do Power BI não está aqui, porque pertence à empresa e o dashboard tem outras páginas que não são minhas. Em `src/` estão só as partes que eu fiz: as medidas, colunas e consultas da temperatura de carcaça e do mapa das salas, e o código-fonte do visual 3D, com conexões e nomes trocados por valores genéricos.

---

## Autor

**Miguel Santos.** Estudante de Química Industrial e estagiário de Engenharia de Processos na indústria. Trabalho entre processo e dados, com Power BI, Power Platform e SQL.

Desenvolvi as páginas de Temperatura de Carcaça e Forno em detalhe e o custom visual do Mapa das Salas. As demais páginas do dashboard não são minhas e não estão neste repositório.

[LinkedIn](https://www.linkedin.com/in/miguellsantos) · [GitHub](https://github.com/miguelluan5210)

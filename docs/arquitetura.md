# Arquitetura

[← Voltar ao README](../README.md)

## Dados

| Origem | Uso |
|---|---|
| View de temperatura de carcaça (SQL) | Uma linha por medição: forno, zona, temperatura, data/hora, modo e usuário |
| Ocorrências de vazamento (SQL) | Histórico de vazamentos e situação atual de cada forno |
| Tabela de zonas da carcaça (DAX) | As 26 zonas, com região, lado, ordem e posição X/Y no desenho |
| Tabela de layout dos galpões (DAX) | Origem, ângulo, dimensões e numeração de cada galpão |
| Tabelas de apoio | Período do mapa, modo de exibição (máxima, média, última) e calendário |

## Como o visual 3D recebe os dados

O visual usa o mapeamento **categórico** do Power BI. A categoria é o **forno**, e cada medida entra num papel:

| Papel | Conteúdo |
|---|---|
| `layout` | JSON da planta (só na primeira linha, pra não repetir) |
| `sala` | Sala do forno |
| `valor` | Temperatura máxima no período |
| `zona` | Zona e data da máxima |
| `recorrencia` | Medições acima do limite |
| `tendencia` | Variação entre as duas metades do período |
| `vazamentos`, `vazHoje`, `ultVaz`, `vazPartida` | Vazamentos no período, hoje, último e desde a partida |
| `statusVaz`, `situacao` | Status de vazamento e ligado/desligado |
| `zonas` | Temperatura de cada zona, em texto separado por vírgula, na ordem da tabela de zonas |
| `posX`, `posY`, `tipo` | Alternativa sem layout: posição e tipo direto por forno |
| `tooltips` | Campos extras para a dica de ferramenta |

## Formato do layout

A medida monta um JSON com a versão, o período, a lista de zonas e um item por galpão:

```json
{ "v": 1, "per": "12 meses", "z": "Int1,Int2,...,Ext6",
  "b": [ { "s": "Sala 1", "pr": "", "t": "Tipo A", "i": 101, "f": 240,
           "x": 0, "y": 0, "a": 100, "cp": 0, "lg": 2540, "ps": 752, "cr": 800,
           "fl": 700, "fc": 648, "mg": 1500, "vg": 10, "vv": 600, "co": 0, "nu": "C" } ] }
```

Medidas em centímetros e ângulo em décimos de grau, pra mandar só inteiros. A numeração `C` coloca duas fileiras lado a lado (fileira 1 começa em `i`, fileira 2 em `i + 100`). Galpões do tipo `Contexto` são prédios de referência, sem fornos. Tem um exemplo completo e fictício em [`examples/layout_ficticio.json`](../examples/layout_ficticio.json).

### Distância do cadastro e distância do desenho

O visual guarda duas posições por forno. A do **desenho** abre um vão de 16 m em cada entrada do galpão, pra passagem dos veículos aparecer no mapa. A do **cadastro** usa o vão que vem no layout (`vv`) e é ela que entra na conta dos vizinhos.

## Páginas

```mermaid
flowchart LR
    MAPA[Mapa das Salas<br/>visual 3D] -.->|detalhamento| TC[Temperatura de Carcaça]
    TC -->|drill-through| FD[Forno em detalhe]
```

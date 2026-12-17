# src/ — código anonimizado

Aqui está o código das partes que eu fiz neste dashboard: o DAX das minhas páginas e o visual 3D, tirado direto do arquivo que uso no trabalho. Troquei por valores genéricos tudo que identifica a empresa: endereços, servidores, nomes de tabelas e views, nomes de sala e de tipos de forno. A lógica está igual à original.

## Por onde começar

- `powerbi/medidas.dax`: `Mapa Térmico SVG`, a medida que desenha as zonas da carcaça como SVG, com a cor de cada zona pela temperatura
- `powerbi/medidas.dax`: `Mapa Layout JSON`, que transforma a tabela de layout no JSON que o visual 3D lê
- `visual-3d/src/layout.ts`: lê esse JSON e calcula a posição de cada forno
- `visual-3d/src/cena.ts`: a cena 3D, com câmera, cliques e o raio X do galpão

## powerbi/

Medidas e colunas DAX e a consulta Power Query das tabelas de temperatura de carcaça e do mapa das salas.

- `medidas.dax`: indicadores, textos de contexto e o mapa térmico em SVG (`Mapa Térmico SVG`)
- `colunas-e-tabelas-calculadas.dax`: colunas calculadas e a tabela de layout da planta
- `power-query/TemperaturaCarcaca.pq`: consulta das medições

## visual-3d/

Código-fonte do custom visual do Mapa das Salas (TypeScript + Three.js).

- `src/visual.ts`: entrada do visual: lê os dados do Power BI, filtros, seleção e drill-through
- `src/cena.ts`: cena 3D: galpões, fornos, câmera, cliques, animações e render sob demanda
- `src/fabrica.ts`: parte externa dos galpões: fachada, chaminés, filtros, silos, passagens e rampas
- `src/layout.ts`: lê o JSON de layout que vem do DAX e calcula a posição de cada forno
- `src/analise.ts`: as análises do mapa e as cores e faixas de cada uma
- `src/ui.ts`: painéis em HTML: legenda, painel do forno, busca e fileira de fornos
- `src/cenario.ts`: cenário em volta dos galpões (relevo, ruas, lagos, prédios, mata), montado a partir da vista aérea
- `src/settings.ts`: opções do painel de formatação
- `capabilities.json` e `pbiviz.json`: campos que o visual aceita e dados do visual

Pra compilar: `npm install`, depois `npx pbiviz package` (sai em `dist/`).

O DAX e a consulta não rodam sozinhos: dependem das fontes de dados da empresa, que não estão aqui.

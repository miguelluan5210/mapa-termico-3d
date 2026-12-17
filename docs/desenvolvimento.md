# Desenvolvimento e decisões técnicas

[← Voltar ao README](../README.md)

Os trechos aqui são curtos e adaptados. O código completo está em [`src/`](../src/README.md). O arquivo do Power BI não é publicado.

## 1. Mapa térmico em SVG com uma medida DAX

O Power BI não tem um visual nativo que desenhe as zonas da carcaça na posição física. Resolvi com uma medida que devolve um SVG. A estrutura é esta:

1. Monta uma tabela com todas as zonas e, pra cada uma, o valor no modo escolhido (máxima, média ou última), se tem registro "sujo" e o número de medições.
2. Calcula mínimo, máximo e amplitude das zonas visíveis, pra escala de cor ser relativa ao filtro.
3. Gera um retângulo por zona com `CONCATENATEX`, na posição X/Y da tabela de zonas, com cor pela escala e borda pelos limites (≥ 250 °C e ≥ 300 °C).
4. Escreve no centro o forno, o modo, o período, a legenda, a zona mais quente e a amplitude.

```dax
VAR _z =
    ADDCOLUMNS (
        ALLNOBLANKROW ( 'Zonas_Carcaca' ),
        "@v", CALCULATE ( [Mapa Valor Zona (°C)] ),
        "@n", CALCULATE ( [Nº Medições] )
    )
VAR _zv  = FILTER ( _z, NOT ISBLANK ( [@v] ) )
VAR _min = MINX ( _zv, [@v] )
VAR _max = MAXX ( _zv, [@v] )
-- ...cada zona vira um <rect> + <text> concatenado no SVG final
```

## 2. Layout da planta montado em DAX

Em vez de deixar a planta fixa no código do visual, ela fica numa tabela. Uma medida monta o JSON e entrega só na primeira linha da categoria, pra não repetir o mesmo texto pra cada forno:

```dax
VAR _f = SELECTEDVALUE ( 'Grupos'[Forno] )
VAR _primeiro = CALCULATE ( MIN ( 'Grupos'[Forno] ), ALLSELECTED ( 'Grupos'[Forno] ) )
RETURN IF ( _f = _primeiro, "{""v"":1, ""b"":[" & _galpoes & "]}" )
```

O visual lê esse JSON, calcula a posição de cada forno pelo passo, pelas margens e pelas passagens, e desenha os galpões. Prédios de contexto (sem fornos) entram pela mesma tabela.

## 3. Tendência pela metade do período

```dax
VAR _meio = [Mapa Início] + [Mapa Dias] / 2
VAR _m1 = CALCULATE ( [Temp Máx (°C)], KEEPFILTERS ( Medicoes[Dt_Medicao] <  _meio ) )
VAR _m2 = CALCULATE ( [Temp Máx (°C)], KEEPFILTERS ( Medicoes[Dt_Medicao] >= _meio ) )
RETURN IF ( NOT ISBLANK ( _m1 ) && NOT ISBLANK ( _m2 ), _m2 - _m1 )
```

O visual classifica em estável, subindo ou caindo, com as faixas configuráveis no painel de formatação.

## 4. O custom visual

- Feito com a estrutura padrão de custom visual do Power BI (`pbiviz`), com Three.js pra cena 3D.
- Três níveis de câmera (planta, galpão e forno), com botão de voltar um nível.
- O "raio X" deixa o galpão transparente de forma gradual quando a câmera entra nele, e os outros galpões também ficam transparentes.
- As peças externas dos galpões (chaminés, filtros, silos, passagens e rampas) são juntadas numa malha por cor. Assim o mapa ganha detalhe sem multiplicar as chamadas de desenho.
- Ao abrir um galpão, as peças dele só ficam invisíveis: nada muda de lugar quando a câmera troca de lado.
- As zonas do forno selecionado são desenhadas em volta dele, com a temperatura em cada zona.
- A análise "Concentração (vizinhança)" olha os fornos num raio configurável, pra achar grupos de problemas e não só fornos isolados.
- O painel de formatação expõe limites, cores, vista inicial, terreno, floresta, minimapa e nitidez. Quem usa o relatório ajusta sem mexer no código.
- Usa os serviços do Power BI de seleção e tooltip, pra conversar com o resto da página.

## 5. Consistência com as outras páginas

As faixas de cor, o limite de 250 °C e os nomes das zonas são os mesmos no visual, na página de Temperatura de Carcaça e no Forno em detalhe. Isso foi de propósito: quem navega de um pro outro não precisa reaprender a leitura.

# Queimadas e PM2.5: análise zonal em Porto Velho (RO) e São José dos Campos (SP)

Aplicação web em **Flask + Leaflet + Chart.js** que carrega arquivos `.csv` e `.geojson` do INPE e do IBGE,
mostra ao mesmo tempo o material particulado PM2.5 e os focos de queimada (mapa e série temporal) e calcula
automaticamente, ao carregar os dados, o **Índice de Criticidade Fogo-Fumaça (ICFF)**.

## 1. Regiões, período e dados

| | Região 1 | Região 2 |
|---|---|---|
| Município | Porto Velho (RO), IBGE 1100205 | São José dos Campos (SP), IBGE 3549904 |
| Papel no estudo | alta incidência de queimadas (Amazônia) | controle, fora do arco do desmatamento |
| Período | 01/08/2024 a 31/10/2024 (92 dias) | 01/08/2024 a 31/10/2024 (92 dias) |

| Dado | Fonte | Arquivo |
|---|---|---|
| PM2.5 diário (µg/m³) | SISAM, `data.inpe.br/queimadas/sisam` | `data/<regiao>/pm25_sisam.csv` |
| Focos de queimada | BDQueimadas, `data.inpe.br/queimadas` (dados abertos, CSV mensal do Brasil) | `data/<regiao>/focos_bdq.csv` |
| Limite municipal | IBGE, API de malhas | `data/<regiao>/municipio.geojson` |

- **PM2.5:** valor diário por município do produto "Previsão" do SISAM, no horizonte do próprio dia. É uma
  estimativa de modelo atmosférico, não medição de estação.
- **Focos:** somente o satélite de referência **AQUA_M-T**, que passa no mesmo horário todos os dias e por isso
  permite comparar dias e regiões. Os arquivos trazem os focos do estado inteiro; o recorte do município é feito
  pela aplicação (seção 2).
- O script `scripts/baixar_dados_regioes.py` refaz toda a coleta.

## 2. Processamento (feito pela aplicação ao carregar os dados)

1. **PM2.5:** média diária das medições do CSV do SISAM.
2. **Estatística zonal:** cada foco vira um ponto e só entram os pontos **dentro do polígono do município**
   (junção espacial `within` com GeoPandas). Em seguida, os focos são contados por dia.
3. **Fusão das séries por data.** Dia sem foco conta como 0 focos. Dia sem PM2.5 fica sem valor e não entra
   na média nem na correlação.

## 3. Indicador proposto: Índice de Criticidade Fogo-Fumaça (ICFF)

O ICFF tem dois componentes, um para cada propósito pedido.

### (a) Relação entre PM2.5 e fogo: correlação *r*

Coeficiente de Pearson entre o PM2.5 diário e a **média móvel de 3 dias** da contagem de focos.

A média móvel representa o tempo de residência da fumaça: o PM2.5 de um dia reflete as queimadas daquele dia
e dos anteriores. Os dados confirmam essa escolha. Em Porto Velho a correlação cresce com a defasagem e é máxima
com a média móvel:

| Focos usados | mesmo dia | 1 dia antes | 2 dias antes | 3 dias antes | média móvel de 3 dias |
|---|---|---|---|---|---|
| *r* em Porto Velho | 0,324 | 0,404 | 0,477 | 0,516 | **0,585** |

Leitura: *r* próximo de +1 indica que a fumaça vem das queimadas locais; *r* próximo de 0 indica que o PM2.5
não acompanha os focos do município.

### (b) Gravidade da situação: Escore de Criticidade (EC)

$$EC = \frac{\overline{PM_{2.5}}}{15} \times \ln(1 + N_{\text{focos}})$$

- O primeiro termo mede quantas vezes o PM2.5 médio ultrapassa o limite diário da OMS (15 µg/m³).
- O segundo pondera pela quantidade de focos na zona, em escala logarítmica para que municípios com milhares
  de focos não dominem a escala.

| EC | Classe |
|---|---|
| < 2 | Baixo |
| 2 a 5 | Moderado |
| 5 a 10 | Alto |
| ≥ 10 | Crítico |

## 4. Resultados

| | Porto Velho (RO) | São José dos Campos (SP) |
|---|---|---|
| **EC** | **32,83 (Crítico)** | 2,11 (Moderado) |
| ***r*** (PM2.5 × focos, média móvel de 3 dias) | **0,585** (p < 0,0001) | 0,061 (p = 0,566) |
| PM2.5 médio / máximo | 63,21 / 208,21 µg/m³ | 14,44 / 56,20 µg/m³ |
| PM2.5 médio em relação à OMS | 4,2 vezes o limite | abaixo do limite |
| Dias acima de 15 µg/m³ (OMS) | 82 de 92 | 34 de 92 |
| Dias acima de 50 µg/m³ | 45 | 1 |
| Focos AQUA_M-T no município | 2.416 | 8 |

**Por mês (PM2.5 médio · focos):**

| | Agosto | Setembro | Outubro |
|---|---|---|---|
| Porto Velho | 71,2 µg/m³ · 1.397 focos | 99,1 µg/m³ · 809 focos | 20,5 µg/m³ · 210 focos |
| São José dos Campos | 14,2 µg/m³ · 7 focos | 19,4 µg/m³ · 1 foco | 9,9 µg/m³ · 0 focos |

### Porto Velho (RO)

![Dashboard com os resultados de Porto Velho](docs/img/dashboard-regiao_1.png)

### São José dos Campos (SP)

![Dashboard com os resultados de São José dos Campos](docs/img/dashboard-regiao_2.png)

## 5. Análise comparativa

**Porto Velho: emissão local.** Os 2.416 focos ficam espalhados por todo o município e o PM2.5 sobe junto com
eles: *r* = 0,585, estatisticamente significativo. O PM2.5 médio foi 4,2 vezes o limite da OMS e ficou acima
dele em 82 dos 92 dias. O EC de 32,83 é mais de três vezes o limite da classe Crítico.

Há também um sinal de fumaça vinda de fora. Setembro teve o pior PM2.5 (média de 99,1 µg/m³ e pico de
208 µg/m³ em 03/09) com menos focos locais do que agosto. Isso indica que, no auge da estação seca, a fumaça
de queimadas de municípios vizinhos se somou à emissão local. Esse componente regional explica por que *r* não
chega mais perto de 1.

**São José dos Campos: poluição de fundo e transporte.** Com apenas 8 focos no período, o fogo local não
explica o PM2.5: *r* = 0,061, sem significância (p = 0,566). Mesmo assim o PM2.5 passou do limite da OMS em
34 dias, e o pico de 56,2 µg/m³ em 09/09 aconteceu num dia **sem nenhum foco no município**. Ele coincide com o
período em que a fumaça das queimadas do Norte e do Centro-Oeste chegou ao Sudeste. O restante do PM2.5 vem de
fontes urbanas e industriais (tráfego, indústria do Vale do Paraíba), que o indicador não procura captar.

**O que o ICFF mostra:**
- O ***r*** separa os dois mecanismos: alto onde a fumaça é emitida no próprio município (Porto Velho) e próximo
  de zero onde ela chega transportada ou vem de outras fontes (São José dos Campos).
- O **EC** ordena a gravidade de forma coerente: Crítico em Porto Velho e Moderado em São José dos Campos,
  uma diferença de 15 vezes.

## 6. Limitações

- **PM2.5 modelado:** o valor do SISAM é estimativa de modelo, não medição de estação; os picos locais podem
  estar suavizados.
- **Um só satélite:** o AQUA_M-T passa uma vez à tarde, então a contagem de focos subestima o total de
  queimadas. Ela serve para comparar dias e regiões, não como número absoluto.
- **Datas em UTC:** os focos vêm em horário de Greenwich. Como a passagem do AQUA é por volta das 13h30 locais,
  o dia não muda.
- **Peso dos poucos focos no EC:** o termo ln(1 + N) cresce rápido para N pequeno. Em São José dos Campos,
  8 focos dão ln(9) ≈ 2,2, o que leva o EC à classe Moderado mesmo com PM2.5 médio abaixo do limite da OMS.
- **Autocorrelação:** dias seguidos não são independentes, então o p-valor do Pearson é otimista. O valor de *r*
  é a medida principal; o p-valor serve como referência.

## 7. Como executar

```bash
python -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt
python app.py                     # abra http://127.0.0.1:5000
```

A página abre já calculando a primeira região. O seletor **Regiões de estudo** troca entre as duas, e o
formulário aceita outros arquivos (CSV do SISAM, CSV do BDQueimadas e GeoJSON do município).

Para baixar os dados de novo:

```bash
python scripts/baixar_dados_regioes.py   # baixa cerca de 1 GB de focos do Brasil na primeira vez
```

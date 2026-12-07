# Queimadas e PM2.5

Aplicação web que cruza o material particulado **PM2.5** (SISAM/INPE) com os **focos de queimada**
(BDQueimadas/INPE) e calcula automaticamente o **Índice de Criticidade Fogo-Fumaça (ICFF)**, que diz se o
PM2.5 acompanha as queimadas do município e quão grave está a situação.

- **Relatório completo** (metodologia, indicador e análise das duas regiões): [RELATORIO.md](RELATORIO.md)
- **Site público:** https://mynameisnunes.github.io/projeto_queimadas_pm25/

![Dashboard com os resultados de Porto Velho](docs/img/dashboard-regiao_1.png)

## Resultados (agosto a outubro de 2024)

| | Porto Velho (RO) | São José dos Campos (SP) |
|---|---|---|
| Escore de Criticidade (EC) | **32,83 (Crítico)** | 2,11 (Moderado) |
| Correlação *r* (PM2.5 × focos) | **0,585** (p < 0,0001) | 0,061 (p = 0,566) |
| PM2.5 médio / máximo | 63,21 / 208,21 µg/m³ | 14,44 / 56,20 µg/m³ |
| Focos no município | 2.416 | 8 |

Em Porto Velho a fumaça vem das queimadas do próprio município. Em São José dos Campos o PM2.5 não acompanha
os focos locais: os picos vêm de fumaça transportada de outras regiões e de fontes urbanas.

## O indicador

- **Correlação *r*:** Pearson entre o PM2.5 diário e a média móvel de 3 dias dos focos dentro do município.
  Mostra se existe relação entre fogo e PM2.5.
- **Escore de Criticidade:** EC = (PM2.5 médio ÷ 15) × ln(1 + nº de focos), em que 15 µg/m³ é o limite diário
  da OMS. Classes: Baixo (< 2), Moderado (2 a 5), Alto (5 a 10), Crítico (≥ 10).

## Como executar

Requer Python 3.9 a 3.12 (as versões fixadas no `requirements.txt` não têm pacotes para o 3.13).

```bash
python -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt
python app.py                     # abra http://127.0.0.1:5000
```

A página abre calculando Porto Velho. O seletor **Regiões de estudo** troca para São José dos Campos, e o
formulário aceita outros arquivos: o CSV de PM2.5 do SISAM, o CSV de focos do BDQueimadas e o GeoJSON do
município (opcional).

Para baixar os dados de novo:

```bash
python scripts/baixar_dados_regioes.py
```

## Tecnologias

- **Flask** (Python), com Pandas, GeoPandas e SciPy, para leitura dos arquivos, estatística zonal e cálculo do indicador
- **Leaflet** para o mapa
- **Chart.js** para a série temporal

## Estrutura

```text
app.py                         # servidor Flask e cálculo do indicador
templates/index.html           # dashboard
static/js/app.js               # mapa (Leaflet) e gráfico (Chart.js)
data/regiao_1/                 # Porto Velho: PM2.5, focos e limite municipal
data/regiao_2/                 # São José dos Campos: PM2.5, focos e limite municipal
scripts/baixar_dados_regioes.py  # coleta dos dados no SISAM, no BDQueimadas e no IBGE
RELATORIO.md                   # relatório do trabalho
apps/                          # versões site, desktop e mobile (ver apps/README.md)
```

## Fontes de dados

- [SISAM – Sistema de Informações Ambientais](https://data.inpe.br/queimadas/sisam) (INPE): PM2.5 diário por município
- [Programa Queimadas](https://data.inpe.br/queimadas/) (INPE): focos de queimada do BDQueimadas
- [IBGE – API de malhas](https://servicodados.ibge.gov.br/api/docs/malhas): limites municipais

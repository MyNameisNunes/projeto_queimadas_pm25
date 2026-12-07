import os
import re
import json
from pathlib import Path

import numpy as np
import pandas as pd
import geopandas as gpd
from scipy.stats import pearsonr
from flask import Flask, render_template, request, jsonify

app = Flask(__name__)

PASTA_DADOS = Path(__file__).resolve().parent / 'data'

# Arquivos de cada região de estudo em data/<regiao>/ (gerados por scripts/baixar_dados_regioes.py)
ARQUIVOS_REGIAO = {'pm25': 'pm25_sisam.csv', 'focos': 'focos_bdq.csv', 'geo': 'municipio.geojson'}

# Libera o /processar para os apps desktop (Electron, origem file://) e mobile (Capacitor, http://localhost)
@app.after_request
def liberar_cors(resposta):
    resposta.headers['Access-Control-Allow-Origin'] = '*'
    return resposta


def normalizar(nome):
    """'PM2.5' -> 'pm25', 'pm2_5_forecast_0' -> 'pm25forecast0', 'Latitude' -> 'latitude'."""
    return re.sub(r'[^a-z0-9]', '', str(nome).lower())


def achar_coluna(df, aceita, rotulo, descricao):
    for coluna in df.columns:
        if aceita(normalizar(coluna)):
            return coluna
    raise ValueError(f'O CSV de {rotulo} não tem coluna de {descricao}. '
                     f'Colunas encontradas: {", ".join(map(str, df.columns))}')


def ler_datas(serie, rotulo):
    """Aceita AAAA-MM-DD, AAAA/MM/DD (com ou sem hora) e DD/MM/AAAA (padrão brasileiro)."""
    texto = serie.astype(str).str.strip()
    iso = texto.str.extract(r'^(\d{4})[-/](\d{1,2})[-/](\d{1,2})')
    br = texto.str.extract(r'^(\d{1,2})/(\d{1,2})/(\d{4})')
    partes = pd.DataFrame({
        'year': iso[0].fillna(br[2]),
        'month': iso[1].fillna(br[1]),
        'day': iso[2].fillna(br[0]),
    })
    invalidas = partes.isna().any(axis=1)
    if invalidas.any():
        raise ValueError(f'Data em formato desconhecido no CSV de {rotulo}: "{texto[invalidas].iloc[0]}". '
                         'Use AAAA-MM-DD ou DD/MM/AAAA.')
    return pd.to_datetime(partes.astype(int)).dt.date


def ler_numeros(serie):
    """Aceita ponto ou vírgula decimal; vazio ou inválido vira NaN (ignorado na média)."""
    return pd.to_numeric(serie.astype(str).str.strip().str.replace(',', '.', regex=False), errors='coerce')


def calcular_icff(file_pm25, file_focos, file_geo=None):
    # 1. Leitura e padronização do PM2.5 (SISAM)
    df_pm = pd.read_csv(file_pm25, sep=None, engine='python')
    col_data_pm = achar_coluna(df_pm, lambda n: 'data' in n, 'PM2.5', 'data')
    col_val_pm = achar_coluna(df_pm, lambda n: 'pm25' in n or 'mp25' in n, 'PM2.5', 'PM2.5')

    df_pm['data'] = ler_datas(df_pm[col_data_pm], 'PM2.5')
    df_pm['pm25'] = ler_numeros(df_pm[col_val_pm])
    pm_diario = df_pm.groupby('data')['pm25'].mean().reset_index()

    # 2. Leitura e Estatística Zonal dos Focos (BDQueimadas)
    df_focos = pd.read_csv(file_focos, sep=None, engine='python')
    col_data_foco = achar_coluna(df_focos, lambda n: 'data' in n, 'focos', 'data')
    col_lat = achar_coluna(df_focos, lambda n: n in ('latitude', 'lat'), 'focos', 'latitude')
    col_lon = achar_coluna(df_focos, lambda n: n in ('longitude', 'lon', 'long'), 'focos', 'longitude')
    df_focos['data'] = ler_datas(df_focos[col_data_foco], 'focos')
    df_focos['latitude'] = ler_numeros(df_focos[col_lat])
    df_focos['longitude'] = ler_numeros(df_focos[col_lon])

    geojson_data = None
    if file_geo:
        gdf_mun = gpd.read_file(file_geo)
        gdf_focos = gpd.GeoDataFrame(
            df_focos[['data', 'latitude', 'longitude']],
            geometry=gpd.points_from_xy(df_focos['longitude'], df_focos['latitude']),
            crs="EPSG:4326"
        )
        # Filtro espacial (Estatística Zonal: pontos dentro do polígono)
        gdf_mun = gdf_mun.to_crs("EPSG:4326")
        focos_na_zona = gpd.sjoin(gdf_focos, gdf_mun[['geometry']], predicate='within')
        df_focos_filtrado = pd.DataFrame(focos_na_zona.drop(columns='geometry'))
        geojson_data = json.loads(gdf_mun.to_json())
    else:
        df_focos_filtrado = df_focos

    focos_diario = df_focos_filtrado.groupby('data').size().reset_index(name='qtd_focos')

    # 3. Fusão das séries temporais
    # Dia sem foco registrado = 0 focos; dia sem medição de PM2.5 fica NaN (ausência de dado, não zero)
    df_merged = pd.merge(pm_diario, focos_diario, on='data', how='outer')
    df_merged['qtd_focos'] = df_merged['qtd_focos'].fillna(0)
    df_merged = df_merged.sort_values('data')

    # 4. Cálculo do Indicador Numérico
    df_merged['focos_mm3'] = df_merged['qtd_focos'].rolling(window=3, min_periods=1).mean()

    # Correlação apenas nos dias com medição de PM2.5
    df_valido = df_merged.dropna(subset=['pm25'])
    if df_valido.empty:
        raise ValueError("Nenhuma medição de PM2.5 válida encontrada no CSV do SISAM.")
    if len(df_valido) > 2 and df_valido['focos_mm3'].std() > 0 and df_valido['pm25'].std() > 0:
        corr, p_valor = pearsonr(df_valido['pm25'], df_valido['focos_mm3'])
    else:
        corr, p_valor = 0.0, 1.0

    media_pm25 = float(df_valido['pm25'].mean())
    max_pm25 = float(df_valido['pm25'].max())
    total_focos = int(df_merged['qtd_focos'].sum())

    # Escore de Criticidade (EC)
    escore_criticidade = (media_pm25 / 15.0) * np.log1p(total_focos)

    if escore_criticidade < 2.0:
        status = {"nivel": "Baixo", "cor": "#198754"}
    elif escore_criticidade < 5.0:
        status = {"nivel": "Moderado", "cor": "#ffc107"}
    elif escore_criticidade < 10.0:
        status = {"nivel": "Alto", "cor": "#fd7e14"}
    else:
        status = {"nivel": "Crítico", "cor": "#dc3545"}

    # Pontos para o mapa (limitado a 2000 pontos para performance no navegador)
    pontos_mapa = df_focos_filtrado[['latitude', 'longitude']].head(2000).to_dict(orient='records')

    return {
        "sucesso": True,
        "kpis": {
            "correlacao_r": round(float(corr), 3),
            "p_valor": round(float(p_valor), 4),
            "escore_criticidade": round(float(escore_criticidade), 2),
            "status": status,
            "media_pm25": round(media_pm25, 2),
            "max_pm25": round(max_pm25, 2),
            "total_focos": total_focos
        },
        "serie_temporal": {
            "datas": [str(d) for d in df_merged['data']],
            "pm25": [None if pd.isna(x) else round(float(x), 2) for x in df_merged['pm25']],
            "focos": [int(x) for x in df_merged['qtd_focos']]
        },
        "mapa": {
            "geojson": geojson_data,
            "pontos": pontos_mapa
        }
    }


def nome_proprio(texto):
    """'SÃO JOSÉ DOS CAMPOS' -> 'São José dos Campos'."""
    particulas = {'de', 'da', 'do', 'das', 'dos', 'e'}
    palavras = str(texto).lower().split()
    return ' '.join(p if i > 0 and p in particulas else p.capitalize() for i, p in enumerate(palavras))


def regioes_disponiveis():
    """Pastas de data/ que têm os arquivos de PM2.5 e de focos."""
    regioes = []
    for pasta in sorted(PASTA_DADOS.iterdir()):
        if pasta.is_dir() and all((pasta / ARQUIVOS_REGIAO[k]).exists() for k in ('pm25', 'focos')):
            pm = pd.read_csv(pasta / ARQUIVOS_REGIAO['pm25'], nrows=1)
            nome = nome_proprio(pm['municipio'].iloc[0]) if 'municipio' in pm.columns else pasta.name
            uf = f" ({pm['uf'].iloc[0]})" if 'uf' in pm.columns else ''
            regioes.append({'id': pasta.name, 'nome': f'{nome}{uf}'})
    return regioes


@app.route('/')
def index():
    return render_template('index.html', regioes=regioes_disponiveis())

@app.route('/processar', methods=['POST'])
def processar_dados():
    try:
        file_geo = request.files.get('municipio_geojson')
        return jsonify(calcular_icff(
            request.files['pm25_csv'],
            request.files['focos_csv'],
            file_geo if file_geo and file_geo.filename != '' else None
        ))
    except Exception as e:
        return jsonify({"sucesso": False, "erro": str(e)}), 400

@app.route('/regiao/<regiao_id>')
def processar_regiao(regiao_id):
    if regiao_id not in {r['id'] for r in regioes_disponiveis()}:
        return jsonify({"sucesso": False, "erro": f"Região '{regiao_id}' não encontrada em data/."}), 404
    pasta = PASTA_DADOS / regiao_id
    geo = pasta / ARQUIVOS_REGIAO['geo']
    try:
        return jsonify(calcular_icff(
            pasta / ARQUIVOS_REGIAO['pm25'],
            pasta / ARQUIVOS_REGIAO['focos'],
            geo if geo.exists() else None
        ))
    except Exception as e:
        return jsonify({"sucesso": False, "erro": str(e)}), 400

if __name__ == '__main__':
    # FLASK_HOST=0.0.0.0 expõe o servidor na rede local para o app mobile.
    # O modo debug fica só no localhost: o depurador do Werkzeug não deve ficar acessível na rede.
    host = os.environ.get('FLASK_HOST', '127.0.0.1')
    app.run(host=host, debug=host == '127.0.0.1')

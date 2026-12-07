import os
import json
import numpy as np
import pandas as pd
import geopandas as gpd
from scipy.stats import pearsonr
from flask import Flask, render_template, request, jsonify

app = Flask(__name__)

# Libera o /processar para os apps desktop (Electron, origem file://) e mobile (Capacitor, http://localhost)
@app.after_request
def liberar_cors(resposta):
    resposta.headers['Access-Control-Allow-Origin'] = '*'
    return resposta

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/processar', methods=['POST'])
def processar_dados():
    try:
        file_pm25 = request.files['pm25_csv']
        file_focos = request.files['focos_csv']
        file_geo = request.files.get('municipio_geojson')

        # 1. Leitura e padronização do PM2.5 (SISAM)
        df_pm = pd.read_csv(file_pm25, sep=None, engine='python')
        # Ajuste os nomes das colunas conforme o CSV baixado do SISAM
        col_data_pm = [c for c in df_pm.columns if 'data' in c.lower()][0]
        col_val_pm = [c for c in df_pm.columns if 'pm25' in c.lower()][0]

        df_pm['data'] = pd.to_datetime(df_pm[col_data_pm]).dt.date
        pm_diario = df_pm.groupby('data')[col_val_pm].mean().reset_index()
        pm_diario.rename(columns={col_val_pm: 'pm25'}, inplace=True)

        # 2. Leitura e Estatística Zonal dos Focos (BDQueimadas)
        df_focos = pd.read_csv(file_focos, sep=None, engine='python')
        col_data_foco = [c for c in df_focos.columns if 'data' in c.lower()][0]
        df_focos['data'] = pd.to_datetime(df_focos[col_data_foco]).dt.date

        geojson_data = None
        if file_geo and file_geo.filename != '':
            gdf_mun = gpd.read_file(file_geo)
            gdf_focos = gpd.GeoDataFrame(
                df_focos,
                geometry=gpd.points_from_xy(df_focos['longitude'], df_focos['latitude']),
                crs="EPSG:4326"
            )
            # Filtro espacial (Estatística Zonal: pontos dentro do polígono)
            gdf_mun = gdf_mun.to_crs("EPSG:4326")
            focos_na_zona = gpd.sjoin(gdf_focos, gdf_mun, predicate='within')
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

        return jsonify({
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
        })

    except Exception as e:
        return jsonify({"sucesso": False, "erro": str(e)}), 400

if __name__ == '__main__':
    # FLASK_HOST=0.0.0.0 expõe o servidor na rede local para o app mobile.
    # O modo debug fica só no localhost: o depurador do Werkzeug não deve ficar acessível na rede.
    host = os.environ.get('FLASK_HOST', '127.0.0.1')
    app.run(host=host, debug=host == '127.0.0.1')

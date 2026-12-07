"""Gera o catálogo de camadas WMS do INPE para o frontend compartilhado (apps/web).

Lê o GetCapabilities do GeoServer do Programa Queimadas e grava
apps/web/js/camadas-wms.js (window.CAMADAS_WMS), carregado como script comum
para funcionar também via file:// no Electron.

Uso:
    python scripts/gerar_catalogo_wms.py                 # baixa o XML do INPE
    python scripts/gerar_catalogo_wms.py capabilities.xml  # usa um XML local
"""
import json
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

URL_WMS = 'https://data.inpe.br/queimadas/geoserver/ows'
URL_CAPABILITIES = URL_WMS + '?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities'
SAIDA = Path(__file__).resolve().parent.parent / 'apps' / 'web' / 'js' / 'camadas-wms.js'

NS = {'w': 'http://www.opengis.net/wms', 'x': 'http://www.w3.org/1999/xlink'}

# Camadas usadas como sobreposição de referência (checkbox), e não como camada temática
REFERENCIA = {
    'bdqueimadas:estados': 'Estados',
    'bdqueimadas:municipios': 'Municípios',
    'bdqueimadas:biomas_brasileiros': 'Biomas',
    'bdqueimadas:ti': 'Terras indígenas',
    'bdqueimadas:uc_f_nao_reservas': 'UCs federais',
    'bdqueimadas:uc_e_nao_reservas': 'UCs estaduais',
    'bdqueimadas:assentamentos': 'Assentamentos',
    'bdqueimadas:hidrografia': 'Hidrografia',
    'bdqueimadas:rodovias': 'Rodovias',
    'bdqueimadas:labels_municipios': 'Nomes dos municípios',
}


def categoria(nome):
    n = nome.split(':', 1)[1]
    if n.startswith(('RF', 'FireRisk')):
        return 'Risco de fogo'
    if n.startswith(('fumaca', 'ClearSky', 'clearsky')):
        return 'Fumaça e céu claro'
    if n.startswith(('GOES', 'ponto_atencao_goes')):
        return 'Satélite GOES'
    if n.startswith(('PREC', 'PREV_PREC', 'Precipitation', 'TEMP', 'Temperature',
                     'UR.', 'RelativeHumidity', 'NumberDaysWithoutRain')):
        return 'Meteorologia'
    return None


def ler_tempo(dim):
    """Converte a dimensão TIME do WMS em {padrao, min, max, periodo}."""
    valores = (dim.text or '').strip()
    padrao = (dim.get('default') or '')[:10]
    if '/' in valores:
        inicio, fim, periodo = valores.split('/')[:3]
        return {'padrao': padrao, 'min': inicio[:10], 'max': fim[:10], 'periodo': periodo}
    datas = [v.strip()[:10] for v in valores.split(',') if v.strip()]
    mensal = all(d.endswith('-01') for d in datas)
    return {'padrao': padrao, 'min': datas[0], 'max': datas[-1], 'periodo': 'P1M' if mensal else 'P1D'}


def main():
    if len(sys.argv) > 1:
        raiz = ET.parse(sys.argv[1]).getroot()
    else:
        with urllib.request.urlopen(URL_CAPABILITIES, timeout=120) as resp:
            raiz = ET.fromstring(resp.read())

    tematicas, referencia = [], []
    for camada in raiz.find('w:Capability/w:Layer', NS).iter('{%s}Layer' % NS['w']):
        nome = camada.findtext('w:Name', None, NS)
        if not nome:
            continue
        titulo = (camada.findtext('w:Title', '', NS) or nome).strip()
        dim_tempo = next((d for d in camada.findall('w:Dimension', NS) if d.get('name') == 'time'), None)

        if nome in REFERENCIA:
            referencia.append({'nome': nome, 'titulo': REFERENCIA[nome]})
        elif categoria(nome):
            tematicas.append({
                'nome': nome,
                'titulo': titulo,
                'categoria': categoria(nome),
                'consultavel': camada.get('queryable') == '1',
                'tempo': ler_tempo(dim_tempo) if dim_tempo is not None else None,
            })

    tematicas.sort(key=lambda c: (c['categoria'], c['titulo']))
    referencia.sort(key=lambda c: list(REFERENCIA).index(c['nome']))

    catalogo = {
        'url': URL_WMS,
        'gerado_em': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'tematicas': tematicas,
        'referencia': referencia,
    }
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(
        '// Gerado por scripts/gerar_catalogo_wms.py a partir do GetCapabilities do INPE. Não edite à mão.\n'
        'window.CAMADAS_WMS = ' + json.dumps(catalogo, ensure_ascii=False, indent=2) + ';\n',
        encoding='utf-8',
    )
    print(f'{len(tematicas)} camadas temáticas e {len(referencia)} de referência gravadas em {SAIDA}')


if __name__ == '__main__':
    main()

"""Baixa os dados das regiões de estudo para data/<regiao>/.

Para cada região gera três arquivos, prontos para carregar na aplicação:
  pm25_sisam.csv     PM2.5 diário do SISAM (previsão do dia, produto "Previsão" do SISAM, µg/m³)
  focos_bdq.csv      focos do BDQueimadas no estado do município, satélite de referência AQUA_M-T
  municipio.geojson  limite municipal da malha do IBGE

Fontes:
  SISAM        https://data.inpe.br/queimadas/sisam  (mesma API que alimenta o painel do site)
  BDQueimadas  https://dataserver-coids.inpe.br/queimadas/queimadas/focos/csv/mensal/Brasil/
  IBGE         https://servicodados.ibge.gov.br/api/v3/malhas/municipios/{codigo}

Uso:
    python scripts/baixar_dados_regioes.py
    python scripts/baixar_dados_regioes.py --cache-focos /caminho/para/csvs_mensais
"""
import argparse
import csv
import json
import time
import urllib.request
from datetime import date, timedelta
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent

INICIO = date(2024, 8, 1)
FIM = date(2024, 10, 31)
SATELITE_REFERENCIA = 'AQUA_M-T'

REGIOES = {
    'regiao_1': {'nome': 'Porto Velho', 'uf': 'RO', 'estado': 'RONDÔNIA', 'codigo': '1100205'},
    'regiao_2': {'nome': 'São José dos Campos', 'uf': 'SP', 'estado': 'SÃO PAULO', 'codigo': '3549904'},
}

URL_SISAM = 'https://data.inpe.br/queimadas/sisam/api/pollution/pm25?data={data}&forecast=forecast0'
URL_FOCOS = 'https://dataserver-coids.inpe.br/queimadas/queimadas/focos/csv/mensal/Brasil/focos_mensal_br_{ano}{mes:02d}.csv'
URL_IBGE = 'https://servicodados.ibge.gov.br/api/v3/malhas/municipios/{codigo}?formato=application/vnd.geo+json'


def baixar(url, destino=None, tentativas=3):
    for tentativa in range(1, tentativas + 1):
        try:
            with urllib.request.urlopen(url, timeout=600) as resp:
                if destino is None:
                    return resp.read()
                with open(destino, 'wb') as arq:
                    while bloco := resp.read(1 << 20):
                        arq.write(bloco)
                return None
        except OSError:
            if tentativa == tentativas:
                raise
            time.sleep(5 * tentativa)


def dias(inicio, fim):
    dia = inicio
    while dia <= fim:
        yield dia
        dia += timedelta(days=1)


def baixar_pm25():
    """Uma consulta por dia traz todos os municípios; guarda só os das regiões."""
    codigos = {int(r['codigo']): chave for chave, r in REGIOES.items()}
    linhas = {chave: [] for chave in REGIOES}
    for dia in dias(INICIO, FIM):
        resposta = json.loads(baixar(URL_SISAM.format(data=dia.isoformat())))
        for mun in resposta['pm25_data']['municipios']:
            chave = codigos.get(mun['CD_MUN'])
            if chave:
                linhas[chave].append([mun['data'], mun['CD_MUN'], mun['municipio'], REGIOES[chave]['uf'],
                                      mun['pm2_5_forecast_0']])
        print(f'  SISAM {dia}', end='\r', flush=True)
        time.sleep(0.3)  # não sobrecarregar o servidor do INPE
    print()
    for chave, registros in linhas.items():
        with open(RAIZ / 'data' / chave / 'pm25_sisam.csv', 'w', newline='', encoding='utf-8') as arq:
            escritor = csv.writer(arq)
            escritor.writerow(['data', 'codigo_ibge', 'municipio', 'uf', 'pm2_5_forecast_0'])
            escritor.writerows(registros)
        print(f'  {chave}: {len(registros)} dias de PM2.5')


def baixar_focos(cache):
    """Filtra os CSVs mensais do Brasil pelo estado de cada região e pelo satélite de referência.

    O recorte pelo limite do município fica para a estatística zonal da aplicação.
    """
    cache.mkdir(parents=True, exist_ok=True)
    estados = {r['estado']: chave for chave, r in REGIOES.items()}
    saidas, escritores = {}, {}
    meses = sorted({(d.year, d.month) for d in dias(INICIO, FIM)})
    for ano, mes in meses:
        arquivo = cache / f'focos_mensal_br_{ano}{mes:02d}.csv'
        if not arquivo.exists():
            print(f'  baixando {arquivo.name}…')
            baixar(URL_FOCOS.format(ano=ano, mes=mes), arquivo)
        with open(arquivo, newline='', encoding='utf-8') as arq:
            leitor = csv.DictReader(arq)
            for linha in leitor:
                chave = estados.get(linha['estado'].upper())
                if not chave or linha['satelite'] != SATELITE_REFERENCIA:
                    continue
                if not INICIO.isoformat() <= linha['data_hora_gmt'][:10] <= FIM.isoformat():
                    continue
                if chave not in escritores:
                    saidas[chave] = open(RAIZ / 'data' / chave / 'focos_bdq.csv', 'w', newline='', encoding='utf-8')
                    escritores[chave] = csv.writer(saidas[chave])
                    escritores[chave].writerow(['data_hora_gmt', 'latitude', 'longitude', 'satelite',
                                                'municipio', 'estado', 'bioma', 'frp'])
                escritores[chave].writerow([linha['data_hora_gmt'], linha['lat'], linha['lon'], linha['satelite'],
                                            linha['municipio'], linha['estado'], linha['bioma'], linha['frp']])
    for chave, arq in saidas.items():
        arq.close()
        total = sum(1 for _ in open(RAIZ / 'data' / chave / 'focos_bdq.csv', encoding='utf-8')) - 1
        print(f'  {chave}: {total} focos {SATELITE_REFERENCIA} no estado')


def baixar_limites():
    for chave, regiao in REGIOES.items():
        geojson = baixar(URL_IBGE.format(codigo=regiao['codigo']))
        (RAIZ / 'data' / chave / 'municipio.geojson').write_bytes(geojson)
        print(f'  {chave}: limite de {regiao["nome"]} ({regiao["codigo"]})')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--cache-focos', type=Path, default=RAIZ / 'data' / '_cache_bdqueimadas',
                        help='pasta onde ficam os CSVs mensais do Brasil (cerca de 1 GB)')
    args = parser.parse_args()

    for chave in REGIOES:
        (RAIZ / 'data' / chave).mkdir(parents=True, exist_ok=True)
    print(f'Período: {INICIO} a {FIM}')
    print('Limites municipais (IBGE)')
    baixar_limites()
    print('PM2.5 (SISAM)')
    baixar_pm25()
    print('Focos (BDQueimadas)')
    baixar_focos(args.cache_focos)


if __name__ == '__main__':
    main()

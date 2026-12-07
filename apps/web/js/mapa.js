// Mapa Leaflet com as camadas WMS do GeoServer do Programa Queimadas (INPE)
const Mapa = (() => {
    let mapa = null;
    let camadaTematica = null;
    let infoTematica = null;
    const camadasReferencia = {};

    // Camada para os resultados da análise ICFF (contorno e focos enviados pelo Flask)
    let grupoAnalise = null;

    function iniciar(idElemento) {
        mapa = L.map(idElemento, { zoomControl: true }).setView([-14.235, -51.925], 4);
        // Esri Light Gray: funciona sem chave de API e sem Referer (necessário no Electron via file://)
        L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
            attribution: 'Base &copy; Esri | Dados: INPE/Programa Queimadas',
            maxZoom: 16
        }).addTo(mapa);

        grupoAnalise = L.layerGroup().addTo(mapa);
        mapa.on('click', consultarPonto);
        return mapa;
    }

    function camadaWms(nome, opcoes = {}) {
        return L.tileLayer.wms(Config.WMS_URL, {
            layers: nome,
            format: 'image/png',
            transparent: true,
            version: '1.3.0',
            ...opcoes
        });
    }

    // data: 'AAAA-MM-DD' ou null para camadas sem dimensão de tempo
    function definirTematica(info, data, opacidade) {
        if (camadaTematica) mapa.removeLayer(camadaTematica);
        infoTematica = info;
        camadaTematica = camadaWms(info.nome, { opacity: opacidade, zIndex: 10 });
        if (data) camadaTematica.setParams({ time: `${data}T00:00:00Z` }, true);
        camadaTematica.addTo(mapa);
    }

    function definirData(data) {
        if (camadaTematica && data) camadaTematica.setParams({ time: `${data}T00:00:00Z` });
    }

    function definirOpacidade(opacidade) {
        if (camadaTematica) camadaTematica.setOpacity(opacidade);
    }

    function alternarReferencia(nome, visivel) {
        if (visivel) {
            camadasReferencia[nome] = camadasReferencia[nome] || camadaWms(nome, { zIndex: 20 });
            camadasReferencia[nome].addTo(mapa);
        } else if (camadasReferencia[nome]) {
            mapa.removeLayer(camadasReferencia[nome]);
        }
    }

    function urlLegenda(nome) {
        const params = new URLSearchParams({
            SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetLegendGraphic',
            FORMAT: 'image/png', LAYER: nome
        });
        return `${Config.WMS_URL}?${params}`;
    }

    // GetFeatureInfo da camada temática no ponto clicado
    async function consultarPonto(e) {
        if (!camadaTematica || !infoTematica.consultavel) return;

        const tamanho = mapa.getSize();
        const limites = mapa.getBounds();
        const crs = mapa.options.crs;
        const sw = crs.project(limites.getSouthWest());
        const ne = crs.project(limites.getNorthEast());
        const ponto = mapa.latLngToContainerPoint(e.latlng).round();

        const params = new URLSearchParams({
            SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetFeatureInfo',
            LAYERS: infoTematica.nome, QUERY_LAYERS: infoTematica.nome,
            CRS: 'EPSG:3857', BBOX: [sw.x, sw.y, ne.x, ne.y].join(','),
            WIDTH: tamanho.x, HEIGHT: tamanho.y, I: ponto.x, J: ponto.y,
            INFO_FORMAT: 'application/json', FEATURE_COUNT: 5
        });
        if (camadaTematica.wmsParams.time) params.set('TIME', camadaTematica.wmsParams.time);

        const popup = L.popup().setLatLng(e.latlng).setContent('Consultando…').openOn(mapa);
        try {
            const resposta = await fetch(`${Config.WMS_URL}?${params}`);
            const dados = await resposta.json();
            popup.setContent(montarPopup(dados));
        } catch (erro) {
            popup.setContent('Não foi possível consultar o INPE agora.');
        }
    }

    function escapar(texto) {
        const div = document.createElement('div');
        div.textContent = String(texto);
        return div.innerHTML;
    }

    function montarPopup(dados) {
        const titulo = `<strong>${escapar(infoTematica.titulo)}</strong>`;
        if (!dados.features || dados.features.length === 0) {
            return `${titulo}<br>Sem dado neste ponto.`;
        }
        const linhas = Object.entries(dados.features[0].properties)
            .map(([chave, valor]) => `<tr><td>${chave === 'GRAY_INDEX' ? 'Valor' : escapar(chave)}</td><td>${escapar(valor)}</td></tr>`)
            .join('');
        return `<div class="popup-info">${titulo}<table>${linhas}</table></div>`;
    }

    function mostrarAnalise(mapaData, corStatus) {
        grupoAnalise.clearLayers();

        if (mapaData.geojson) {
            const contorno = L.geoJSON(mapaData.geojson, {
                style: { color: corStatus, weight: 2, fillOpacity: 0.15 }
            }).addTo(grupoAnalise);
            mapa.fitBounds(contorno.getBounds());
        }

        mapaData.pontos.forEach(pt => {
            L.circleMarker([pt.latitude, pt.longitude], {
                radius: 4,
                fillColor: '#ff3300',
                color: '#990000',
                weight: 1,
                opacity: 0.8,
                fillOpacity: 0.7
            }).addTo(grupoAnalise);
        });

        if (!mapaData.geojson && mapaData.pontos.length > 0) {
            mapa.setView([mapaData.pontos[0].latitude, mapaData.pontos[0].longitude], 9);
        }
    }

    // Necessário quando o painel muda de tamanho (ex.: abrir/fechar no celular)
    function recalcularTamanho() {
        if (mapa) mapa.invalidateSize();
    }

    return {
        iniciar, definirTematica, definirData, definirOpacidade,
        alternarReferencia, urlLegenda, mostrarAnalise, recalcularTamanho
    };
})();

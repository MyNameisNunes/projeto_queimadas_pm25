// Inicialização do Mapa Leaflet
const map = L.map('map').setView([-14.235, -51.925], 4);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Base &copy; Esri',
    maxZoom: 16
}).addTo(map);

let layerGroup = L.layerGroup().addTo(map);
let chartInstance = null;

document.getElementById('uploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const response = await fetch('/processar', { method: 'POST', body: formData });
    mostrarResultado(await response.json(), 'Arquivos enviados');
});

// Regiões de estudo em data/: o indicador é calculado ao carregar, inclusive ao abrir a página
const selRegiao = document.getElementById('selRegiao');
if (selRegiao) {
    const carregarRegiao = async () => {
        const response = await fetch(`/regiao/${encodeURIComponent(selRegiao.value)}`);
        mostrarResultado(await response.json(), selRegiao.selectedOptions[0].textContent);
    };
    document.getElementById('btnRegiao').addEventListener('click', carregarRegiao);
    selRegiao.addEventListener('change', carregarRegiao);
    carregarRegiao();
}

function mostrarResultado(data, titulo) {
    if (!data.sucesso) {
        alert('Erro ao processar arquivos: ' + data.erro);
        return;
    }
    const datas = data.serie_temporal.datas;
    document.getElementById('tituloResultado').textContent =
        `${titulo} · ${datas[0]} a ${datas[datas.length - 1]} (${datas.length} dias)`;

    atualizarKPIs(data.kpis);
    atualizarMapa(data.mapa, data.kpis.status.cor);
    atualizarGrafico(data.serie_temporal);
}

function atualizarKPIs(kpis) {
    document.getElementById('kpiSection').style.display = 'flex';
    document.getElementById('valCriticidade').innerText = kpis.escore_criticidade;

    const badge = document.getElementById('badgeNivel');
    badge.innerText = kpis.status.nivel;
    badge.style.backgroundColor = kpis.status.cor;
    document.getElementById('cardCriticidade').style.borderLeftColor = kpis.status.cor;

    document.getElementById('valCorrelacao').innerText = kpis.correlacao_r;
    // p-valor arredondado em 4 casas: 0 significa abaixo de 0.0001
    document.getElementById('valPvalor').innerText = `p-valor: ${kpis.p_valor === 0 ? '< 0.0001' : kpis.p_valor}`;
    document.getElementById('valPm25').innerText = `${kpis.media_pm25} / ${kpis.max_pm25} µg/m³`;
    document.getElementById('valFocos').innerText = kpis.total_focos;
}

function atualizarMapa(mapaData, corStatus) {
    layerGroup.clearLayers();

    if (mapaData.geojson) {
        const geoLayer = L.geoJSON(mapaData.geojson, {
            style: { color: corStatus, weight: 2, fillOpacity: 0.15 }
        }).addTo(layerGroup);
        map.fitBounds(geoLayer.getBounds());
    }

    mapaData.pontos.forEach(pt => {
        L.circleMarker([pt.latitude, pt.longitude], {
            radius: 4,
            fillColor: '#ff3300',
            color: '#990000',
            weight: 1,
            opacity: 0.8,
            fillOpacity: 0.7
        }).addTo(layerGroup);
    });

    if (!mapaData.geojson && mapaData.pontos.length > 0) {
        map.setView([mapaData.pontos[0].latitude, mapaData.pontos[0].longitude], 9);
    }
}

function atualizarGrafico(serie) {
    const ctx = document.getElementById('temporalChart').getContext('2d');
    if (chartInstance) chartInstance.destroy();

    chartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: serie.datas,
            datasets: [
                {
                    type: 'line',
                    label: 'PM2.5 Médio (µg/m³)',
                    data: serie.pm25,
                    borderColor: '#0d6efd',
                    backgroundColor: 'rgba(13, 110, 253, 0.1)',
                    borderWidth: 2,
                    yAxisID: 'y1',
                    tension: 0.3
                },
                {
                    type: 'bar',
                    label: 'Focos de Calor (qtd)',
                    data: serie.focos,
                    backgroundColor: 'rgba(220, 53, 69, 0.6)',
                    yAxisID: 'y'
                }
            ]
        },
        options: {
            responsive: true,
            interaction: { mode: 'index', intersect: false },
            scales: {
                y: { type: 'linear', position: 'left', title: { display: true, text: 'Focos de Calor' } },
                y1: { type: 'linear', position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'PM2.5 (µg/m³)' } }
            }
        }
    });
}

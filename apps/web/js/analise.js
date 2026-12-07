// Porte do dashboard Flask (static/js/app.js): calcula o ICFF no navegador com js/icff.js
const Analise = (() => {
    let grafico = null;

    function iniciar() {
        document.getElementById('formAnalise').addEventListener('submit', enviar);
    }

    async function enviar(e) {
        e.preventDefault();
        const form = e.target;
        const botao = document.getElementById('btnCalcular');
        const arquivo = nome => form.elements[nome].files[0];

        definirStatus('Processando…');
        botao.disabled = true;
        try {
            const geojson = arquivo('municipio_geojson');
            const data = ICFF.calcular({
                pm25Texto: await arquivo('pm25_csv').text(),
                focosTexto: await arquivo('focos_csv').text(),
                geojsonTexto: geojson ? await geojson.text() : null
            });
            definirStatus('');
            atualizarKPIs(data.kpis);
            Mapa.mostrarAnalise(data.mapa, data.kpis.status.cor);
            atualizarGrafico(data.serie_temporal);
        } catch (erro) {
            definirStatus('Erro ao processar arquivos: ' + erro.message, true);
        } finally {
            botao.disabled = false;
        }
    }

    function definirStatus(texto, erro = false) {
        const el = document.getElementById('txtStatus');
        el.textContent = texto;
        el.classList.toggle('erro', erro);
    }

    function atualizarKPIs(kpis) {
        document.getElementById('resultado').hidden = false;
        document.getElementById('valCriticidade').textContent = kpis.escore_criticidade;

        const selo = document.getElementById('seloNivel');
        selo.textContent = kpis.status.nivel;
        selo.style.backgroundColor = kpis.status.cor;
        document.getElementById('kpiCriticidade').style.borderLeftColor = kpis.status.cor;

        document.getElementById('valCorrelacao').textContent = kpis.correlacao_r;
        // p-valor arredondado em 4 casas: 0 significa abaixo de 0.0001
        document.getElementById('valPvalor').textContent = `p-valor: ${kpis.p_valor === 0 ? '< 0.0001' : kpis.p_valor}`;
        document.getElementById('valPm25').textContent = `${kpis.media_pm25} / ${kpis.max_pm25}`;
        document.getElementById('valFocos').textContent = kpis.total_focos;
    }

    function atualizarGrafico(serie) {
        const ctx = document.getElementById('graficoTemporal').getContext('2d');
        if (grafico) grafico.destroy();

        grafico = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: serie.datas,
                datasets: [
                    {
                        type: 'line',
                        label: 'PM2.5 (µg/m³)',
                        data: serie.pm25,
                        borderColor: '#0d6efd',
                        backgroundColor: 'rgba(13, 110, 253, 0.1)',
                        borderWidth: 2,
                        yAxisID: 'y1',
                        tension: 0.3
                    },
                    {
                        type: 'bar',
                        label: 'Focos (qtd)',
                        data: serie.focos,
                        backgroundColor: 'rgba(220, 53, 69, 0.6)',
                        yAxisID: 'y'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                scales: {
                    y: { type: 'linear', position: 'left', title: { display: true, text: 'Focos' } },
                    y1: { type: 'linear', position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'PM2.5' } }
                }
            }
        });
    }

    return { iniciar };
})();

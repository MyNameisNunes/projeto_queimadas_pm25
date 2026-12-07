// Liga a interface às camadas do catálogo WMS e à análise ICFF
(() => {
    const catalogo = window.CAMADAS_WMS;
    const CAMADA_INICIAL = 'dados-meteorologicos:FireRisk';

    const selCamada = document.getElementById('selCamada');
    const inpData = document.getElementById('inpData');
    const campoData = document.getElementById('campoData');
    const txtPeriodo = document.getElementById('txtPeriodo');
    const inpOpacidade = document.getElementById('inpOpacidade');
    const outOpacidade = document.getElementById('outOpacidade');
    const imgLegenda = document.getElementById('imgLegenda');

    Mapa.iniciar('mapa');
    Analise.iniciar();

    // Camadas temáticas agrupadas por categoria
    const grupos = {};
    catalogo.tematicas.forEach(c => {
        if (!grupos[c.categoria]) {
            grupos[c.categoria] = document.createElement('optgroup');
            grupos[c.categoria].label = c.categoria;
            selCamada.appendChild(grupos[c.categoria]);
        }
        grupos[c.categoria].appendChild(new Option(c.titulo, c.nome));
    });
    selCamada.value = CAMADA_INICIAL;

    // Camadas de referência (checkbox)
    const listaReferencia = document.getElementById('listaReferencia');
    catalogo.referencia.forEach(c => {
        const rotulo = document.createElement('label');
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.addEventListener('change', () => Mapa.alternarReferencia(c.nome, check.checked));
        rotulo.append(check, c.titulo);
        listaReferencia.appendChild(rotulo);
    });

    document.getElementById('txtCatalogo').textContent =
        `Catálogo de camadas gerado em ${catalogo.gerado_em.slice(0, 10)}.`;

    function camadaSelecionada() {
        return catalogo.tematicas.find(c => c.nome === selCamada.value);
    }

    // Camadas mensais usam <input type="month">; a data enviada ao WMS é sempre o dia 1
    function dataSelecionada(info) {
        if (!info.tempo || !inpData.value) return null;
        return info.tempo.periodo === 'P1M' ? `${inpData.value}-01` : inpData.value;
    }

    function configurarData(info) {
        campoData.hidden = !info.tempo;
        if (!info.tempo) return;

        const mensal = info.tempo.periodo === 'P1M';
        const corte = d => (mensal ? d.slice(0, 7) : d);
        inpData.type = mensal ? 'month' : 'date';
        inpData.min = corte(info.tempo.min);
        inpData.max = corte(info.tempo.max);
        inpData.value = corte(info.tempo.padrao || info.tempo.max);
        txtPeriodo.textContent = `Disponível de ${inpData.min} a ${inpData.max}` +
            (mensal ? ' (mensal)' : ' (diário)');
    }

    function trocarCamada() {
        const info = camadaSelecionada();
        configurarData(info);
        Mapa.definirTematica(info, dataSelecionada(info), inpOpacidade.value / 100);
        imgLegenda.src = Mapa.urlLegenda(info.nome);
    }

    selCamada.addEventListener('change', trocarCamada);
    inpData.addEventListener('change', () => Mapa.definirData(dataSelecionada(camadaSelecionada())));
    inpOpacidade.addEventListener('input', () => {
        outOpacidade.textContent = `${inpOpacidade.value}%`;
        Mapa.definirOpacidade(inpOpacidade.value / 100);
    });

    // Abas
    document.querySelectorAll('.aba').forEach(aba => {
        aba.addEventListener('click', () => {
            document.querySelectorAll('.aba, .conteudo-aba').forEach(el => el.classList.remove('ativa'));
            aba.classList.add('ativa');
            document.getElementById(aba.dataset.aba).classList.add('ativa');
        });
    });

    // Painel recolhível no celular
    const painel = document.getElementById('painel');
    document.getElementById('btnPainel').addEventListener('click', () => {
        painel.classList.toggle('recolhido');
        setTimeout(Mapa.recalcularTamanho, 300);
    });

    trocarCamada();
})();

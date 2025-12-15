export class FreightView {
    constructor() {
        this.map = L.map('map').setView([-15.7, -47.8], 4);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(this.map);
        this.layers = {
            ida: L.layerGroup().addTo(this.map),
            volta: L.layerGroup().addTo(this.map),
            markers: L.layerGroup().addTo(this.map),
            preview: L.layerGroup().addTo(this.map),
            rota: L.layerGroup().addTo(this.map)
        };
        this.dataTable = null;
        this.iniciarResizer();
        window.addEventListener('resize', () => { setTimeout(() => this.atualizarMapa(), 200); });

        const tabEl = document.querySelector('button[data-bs-target="#data-pane"]');
        if (tabEl) tabEl.addEventListener('shown.bs.tab', () => { if (this.dataTable) this.dataTable.columns.adjust().draw(); });
        const tabRes = document.querySelector('button[data-bs-target="#result-pane"]');
        if (tabRes) tabRes.addEventListener('shown.bs.tab', () => { this.atualizarMapa(); });
    }

    setText(id, text) { const el = document.getElementById(id); if (el) el.innerText = text; }
    getSafeVal(id, def) { const el = document.getElementById(id); if (!el) return def; return parseFloat(el.value) || def; }

    preencherConfig(config, frota) {
        if (config) {
            const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
            setVal('origemInput', config.origem || '');
            setVal('dieselPrice', config.diesel || 6.20);
            setVal('radiusInput', config.radius || 300);
            setVal('unloadTime', config.unload || 30);
            const check = document.getElementById('returnToOrigin');
            if (check) check.checked = (config.roundtrip !== false);
        }
        this.renderizarTabelaFrota(frota);
    }

    obterConfigGlobal() {
        return {
            dieselPrice: this.getSafeVal('dieselPrice', 6.20),
            unloadTime: this.getSafeVal('unloadTime', 30),
            radiusKm: this.getSafeVal('radiusInput', 300),
            roundtrip: document.getElementById('returnToOrigin') ? document.getElementById('returnToOrigin').checked : true
        };
    }

    renderizarTabelaDados(dados) {
        if ($.fn.DataTable.isDataTable('#dataTable')) $('#dataTable').DataTable().destroy();
        const tbody = document.querySelector('#dataTable tbody');
        if (!tbody) return;
        tbody.innerHTML = '';
        dados.forEach(d => {
            const ag = d.agendado ? `<span class="badge bg-warning text-dark">Sim</span>` : '';
            const tr = document.createElement('tr');
            tr.innerHTML = `<td>${d.pedido}</td><td><small>${d.cliente.substr(0, 15)}</small></td><td>${d.cidade}/${d.uf}</td><td>${d.bairro}</td><td>${d.peso.toLocaleString()}kg</td><td>${ag}</td><td>${d.status}</td>`;
            tbody.appendChild(tr);
        });

        this.dataTable = $('#dataTable').DataTable({
            language: { "sSearch": "Pesquisar", "sInfo": "Mostrando _START_ a _END_", "oPaginate": { "sNext": ">", "sPrevious": "<" } },
            pageLength: 25, scrollX: true, autoWidth: false
        });
        this.setText('totalPedidosBadge', `${dados.length}`);
    }

    renderizarBacklog(backlog, qtdRotas) {
        const container = document.getElementById('backlogContainer');
        if (!container) return;
        container.innerHTML = '';
        this.setText('backlogBadge', backlog.length > 0 ? `${backlog.length}` : '0');

        if (backlog.length === 0) {
            container.innerHTML = `<div class="text-center text-muted mt-5 opacity-50"><i class="fas fa-check-circle fa-3x mb-3"></i><p class="small">Nenhum pedido pendente.</p></div>`;
            return;
        }

        let html = `<div class="table-responsive"><table class="table table-hover table-sm small align-middle">
            <thead class="table-danger"><tr><th>Pedido</th><th>Cliente</th><th>Cidade</th><th>Peso</th><th class="text-center">Alocar na Rota</th></tr></thead><tbody>`;

        backlog.forEach((p, i) => {
            html += `<tr>
                    <td><strong>${p.pedido}</strong></td>
                    <td>${p.cliente.substr(0, 12)}</td>
                    <td>${p.cidade}</td>
                    <td>${p.peso}kg</td>
                    <td class="text-center" style="width: 150px;">
                        <div class="input-group input-group-sm">
                            <input type="number" class="form-control route-selector" placeholder="#" min="1" max="${qtdRotas}" id="manualRoute_${i}">
                            <button class="btn btn-primary btn-manual-add" data-ped-idx="${i}" title="Incluir"><i class="fas fa-plus"></i></button>
                        </div>
                    </td>
                </tr>`;
        });
        html += `</tbody></table></div>`;
        container.innerHTML = html;
    }

    renderizarResultados(res) {
        const div = document.getElementById('resultsContainer');
        if (!div) return; div.innerHTML = ''; if (!res) return;

        div.innerHTML = `<div class="alert alert-light border shadow-sm small py-2 mb-3 d-flex justify-content-between"><span><strong>${res.viagens.length}</strong> Rotas</span><span class="text-danger fw-bold">${res.backlog.length} Pendentes</span></div>`;

        res.viagens.forEach((v, idx) => {
            const p = v.ocupacaoPct; const cor = p > 90 ? 'bg-success' : (p > 70 ? 'bg-primary' : 'bg-warning');

            // --- ATUALIZAÇÃO VISUAL: INCLUÍDO CIDADE ---
            let listaHtml = `<div class="trip-details bg-light p-2 rounded"><small class="text-muted fw-bold d-block mb-1">Entregas (${v.destinos.length}):</small><ul class="list-unstyled mb-0 mt-1 small">`;
            v.destinos.forEach((d, i) => {
                const icon = d.agendado ? '<i class="fas fa-clock text-warning" title="Agendado"></i> ' : '';
                listaHtml += `
                    <li class="d-flex justify-content-between align-items-center border-bottom py-1">
                        <div class="text-truncate" style="max-width: 160px; line-height: 1.2;">
                            <span class="fw-bold">${icon} ${d.pedido}</span><br>
                            <span class="text-muted small">${d.cliente.substr(0, 15)}</span><br>
                            <span class="x-small text-primary"><i class="fas fa-map-marker-alt"></i> ${d.cidade}</span>
                        </div>
                        <div class="text-end">
                            <span class="badge bg-secondary p-1 me-1">${d.peso}kg</span>
                            <i class="fas fa-trash-alt btn-remove-order text-danger" data-trip="${idx}" data-ped="${i}" style="cursor:pointer" title="Remover"></i>
                        </div>
                    </li>`;
            });
            listaHtml += `</ul></div>`;

            const botoes = `<div class="row g-2 mt-2"><div class="col-6"><button class="btn btn-outline-dark btn-sm w-100 btn-print" data-idx="${idx}"><i class="fas fa-print"></i> PDF</button></div><div class="col-6"><button class="btn btn-outline-success btn-sm w-100 btn-maps" data-idx="${idx}"><i class="fas fa-map-location-dot"></i> Maps</button></div></div>`;

            div.innerHTML += `<div class="card mb-3 trip-card border-0 shadow-sm" data-idx="${idx}"><div class="card-body p-3"><div class="d-flex justify-content-between align-items-center mb-2"><span class="badge bg-dark"><i class="fas fa-truck me-1"></i> ${v.veiculo.tipo}</span><small class="text-secondary fw-bold">Rota #${idx + 1}</small></div><div class="d-flex justify-content-between small text-muted mb-1"><span>Score: ${v.score.toFixed(1)}</span><span>${v.pesoTotal.toLocaleString()} kg</span></div><div class="progress mb-2" style="height: 5px;"><div class="progress-bar ${cor}" style="width: ${p}%"></div></div><div class="d-flex justify-content-between align-items-center small"><span class="text-muted">${v.rota ? v.rota.distKm.toFixed(0) : 0} km</span><span class="text-success fw-bold">R$ ${v.rota ? v.rota.custoTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : 0}</span></div>${botoes}${listaHtml}</div></div>`;
        });

        this.renderizarBacklog(res.backlog, res.viagens.length);
        if (res.backlog.length > 0) div.innerHTML += `<div class="card bg-danger bg-opacity-10 border-danger p-2 text-center text-danger small fw-bold mb-3">${res.backlog.length} pedidos sem frota.</div>`;

        const tabEl = document.querySelector('#result-tab'); if (tabEl) new bootstrap.Tab(tabEl).show();
    }

    desenharRota(v) {
        this.layers.rota.clearLayers(); this.layers.ida.clearLayers(); this.layers.volta.clearLayers(); this.layers.markers.clearLayers();
        if (v.rota && v.rota.geometryIda) { L.geoJSON(v.rota.geometryIda, { style: { color: '#0d6efd', weight: 5, opacity: 0.9 } }).addTo(this.layers.ida); }
        if (v.rota && v.rota.geometryVolta) { L.geoJSON(v.rota.geometryVolta, { style: { color: '#198754', weight: 4, dashArray: '10, 10', opacity: 0.8 } }).addTo(this.layers.volta); }
        L.marker([v.origem.lat, v.origem.lon]).bindPopup('<b>CD Origem</b>').addTo(this.layers.markers);
        v.destinos.forEach((d, i) => { const color = d.agendado ? '#ffc107' : '#dc3545'; L.circleMarker([d.lat, d.lon], { radius: 7, color: '#fff', fillColor: color, fillOpacity: 1, weight: 2 }).bindPopup(`<b>${d.cliente}</b><br>Ped: ${d.pedido}<br>${d.cidade}`).addTo(this.layers.markers); });
        const info = document.getElementById('routeInfoCard'); if (info) { info.classList.remove('d-none'); this.setText('overlayVehicle', v.veiculo.tipo); this.setText('overlayWeight', `${v.pesoTotal.toLocaleString()}kg (${v.ocupacaoPct.toFixed(0)}%)`); if (v.rota) { this.setText('overlayDist', `${v.rota.distKm.toFixed(1)} km`); this.setText('overlayDiesel', `R$ ${v.rota.custoDiesel.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`); this.setText('overlayToll', `R$ ${v.rota.custoPedagio.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`); this.setText('overlayCost', `R$ ${v.rota.custoTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`); } }
        this.atualizarMapa();
    }

    imprimirManifesto(viagem, idx) {
        let linhas = '';
        viagem.destinos.forEach((d, i) => { linhas += `<tr style="border-bottom:1px solid #eee"><td style="padding:5px">${i + 1}</td><td style="padding:5px"><b>${d.cliente}</b><br>${d.endereco}</td><td style="padding:5px">${d.pedido}</td><td style="padding:5px">${d.cidade}</td><td style="padding:5px">${d.peso}kg</td></tr>`; });
        const win = window.open('', '', 'width=800,height=600'); win.document.write(`<html><head><title>Manifesto</title><style>body{font-family:sans-serif}table{width:100%;border-collapse:collapse}th{text-align:left;background:#f0f0f0}</style></head><body><h2>Manifesto de Carga #${idx + 1}</h2><p>Veículo: ${viagem.veiculo.tipo}</p><table><thead><tr><th>#</th><th>Cliente</th><th>Pedido</th><th>Cidade</th><th>Peso</th></tr></thead><tbody>${linhas}</tbody></table></body></html>`); win.document.close(); win.print();
    }

    gerarLinkMaps(viagem) { const baseUrl = "https://www.google.com/maps/dir/?api=1"; const origin = `&origin=${viagem.origem.lat},${viagem.origem.lon}`; const destination = `&destination=${viagem.origem.lat},${viagem.origem.lon}`; const waypoints = `&waypoints=${viagem.destinos.map(d => `${d.lat},${d.lon}`).join('|')}`; return `${baseUrl}${origin}${destination}${waypoints}&travelmode=driving`; }
    renderizarTabelaFrota(frota) { const tbody = document.getElementById('fleetTableBody'); if (!tbody) return; tbody.innerHTML = ''; frota.forEach((v, idx) => { const tr = document.createElement('tr'); tr.innerHTML = `<td class="text-start ps-3 fw-bold small">${v.tipo}</td><td>${v.capKg}</td><td><input type="number" class="fleet-input qty-input" data-idx="${idx}" value="${v.qtd}" min="0"></td><td><input type="number" class="fleet-input stops-input" data-idx="${idx}" value="${v.maxStops}" min="1"></td>`; tbody.appendChild(tr); }); }
    obterConfigFrota(frotaBase) { const nova = JSON.parse(JSON.stringify(frotaBase)); document.querySelectorAll('.qty-input').forEach(i => nova[i.dataset.idx].qtd = parseInt(i.value) || 0); document.querySelectorAll('.stops-input').forEach(i => nova[i.dataset.idx].maxStops = parseInt(i.value) || 1); return nova; }
    iniciarResizer() { const sidebar = document.getElementById('sidebar'); const dragbar = document.getElementById('dragbar'); let isDragging = false; if (!dragbar) return; dragbar.addEventListener('mousedown', (e) => { isDragging = true; document.body.style.cursor = 'col-resize'; e.preventDefault(); }); document.addEventListener('mousemove', (e) => { if (!isDragging) return; let newWidth = e.clientX; if (newWidth < 300) newWidth = 300; if (newWidth > window.innerWidth * 0.6) newWidth = window.innerWidth * 0.6; sidebar.style.width = `${newWidth}px`; this.map.invalidateSize(); }); document.addEventListener('mouseup', () => { if (isDragging) { isDragging = false; document.body.style.cursor = 'default'; this.map.invalidateSize(); } }); }
    atualizarMapa() { setTimeout(() => { this.map.invalidateSize(); if (this.layers.ida.getLayers().length > 0) { const bounds = this.layers.ida.getLayers()[0].getBounds(); if (this.layers.volta.getLayers().length > 0) bounds.extend(this.layers.volta.getLayers()[0].getBounds()); this.map.fitBounds(bounds, { padding: [50, 50] }); } else if (this.layers.preview.getLayers().length > 0) { const group = new L.featureGroup(this.layers.preview.getLayers()); this.map.fitBounds(group.getBounds(), { padding: [50, 50] }); } }, 300); }
    adicionarPontoPreview(item) { L.circleMarker([item.lat, item.lon], { radius: 4, color: '#6c757d', fillColor: '#adb5bd', fillOpacity: 0.6, weight: 1 }).bindPopup(`<b>${item.cliente}</b>`).addTo(this.layers.preview); }
    limparPreview() { this.layers.preview.clearLayers(); this.layers.ida.clearLayers(); this.layers.volta.clearLayers(); this.layers.markers.clearLayers(); this.layers.rota.clearLayers(); }
    focarMapaNosPontos() { const group = new L.featureGroup(this.layers.preview.getLayers()); if (group.getLayers().length > 0) this.map.fitBounds(group.getBounds(), { padding: [50, 50] }); }
    configurarAutocomplete(input, listId, searchFn) { const list = document.getElementById(listId); let timeout; input.addEventListener('input', () => { clearTimeout(timeout); if (input.value.length < 3) { list.style.display = 'none'; return; } timeout = setTimeout(async () => { const res = await searchFn(input.value); list.innerHTML = ''; if (res) { const li = document.createElement('li'); li.className = 'list-group-item'; li.innerText = res.display_name || input.value; li.onclick = () => { input.value = res.display_name || input.value; list.style.display = 'none'; }; list.appendChild(li); list.style.display = 'block'; } }, 500); }); document.addEventListener('click', e => { if (e.target !== input) list.style.display = 'none'; }); }
    setLoading(active, txt = "Calculando") { const btn = document.getElementById('btnCalcular'); const status = document.getElementById('loadingStatus'); if (btn) { btn.disabled = active; btn.innerHTML = active ? `<span class="spinner-border spinner-border-sm me-2"></span>` : `<i class="fas fa-brain me-2"></i> Roteirizar Inteligente`; } if (active && status) status.innerText = txt; }
    atualizarProgresso(pct) { document.getElementById('progressArea').classList.remove('d-none'); const bar = document.getElementById('progressBar'); const txt = document.getElementById('progressText'); if (bar) bar.style.width = `${pct}%`; if (txt) txt.innerText = `${pct}%`; if (pct >= 100) setTimeout(() => document.getElementById('progressArea').classList.add('d-none'), 1500); }
    showToast(msg) { const toastEl = document.getElementById('liveToast'); const msgEl = document.getElementById('toastMessage'); if (toastEl && msgEl) { msgEl.innerText = msg; const toast = new bootstrap.Toast(toastEl); toast.show(); } else { alert(msg); } }
    obterDadosFiltrados(all) { if (!this.dataTable) return all; const rows = this.dataTable.rows({ filter: 'applied' }).data().toArray(); const ids = new Set(rows.map(r => String(r[0]))); return all.filter(d => ids.has(String(d.pedido))); }
    destacarCard(idx) { document.querySelectorAll('.trip-card').forEach(c => c.classList.remove('active')); const card = document.querySelector(`.trip-card[data-idx="${idx}"]`); if (card) { card.classList.add('active'); card.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }
}
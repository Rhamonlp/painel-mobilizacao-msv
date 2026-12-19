(function () {
  const H = (window.MSV = window.MSV || {});
  const FILTER_KEYS = ['f_setor', 'f_funcao', 'f_status', 'f_uf', 'f_indic', 'f_tipo', 'f_de', 'f_ate'];
  H.sort = {};
  H.gran = 'dia';
  H.sync = {last: null, wasBusy: true};

  // ---------- formatação ----------
  const isD = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);
  H.hoje = () => new Date().toLocaleDateString('sv-SE');
  H.fd = (v) => (isD(v) ? v.slice(8, 10) + '/' + v.slice(5, 7) + '/' + v.slice(2, 4) : v == null || v === '' ? '—' : String(v));
  H.fmt = (v, f) => {
    if (v == null || v === '' || (typeof v === 'number' && !isFinite(v))) return '—';
    if (f === 'int') return typeof v === 'number' ? Math.round(v).toLocaleString('pt-BR') : String(v);
    if (f === 'pct') return typeof v === 'number' ? (v * 100).toLocaleString('pt-BR', {maximumFractionDigits: 0}) + '%' : String(v);
    if (f === 'dias') return typeof v === 'number' ? v.toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' d' : String(v);
    if (f === 'date') return H.fd(v);
    if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
    return String(v);
  };
  H.pill = (v) => {
    const s = String(v == null ? '' : v);
    if (/^(Prazo vencido|Faltam candidatos)$/.test(s)) return 'bad';
    if (s === 'Coberta pelo processo') return 'warn';
    if (s === 'Meta atingida') return 'ok';
    if (/cliente/i.test(s)) return 'client';
    if (/^(Crítico|Alta|Atrasado – sem exame|NÃO TEM|REPROVADO)/.test(s)) return 'bad';
    if (/^(Atrasado|Solicitação atrasada|Realizado – aguardando ASO|PAREX|Média)/.test(s)) return 'late';
    if (/^(Atenção|Previsto para hoje|Solicitar hoje|Aguardando|Pendente|Comprada|Em viagem|Em treinamento|Agendado|Solicitada|A validar)/.test(s)) return 'warn';
    if (/^(Normal|No prazo|Chegou|Concluído|Liberado|LIBERADO|Realizado – contratado|Local|Viagem concluída|APROVADO|Baixa|Aprovado)/.test(s)) return 'ok';
    return 'info';
  };
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v); }
    for (const k of kids) if (k != null) e.append(k);
    return e;
  };
  const msg = (status, text) => el('div', {class: 'px-note', style: 'padding:24px;text-align:center'},
    text || (status === 'loading' ? 'Carregando a planilha…' : status === 'error' ? 'Não foi possível ler a planilha. Veja o aviso de conexão no topo.' : status === 'connect' || status === 'declined' ? 'Aguardando autorização do Google Drive.' : '—'));

  // ---------- listas e filtros de tabela ----------
  const ativo = (c) => !c.desistente;
  H.LISTS = {
    em_processo: ['Colaboradores em processo de mobilização', (c) => ativo(c) && !c.lib],
    chegaram: ['Colaboradores que já chegaram em Minaçu', (c) => ativo(c) && c.chegou],
    nao_chegaram: ['Colaboradores que ainda não chegaram', (c) => ativo(c) && !c.lib && !c.chegou],
    aguard_exame: ['Aguardando exame admissional', (c) => ativo(c) && !c.exame && c.dias_aguard_exame != null],
    aguard_trein: ['Exame feito, aguardando treinamento', (c) => ativo(c) && c.exame && ['Aguardando contratação', 'Aguardando início', 'Sem cronograma'].includes(c.sit_trein)],
    cracha_pendente: ['Solicitação de crachá pendente (PAREX)', (c) => ativo(c) && c.resp_cracha === 'PAREX' && /atrasada|hoje/.test(c.sit_cracha)],
    cracha_cliente: ['Crachá aguardando o cliente', (c) => ativo(c) && c.resp_cracha === 'Cliente'],
    cracha_liberado: ['Crachás liberados', (c) => ativo(c) && !!c.lib],
    criticos: ['Processos atrasados ou críticos', (c) => ativo(c) && (c.gargalo === 'Atrasado' || c.gargalo === 'Crítico')],
    previstas_vencidas: ['Chegadas previstas até ontem', (c) => ativo(c) && c.tipo_mob !== 'Local (Minaçu)' && c.chegada_prev && c.chegada_prev < H.hoje()],
    confirmadas: ['Chegadas previstas até ontem e confirmadas', (c) => ativo(c) && c.tipo_mob !== 'Local (Minaçu)' && c.chegada_prev && c.chegada_prev < H.hoje() && c.chegou],
    chegada_vencida: ['Deveriam ter chegado (data passou, sem exame)', (c) => ativo(c) && !c.chegou && c.dias_atraso_chegada != null],
    a_caminho: ['Chegadas previstas a partir de hoje', (c) => ativo(c) && !c.chegou && c.chegada_prev && c.chegada_prev >= H.hoje()],
    exame_agendado: ['Exame agendado', (c) => ativo(c) && /^Agendado/.test(c.sit_exame)],
    exame_realizado: ['Exame realizado', (c) => ativo(c) && c.sit_exame.startsWith('Realizado')],
    exame_resultado: ['Exame feito, aguardando liberação do ASO / contratação', (c) => ativo(c) && c.sit_exame === 'Realizado – aguardando ASO'],
    exame_atrasado: ['Exame atrasado', (c) => ativo(c) && (c.sit_exame === 'Atrasado – sem exame registrado' || (c.sit_exame === 'Aguardando exame (local)' && c.dias_aguard_exame >= 3))],
    contratados: ['Contratados', (c) => ativo(c) && c.contratado],
    trein_aguard: ['Contratados aguardando início dos treinamentos', (c) => ativo(c) && c.sit_trein === 'Aguardando início'],
    trein_em: ['Em treinamento', (c) => ativo(c) && c.sit_trein === 'Em treinamento'],
    trein_conc: ['Treinamentos concluídos', (c) => ativo(c) && c.sit_trein === 'Concluído'],
    cracha_nao_solic: ['Crachá ainda não solicitado (PAREX)', (c) => ativo(c) && c.resp_cracha === 'PAREX'],
    cracha_atrasadas: ['Solicitação de crachá atrasada (PAREX)', (c) => ativo(c) && c.sit_cracha === 'Solicitação atrasada (PAREX)'],
    cracha_solic: ['Crachás solicitados', (c) => ativo(c) && !!c.solic],
    cracha_aval: ['Aguardando avaliação do cliente', (c) => ativo(c) && c.sit_cracha === 'Solicitado – aguardando cliente'],
    cracha_lib_atras: ['Aguardando liberação com prazo vencido', (c) => ativo(c) && c.sit_cracha === 'Solicitado – liberação atrasada (cliente)'],
  };
  function listFor(key) {
    if (!key) return null;
    if (H.LISTS[key]) return H.LISTS[key];
    const [kind, val] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    if (kind === 'garg') return ['Radar de gargalos: ' + val, (c) => ativo(c) && c.gargalo === val];
    if (kind === 'etapa') return ['Etapa atual: ' + val, (c) => ativo(c) && c.etapa === val];
    if (kind === 'parado') return ['Parados na etapa: ' + val, (c) => ativo(c) && c.etapa === val && ['Atenção', 'Atrasado', 'Crítico'].includes(c.gargalo)];
    if (kind === 'resp') return ['Pendências com: ' + val, (c) => ativo(c) && !c.lib && (c.resp_pend || 'Sem informação') === val && c.gargalo !== 'Concluído'];
    if (kind === 'pend') return ['Pendência: ' + val, (c) => ativo(c) && !c.lib && (val === 'Candidato em espera' ? c.em_espera : !c.em_espera && c.pendencia === val)];
    return null;
  }
  H.limAtencao = () => { const d = dash.data('limites_vivos'); return d.status === 'ok' && d.data[0] ? d.data[0].atencao : 3; };
  const TABLE_FILTERS = {
    all: () => true,
    alta: (a) => a.prioridade === 1,
    nivel: (a) => !dash.params().f_nivel || a.nivel === dash.params().f_nivel,
    qtipo: (q) => !dash.params().f_qtipo || q.tipo === dash.params().f_qtipo || (dash.params().f_qtipo === 'Datas fora de ordem' && /^Data/.test(q.tipo)),
    pendentes: (c) => ativo(c) && !c.chegou && !c.lib && (c.chegada_prev || /Por conta|A definir/.test(c.tipo_mob)),
    chegadas: (c) => ativo(c) && (c.chegada_prev || c.tipo_mob === 'Local (Minaçu)' || c.sit_passagem !== 'Não solicitada'),
    exames: (c) => ativo(c) && (c.chegada_prev || c.exame || c.tipo_mob === 'Local (Minaçu)'),
    trein: (c) => ativo(c) && !!c.exame,
    crachas: (c) => ativo(c) && (c.contratado || !!c.solic),
    gargalos: (c) => ativo(c) && c.gargalo !== 'Concluído',
    mobilizados: (e) => String(e.cracha || '').toUpperCase() === 'LIBERADO',
    drill: (c) => { const l = listFor(dash.params().lista); return l ? l[1](c) : false; },
  };
  function tableRows(t) {
    const D = dash.data(t.dataset.source);
    if (D.status !== 'ok' || !Array.isArray(D.data)) return {D, rows: null};
    const f = TABLE_FILTERS[t.dataset.filter || 'all'] || TABLE_FILTERS.all;
    let rows = D.data.filter(f);
    const s = H.sort[t.id] || (t.dataset.sort ? {k: t.dataset.sort.split(':')[0], dir: t.dataset.sort.split(':')[1]} : null);
    if (s) {
      const m = s.dir === 'desc' ? -1 : 1;
      rows = rows.slice().sort((a, b) => {
        const x = a[s.k], y = b[s.k];
        if (x == null && y == null) return 0;
        if (x == null) return 1;
        if (y == null) return -1;
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pt-BR')) * m;
      });
    }
    return {D, rows};
  }

  // ---------- drawings ----------
  dash.draw('kpi', (e) => {
    const D = dash.data(e.dataset.source);
    if (D.status === 'loading') { if (!e.textContent || e.textContent === '—') { e.textContent = ''; } return; }
    e.classList.remove('dash-skeleton');
    if (D.status !== 'ok' || !Array.isArray(D.data)) { e.textContent = '—'; return; }
    let row = null;
    if (e.dataset.where) {
      const [k, v] = e.dataset.where.split('=').map(decodeURIComponent);
      row = D.data.find((r) => String(r[k]) === v);
    } else row = D.data[Number(e.dataset.row || 0)];
    e.textContent = H.fmt(row ? row[e.dataset.field] : null, e.dataset.fmt);
  });

  dash.draw('tbl', (tb) => {
    const t = tb.closest('table');
    if (!t) return;
    const ths = [...t.querySelectorAll('thead th')];
    const {D, rows} = tableRows(t);
    if (!rows) {
      tb.replaceChildren(el('tr', null, el('td', {class: 'empty', colspan: String(ths.length), text: D.status === 'loading' ? 'Carregando…' : D.status === 'error' ? 'Não foi possível carregar esta tabela.' : '—'})));
      return;
    }
    if (!rows.length) { tb.replaceChildren(el('tr', null, el('td', {class: 'empty', colspan: String(ths.length), text: 'Nenhum registro com os filtros atuais.'}))); return; }
    const key = t.dataset.rowKey;
    const person = !!t.dataset.person;
    const frag = document.createDocumentFragment();
    for (const r of rows) {
      const tr = el('tr', {'data-key': String(r[key])});
      if (person && r.nome) { tr.className = 'click'; tr.addEventListener('click', () => H.openPerson(r.nome)); }
      else if (t.dataset.rowLista) { tr.className = 'click'; tr.addEventListener('click', () => H.openList(t.dataset.rowLista + r[key])); }
      for (const th of ths) {
        const f = th.dataset.field, fmt = th.dataset.fmt;
        const v = r[f];
        const td = el('td');
        if (fmt === 'pill') { if (v != null && v !== '') td.append(el('span', {class: 'pill ' + H.pill(v), text: String(v)})); else td.textContent = '—'; }
        else { td.textContent = H.fmt(v, fmt); if (fmt === 'int' || fmt === 'pct' || fmt === 'dias') td.className = 'num'; }
        if (f === 'nome') td.className = 'name';
        if (th.dataset.wrap) td.classList.add('wrap');
        if (t.dataset.filter === 'exames' && f === 'sit_exame' && /^Atrasado/.test(v)) td.style.fontWeight = '700';
        tr.append(td);
      }
      frag.append(tr);
    }
    tb.replaceChildren(frag);
  });

  dash.draw('tblcount', (p) => {
    const t = document.getElementById(p.dataset.for);
    if (!t) { p.textContent = ''; return; }
    const {rows} = tableRows(t);
    p.textContent = rows ? rows.length.toLocaleString('pt-BR') + (rows.length === 1 ? ' registro' : ' registros') + ' · clique no cabeçalho para ordenar' : '';
  });

  dash.draw('drill_title', (h) => {
    const k = dash.params().lista;
    h.textContent = k === 'mobilizados' ? 'Efetivo mobilizado (aba EFETIVO, crachá liberado)' : (listFor(k) || ['—'])[0];
  });

  dash.draw('opt', (sel) => {
    const dim = sel.dataset.dim, param = sel.dataset.param;
    const D = dash.data('colab');
    const vals = D.status === 'ok' ? [...new Set(D.data.map((c) => c[dim]).filter((v) => v != null && v !== ''))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR')) : [];
    const cur = dash.params()[param] || '';
    if (cur && !vals.includes(cur)) vals.unshift(cur);
    sel.replaceChildren(new Option(sel.dataset.all, ''), ...vals.map((v) => new Option(v, v)));
    sel.value = cur;
    sel.onchange = () => dash.setParams({[param]: sel.value || null});
  });

  dash.draw('factive', (s) => {
    const p = dash.params();
    const n = FILTER_KEYS.filter((k) => p[k]).length;
    s.textContent = n ? n + (n === 1 ? ' filtro ativo' : ' filtros ativos') : '';
  });

  dash.draw('nomes', (dl) => {
    const D = dash.data('colab');
    dl.replaceChildren(...(D.status === 'ok' ? D.data.map((c) => new Option(c.nome)) : []));
  });

  // Status da sincronização
  dash.draw('sync', (box) => {
    const D = dash.data('planilha');
    const A = dash.data('arquivo');
    const a = A.data && A.data[0];
    const dot = el('span', {class: 'px-dot'});
    const hm = (iso) => new Date(iso).toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'});
    let text;
    if (D.status === 'loading' || D.refreshing) { dot.classList.add('busy'); text = 'Atualizando dados…'; }
    else if (D.status === 'error') { dot.classList.add('bad'); text = 'Falha ao carregar os dados: ' + (D.message || 'erro de conexão'); }
    else if (A.status === 'error') { dot.classList.add('bad'); text = 'Sem conexão com o banco – mostrando os últimos dados carregados'; }
    else if (a && a.sync_ok === false) { dot.classList.add('bad'); text = 'Erro na sincronização da planilha: ' + (a.erro || 'veja o Apps Script'); }
    else if (a && a.verificado) {
      const min = Math.floor((Date.now() - new Date(a.verificado).getTime()) / 60000);
      const atrasada = min >= 12;
      dot.classList.add(atrasada ? 'warn' : 'ok');
      text = (atrasada ? 'Sincronização atrasada · ' : 'Conectado · ') + 'planilha verificada às ' + hm(a.verificado) + (min > 0 ? ' (há ' + min + ' min)' : ' (agora)');
    } else { dot.classList.add('warn'); text = 'Aguardando a primeira sincronização da planilha'; }
    const parts = [dot, el('span', {text})];
    if (a && a.modificado) parts.push(el('span', {class: 'px-note', text: '· planilha alterada em ' + new Date(a.modificado).toLocaleString('pt-BR', {day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'})}));
    box.replaceChildren(...parts);
  });

  dash.draw('hbar', (box) => {
    const D = dash.data(box.dataset.source);
    if (D.status !== 'ok') { box.replaceChildren(msg(D.status)); return; }
    const lab = box.dataset.label, val = box.dataset.value;
    let rows = D.data.filter((r) => Number(r[val]) > 0);
    if (!box.dataset.keepOrder) rows.sort((a, b) => b[val] - a[val]);
    if (box.dataset.limit) rows = rows.slice(0, Number(box.dataset.limit));
    if (!rows.length) { box.replaceChildren(msg('ok', 'Nenhum registro com os filtros atuais.')); return; }
    const W = Math.max(280, box.clientWidth || 500);
    const bh = 22, gap = 8;
    const H_ = rows.length * (bh + gap) + 6;
    const svg = d3.create('svg').attr('width', W).attr('height', H_).attr('role', 'img').attr('aria-label', box.closest('.px-card')?.querySelector('h3')?.textContent || 'Gráfico de barras');
    box.replaceChildren(svg.node());
    const probe = svg.append('text').attr('class', 'lbl-strong');
    let lw = 0;
    for (const r of rows) { probe.text(String(r[lab])); lw = Math.max(lw, probe.node().getComputedTextLength()); }
    probe.remove();
    const ml = Math.min(lw + 10, W * 0.42);
    const x = d3.scaleLinear().domain([0, d3.max(rows, (r) => r[val])]).range([0, W - ml - 44]);
    const CLASS_COLOR = {'Normal': '#1f9d55', 'Atenção': '#d99a00', 'Atrasado': '#f26b21', 'Crítico': '#d64545', 'Aguardando cliente': '#6b5bd2', 'Em espera': '#5b7fb5', 'Sem informação': '#9aa3b2'};
    const color = (r) => (box.dataset.colorby ? CLASS_COLOR[r[lab]] || '#14264a' : box.dataset.color === 'orange' ? 'var(--px-orange)' : box.dataset.color === 'bad' ? '#d64545' : 'var(--px-navy)');
    const tip = el('div', {class: 'px-tip', hidden: ''});
    box.append(tip);
    const g = svg.selectAll('g').data(rows).join('g').attr('transform', (r, i) => `translate(0,${i * (bh + gap)})`).style('cursor', 'pointer');
    g.append('text').attr('x', ml - 8).attr('y', bh / 2).attr('dy', '0.35em').attr('text-anchor', 'end').attr('class', 'lbl-strong')
      .text((r) => { const s = String(r[lab]); return s; }).each(function () {
        let t = this.textContent;
        while (this.getComputedTextLength() > ml - 10 && t.length > 4) { t = t.slice(0, -2); this.textContent = t + '…'; }
      });
    g.append('rect').attr('x', ml).attr('y', 0).attr('height', bh).attr('rx', 4).attr('width', (r) => Math.max(2, x(r[val]))).style('fill', color);
    g.append('text').attr('x', (r) => ml + x(r[val]) + 6).attr('y', bh / 2).attr('dy', '0.35em').attr('class', 'lbl-strong').text((r) => (box.dataset.fmt ? H.fmt(Number(r[val]), box.dataset.fmt) : Number(r[val]).toLocaleString('pt-BR')));
    g.on('mousemove', (ev, r) => {
      const [mx, my] = d3.pointer(ev, box);
      tip.hidden = false;
      tip.textContent = r[lab] + ': ' + Number(r[val]).toLocaleString('pt-BR');
      tip.style.left = Math.min(mx + 12, W - 180) + 'px';
      tip.style.top = my + 12 + 'px';
    }).on('mouseleave', () => { tip.hidden = true; })
      .on('click', (ev, r) => {
        if (box.dataset.param) dash.setParams({[box.dataset.param]: String(r[lab])});
        else if (box.dataset.listaPrefix) H.openList(box.dataset.listaPrefix + r[lab]);
      });
  });

  // Colunas agrupadas por dia ou semana
  dash.draw('cols', (box) => {
    const D = dash.data(box.dataset.source);
    if (D.status !== 'ok') { box.replaceChildren(msg(D.status)); return; }
    const series = box.dataset.series.split(',');
    const names = {previstas: 'Previstas', confirmadas: 'Confirmadas', inicios: 'Inícios', conclusoes: 'Conclusões'};
    const colors = ['var(--px-navy)', 'var(--px-orange)'];
    const hoje = H.hoje();
    const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const gran = box.dataset.granular ? H.gran : 'dia';
    const from = addDays(hoje, Number(box.dataset.from || -14) * (gran === 'semana' ? 3 : 1));
    const to = addDays(hoje, Number(box.dataset.to || 7) * (gran === 'semana' ? 2 : 1));
    const byKey = {};
    const keyOf = (dia) => { if (gran !== 'semana') return dia; const d = new Date(dia + 'T00:00:00Z'); const wd = (d.getUTCDay() + 6) % 7; return addDays(dia, -wd); };
    for (let k = from; k <= to; k = addDays(k, 1)) { const kk = keyOf(k); byKey[kk] = byKey[kk] || Object.fromEntries([['k', kk], ...series.map((s) => [s, 0])]); }
    for (const r of D.data) { if (!r.dia || r.dia < from || r.dia > to) continue; const kk = keyOf(r.dia); for (const s of series) byKey[kk][s] += Number(r[s]) || 0; }
    const rows = Object.values(byKey).sort((a, b) => (a.k < b.k ? -1 : 1));
    const W = Math.max(300, box.clientWidth || 600), Hh = 240, m = {t: 16, r: 8, b: 38, l: 30};
    const x0 = d3.scaleBand().domain(rows.map((r) => r.k)).range([m.l, W - m.r]).paddingInner(0.2);
    const x1 = d3.scaleBand().domain(series).range([0, x0.bandwidth()]).padding(0.08);
    const ymax = d3.max(rows, (r) => d3.max(series, (s) => r[s])) || 1;
    const y = d3.scaleLinear().domain([0, ymax]).nice().range([Hh - m.b, m.t]);
    const svg = d3.create('svg').attr('width', W).attr('height', Hh).attr('role', 'img').attr('aria-label', series.map((s) => names[s] || s).join(' e ') + ' por ' + gran);
    box.replaceChildren(svg.node());
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(d3.format('d')))
      .call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').style('stroke', 'var(--cds-chart-grid, rgba(0,0,0,.08))'));
    const step = Math.ceil(rows.length / Math.max(4, Math.floor((W - m.l) / 46)));
    const fmtK = (k) => (gran === 'semana' ? 'sem ' + k.slice(8, 10) + '/' + k.slice(5, 7) : k.slice(8, 10) + '/' + k.slice(5, 7));
    svg.append('g').attr('transform', `translate(0,${Hh - m.b})`).call(d3.axisBottom(x0).tickValues(rows.map((r) => r.k).filter((k, i) => i % step === 0)).tickFormat(fmtK))
      .call((g) => g.select('.domain').style('stroke', 'var(--cds-chart-axis, rgba(0,0,0,.3))'));
    const todayKey = keyOf(hoje);
    if (x0(todayKey) != null) {
      svg.append('rect').attr('x', x0(todayKey) - 3).attr('width', x0.bandwidth() + 6).attr('y', m.t - 6).attr('height', Hh - m.b - m.t + 6).style('fill', 'var(--px-orange-soft)');
      svg.append('text').attr('x', x0(todayKey) + x0.bandwidth() / 2).attr('y', m.t - 8).attr('text-anchor', 'middle').attr('class', 'lbl-strong').text(gran === 'semana' ? 'esta semana' : 'hoje');
    }
    const tip = el('div', {class: 'px-tip', hidden: ''});
    box.append(tip);
    const g = svg.append('g').selectAll('g').data(rows).join('g').attr('transform', (r) => `translate(${x0(r.k)},0)`);
    g.selectAll('rect').data((r) => series.map((s, i) => ({r, s, i, v: r[s]}))).join('rect')
      .attr('x', (d) => x1(d.s)).attr('width', x1.bandwidth()).attr('y', (d) => y(d.v)).attr('height', (d) => y(0) - y(d.v)).attr('rx', 2)
      .style('fill', (d) => colors[d.i]);
    g.append('rect').attr('width', x0.bandwidth()).attr('y', m.t).attr('height', Hh - m.b - m.t).style('fill', 'transparent')
      .on('mousemove', (ev, r) => {
        const [mx, my] = d3.pointer(ev, box);
        tip.hidden = false;
        tip.textContent = (gran === 'semana' ? 'Semana de ' : '') + H.fd(r.k) + ' · ' + series.map((s) => (names[s] || s) + ': ' + r[s]).join(' · ');
        tip.style.left = Math.max(0, Math.min(mx + 12, W - 240)) + 'px';
        tip.style.top = my + 12 + 'px';
      }).on('mouseleave', () => { tip.hidden = true; });
  });

  // Funil
  dash.draw('funnel', (box) => {
    const D = dash.data('funil');
    if (D.status !== 'ok') { box.replaceChildren(msg(D.status)); return; }
    const max = d3.max(D.data, (r) => r.alcancaram) || 1;
    const wrap = el('div', {style: 'display:grid;gap:6px'});
    for (const r of D.data) {
      const w = (r.alcancaram / max) * 100;
      const row = el('div', {class: 'px-fn-row'});
      row.addEventListener('click', () => H.openList('etapa:' + r.etapa));
      const lab = el('div', {class: 'px-fn-lab'}, String(r.ordem) + '. ' + r.etapa);
      const track = el('div', {class: 'px-fn-track'});
      const bar = el('div', {style: `width:${Math.max(w, 1.5)}%;height:100%;background:var(--px-navy);border-radius:4px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:600;font-size:12px;position:relative;overflow:hidden`});
      const atW = r.alcancaram ? (r.na_etapa / r.alcancaram) * 100 : 0;
      bar.append(el('div', {style: `position:absolute;left:0;top:0;bottom:0;width:${atW}%;background:var(--px-orange);opacity:.9`}));
      bar.append(el('span', {style: 'position:relative', text: r.alcancaram.toLocaleString('pt-BR')}));
      track.append(bar);
      const stats = el('div', {class: 'px-note px-fn-stats'},
        el('span', {text: r.ordem === 1 ? 'início' : 'conversão ' + H.fmt(r.conversao, 'pct')}), ' · ',
        el('b', {text: String(r.na_etapa)}), ' nesta etapa', r.parados ? el('span', {style: 'color:#d64545;font-weight:600', text: ' · ' + r.parados + ' parados'}) : null);
      row.append(lab, track, stats);
      wrap.append(row);
    }
    box.replaceChildren(wrap);
  });

  // Gestão individual
  const pessoaAtual = () => { const n = dash.params().pessoa; const D = dash.data('colab'); return D.status === 'ok' && n ? D.data.find((c) => c.nome === n) : null; };
  dash.draw('pessoa_fatos', (box) => {
    const D = dash.data('colab');
    if (D.status !== 'ok') { box.replaceChildren(msg(D.status)); return; }
    const c = pessoaAtual();
    if (!c) { box.replaceChildren(msg('ok', 'Busque um nome acima ou clique em qualquer colaborador nas tabelas do painel.')); return; }
    const dl = el('dl', {class: 'px-facts'});
    const add = (k, v, pill) => { dl.append(el('dt', {text: k})); const dd = el('dd'); if (pill && v) dd.append(el('span', {class: 'pill ' + H.pill(v), text: v})); else dd.textContent = v == null || v === '' ? '—' : String(v); dl.append(dd); };
    add('Nome', c.nome); add('Função', c.funcao); add('Setor', c.setor); add('Cidade', c.cidade); add('Indicação', c.indicacao);
    add('Tipo de mobilização', c.tipo_mob); add('Status (planilha)', c.status); add('Etapa atual', c.etapa);
    add('Classificação', c.gargalo, true); add('Situação', c.motivo); add('Dias sem movimentação', c.dias_sem_mov);
    add('Passagem', c.sit_passagem, true); add('Exame', c.sit_exame, true); add('Treinamento', c.sit_trein, true); add('Crachá', c.sit_cracha, true);
    add('Linha na planilha', 'MOBILIZAÇÃO, linha ' + c.linha + (c.duplicado ? ' (nome repetido)' : ''));
    box.replaceChildren(dl);
  });
  const normNome = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  H.cadastro = (nome) => {
    const P = dash.data('pessoais');
    if (P.status !== 'ok' || !Array.isArray(P.data)) return {status: P.status, row: null};
    const n = normNome(nome);
    return {status: 'ok', row: P.data.find((r) => normNome(r.nome) === n) || null};
  };
  const iniciais = (n) => String(n || '').split(' ').filter((w) => w.length > 2).slice(0, 2).map((w) => w[0]).join('');
  dash.draw('ficha_nome', (h) => { const c = pessoaAtual(); h.textContent = c ? c.nome : (dash.params().pessoa || '—'); });
  dash.draw('ficha_iniciais', (d) => { const c = pessoaAtual(); d.textContent = iniciais(c ? c.nome : dash.params().pessoa); });
  dash.draw('ficha_sub', (p) => {
    const c = pessoaAtual();
    if (!c) { p.replaceChildren(); return; }
    p.replaceChildren(el('span', {text: c.funcao + ' · ' + c.setor}), ' ', el('span', {class: 'pill ' + H.pill(c.gargalo), text: c.gargalo}), ' ', el('span', {class: 'pill info', text: c.etapa}));
  });
  dash.draw('pessoa_dados', (box) => {
    const n = dash.params().pessoa;
    if (!n) { box.replaceChildren(msg('ok', 'Nenhum colaborador selecionado.')); return; }
    const {status, row: r} = H.cadastro(n);
    if (status === 'loading') { box.replaceChildren(msg('loading')); return; }
    if (status !== 'ok') { box.replaceChildren(msg('ok', 'Os dados pessoais só aparecem para usuários com perfil de gerência.')); return; }
    if (!r) { box.replaceChildren(el('p', {class: 'px-note px-aviso', text: 'Este colaborador não foi encontrado na aba GERAL da planilha "Controle Contratação - Minaçu GO" (o nome pode estar escrito de outro jeito ou ainda não ter sido cadastrado).'})); return; }
    const dig = (s) => String(s || '').replace(/\D/g, '');
    const idade = (() => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(r.nascimento || ''); if (!m) return ''; const nasc = new Date(+m[3], +m[2] - 1, +m[1]); const a = Math.floor((Date.now() - nasc) / 31557600000); return a > 0 && a < 100 ? ' (' + a + ' anos)' : ''; })();
    const linhas = [];
    const add = (rot, val, link) => { if (!val) return; const dd = el('dd'); if (link) dd.append(link); else dd.textContent = val; linhas.push(el('dt', {text: rot}), dd); };
    const tel = dig(r.telefone);
    let telLink = null;
    if (tel.length >= 10) {
      telLink = el('span', {class: 'px-contato'}, el('a', {href: 'tel:+55' + tel, text: r.telefone}), ' ',
        el('a', {class: 'px-wa', href: 'https://wa.me/55' + tel, target: '_blank', rel: 'noopener', text: 'WhatsApp'}));
    }
    const mailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email || '');
    add('CPF', r.cpf); add('RG', r.rg); add('Nascimento', r.nascimento ? r.nascimento + idade : '');
    add('Telefone', r.telefone, telLink); add('E-mail', r.email, mailOk ? el('a', {href: 'mailto:' + r.email, text: r.email}) : null);
    add('Cidade de origem', r.cidade_origem); add('Rota / rodoviária', r.rodoviaria);
    add('Responsável', r.resp); add('Tipo de contratação', r.tipo_contratacao); add('Indicação', r.indicacao); add('Currículo', r.curriculum);
    add('Situação da mobilização', r.status_mobilizacao); add('PAC realizada', r.pac);
    add('CPF interno', [r.status_cpf_interna, r.dt_cpf_interna].filter(Boolean).join(' · '));
    add('CPF jurídico', [r.status_cpf_juridica, r.dt_cpf_juridica].filter(Boolean).join(' · '));
    add('Passagem', [r.status_passagem, r.data_viagem ? 'viagem ' + r.data_viagem : ''].filter(Boolean).join(' · '));
    add('Admissão', r.data_admissao);
    box.replaceChildren(el('dl', {class: 'px-facts px-facts-2'}, ...linhas),
      el('p', {class: 'px-note', style: 'margin-top:10px', text: 'Fonte: Controle Contratação - Minaçu GO, aba GERAL, linha ' + r.linha + '. Dados pessoais: uso restrito à gestão da mobilização.'}));
  });

  dash.draw('pessoa_alertas', (box) => {
    const D = dash.data('alertas');
    const n = dash.params().pessoa;
    if (!n) { box.replaceChildren(); return; }
    if (D.status !== 'ok') { box.replaceChildren(msg(D.status)); return; }
    const al = D.data.filter((a) => a.nome === n);
    if (!al.length) { box.replaceChildren(el('p', {class: 'px-note', text: 'Nenhum alerta para este colaborador.'})); return; }
    box.replaceChildren(el('ul', {style: 'margin:0;padding-left:0;list-style:none;display:grid;gap:8px'}, ...al.map((a) =>
      el('li', {style: 'font-size:13px'}, el('span', {class: 'pill ' + H.pill(a.nivel), text: a.nivel}), ' ', el('b', {text: a.tipo}), el('div', {class: 'px-note', text: a.detalhe})))));
  });
  dash.draw('pessoa_tl', (box) => {
    const D = dash.data('colab');
    if (D.status !== 'ok') { box.replaceChildren(msg(D.status)); return; }
    const c = pessoaAtual();
    if (!c) { box.replaceChildren(msg('ok', 'Nenhum colaborador selecionado.')); return; }
    const hoje = H.hoje();
    const diff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);
    const loc = c.tipo_mob === 'Local (Minaçu)';
    const steps = [
      ['Currículo recebido', c.dt_curriculo, null, ''],
      ['Contato com o candidato', c.dt_contato, null, ''],
      ['Consulta de CPF', c.dt_consulta, null, ''],
      ['Resultado da consulta', c.dt_result_consulta, null, c.consulta_cpf],
      ['Passagem solicitada', loc ? 'local' : c.passagem_solic, null, loc ? 'Colaborador local' : c.sit_passagem],
      ['Passagem comprada', loc ? 'local' : c.dt_compra, null, ''],
      ['Saída de viagem', loc ? 'local' : c.saida, null, ''],
      ['Chegada em Minaçu', loc ? 'local' : c.chegou ? c.chegada_prev : null, loc ? null : c.chegada_prev, c.hora_chegada ? 'previsão ' + c.hora_chegada : ''],
      ['Exame admissional', c.exame && c.exame <= hoje ? c.exame : null, c.exame && c.exame > hoje ? c.exame : c.prev_exame, c.sit_exame],
      ['Contratação', c.contratado ? c.contratacao : null, c.contratado ? null : c.contratacao || c.prev_contratacao, ''],
      ['Início dos treinamentos', c.contratado && c.inicio_trein && c.inicio_trein <= hoje ? c.inicio_trein : null, c.inicio_trein, ''],
      ['Conclusão dos treinamentos', c.contratado && c.conclusao_trein && c.conclusao_trein < hoje ? c.conclusao_trein : null, c.conclusao_trein, c.conclusao_efetiva ? 'conclusão efetiva' : c.conclusao_trein ? 'pelo cronograma' : ''],
      ['Solicitação de crachá', c.solic, c.prev_solic, c.resp_cracha === 'PAREX' ? 'responsabilidade PAREX' : ''],
      ['Liberação de crachá', c.lib, c.prev_lib, c.resp_cracha === 'Cliente' ? 'aguardando o cliente' : ''],
    ];
    const ol = el('ol', {class: 'px-tl'});
    let lastDone = null;
    let marcouAtual = false;
    steps.forEach(([nome, real, prev, extra], i) => {
      const done = !!real;
      const nextNotDone = !done && !marcouAtual && steps.slice(0, i).some((s) => !!s[1]);
      let cls = done ? 'done' : prev ? (prev < hoje ? 'late' : 'plan') : '';
      if (nextNotDone) { cls += ' now'; marcouAtual = true; }
      const li = el('li', {class: cls});
      li.append(el('span', {class: 'mk', text: done ? '✓' : ''}));
      const body = el('div', null, el('div', {class: 't', text: nome}));
      const sub = [];
      if (done && real !== 'local' && lastDone && lastDone !== 'local') { const g = diff(real, lastDone); if (g > 0) sub.push('+' + g + ' dia(s) desde a etapa anterior'); }
      if (!done && prev) sub.push((prev < hoje ? 'prevista para ' + H.fd(prev) + ' – vencida há ' + diff(hoje, prev) + ' dia(s)' : 'prevista para ' + H.fd(prev)));
      if (!done && !prev) sub.push('Sem informação');
      if (extra) sub.push(extra);
      body.append(el('div', {class: 's', text: sub.join(' · ')}));
      li.append(body, el('span', {class: 'dt', text: done ? (real === 'local' ? 'local' : H.fd(real)) : ''}));
      ol.append(li);
      if (done) lastDone = real;
    });
    box.replaceChildren(ol);
  });

  // ---------- navegação e ações ----------
  const PAGES = [...document.querySelectorAll('.px-page')].map((s) => s.id);
  H.go = (id) => {
    if (!PAGES.includes(id)) id = 'executivo';
    document.querySelectorAll('.px-page').forEach((s) => { s.hidden = s.id !== id; });
    document.querySelectorAll('.px-nav [data-go]').forEach((b) => { if (b.dataset.go === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    dash.setLink(id);
    if (id === 'usuarios' && window.MSV_API && window.MSV_API.perfil() === 'gerencia') window.MSV_API.recarregar('usuarios');
  };
  document.querySelectorAll('.px-nav [data-go]').forEach((b) => b.addEventListener('click', () => { H.go(b.dataset.go); window.scrollTo({top: 0}); }));
  H.go((location.hash || '').slice(1) || 'executivo');

  H.openList = (key) => {
    dash.setParams({lista: key});
    document.querySelectorAll('#drill-colab').forEach((d) => { d.hidden = key === 'mobilizados'; });
    document.querySelectorAll('#drill-efetivo').forEach((d) => { d.hidden = key !== 'mobilizados'; });
    document.querySelectorAll('#modal').forEach((m) => { m.hidden = false; });
    document.body.classList.add('px-travado');
  };
  H.closeList = () => { document.querySelectorAll('#modal').forEach((m) => { m.hidden = true; }); if (!document.querySelector('#ficha:not([hidden])')) document.body.classList.remove('px-travado'); };
  H.openPerson = (nome) => {
    if (window.MSV_API && window.MSV_API.perfil() === 'gerencia') window.MSV_API.registrar('ficha', nome);
    dash.setParams({pessoa: nome});
    document.querySelectorAll('#busca').forEach((i) => { i.value = nome; });
    document.querySelectorAll('#ficha').forEach((m) => { m.hidden = false; m.scrollTop = 0; });
    document.body.classList.add('px-travado');
  };
  H.closeFicha = () => {
    document.querySelectorAll('#ficha').forEach((m) => { m.hidden = true; });
    if (document.querySelectorAll('#modal:not([hidden])').length === 0) document.body.classList.remove('px-travado');
  };
  document.querySelectorAll('#btn-ficha-fechar').forEach((b) => b.addEventListener('click', H.closeFicha));
  document.querySelectorAll('#ficha').forEach((m) => m.addEventListener('click', (ev) => { if (ev.target === m) H.closeFicha(); }));
  document.querySelectorAll('#btn-ficha-pagina').forEach((b) => b.addEventListener('click', () => { H.closeFicha(); H.closeList(); H.go('individual'); window.scrollTo({top: 0}); }));
  document.querySelectorAll('[data-lista]').forEach((b) => b.addEventListener('click', () => H.openList(b.dataset.lista)));
  document.querySelectorAll('#btn-close').forEach((b) => b.addEventListener('click', H.closeList));
  document.querySelectorAll('#modal').forEach((m) => m.addEventListener('click', (ev) => { if (ev.target === m) H.closeList(); }));
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (document.querySelector('#ficha:not([hidden])')) H.closeFicha(); else H.closeList();
  });

  document.querySelectorAll('.px-table th[data-field]').forEach((th) => th.addEventListener('click', () => {
    const t = th.closest('table');
    const k = th.dataset.field;
    const cur = H.sort[t.id] || (t.dataset.sort ? {k: t.dataset.sort.split(':')[0], dir: t.dataset.sort.split(':')[1]} : {});
    H.sort[t.id] = {k, dir: cur.k === k && cur.dir === 'asc' ? 'desc' : 'asc'};
    t.querySelectorAll('th').forEach((h) => { h.classList.remove('sorted-asc', 'sorted-desc'); });
    th.classList.add(H.sort[t.id].dir === 'asc' ? 'sorted-asc' : 'sorted-desc');
    dash.draw('tbl');
    dash.draw('tblcount');
  }));

  document.querySelectorAll('[data-gran]').forEach((b) => b.addEventListener('click', () => {
    H.gran = b.dataset.gran;
    document.querySelectorAll('[data-gran]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    dash.draw('cols');
  }));
  document.querySelectorAll('[data-nivel]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-nivel]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    dash.setParams({f_nivel: b.dataset.nivel || null});
  }));

  // filtros de data
  const dateInput = (id, param) => document.querySelectorAll('#' + id).forEach((inp) => {
    inp.addEventListener('change', () => { if (!inp.value) dash.setParams({[param]: null}); else if (inp.validity.valid) dash.setParams({[param]: inp.value}); });
    inp.addEventListener('blur', () => { inp.value = dash.params()[param] || ''; });
    inp.value = dash.params()[param] || '';
  });
  dateInput('f_de', 'f_de');
  dateInput('f_ate', 'f_ate');
  document.querySelectorAll('#btn-filtros').forEach((b) => b.addEventListener('click', () => {
    const f = document.getElementById('filtros');
    const aberto = f.classList.toggle('aberto');
    b.setAttribute('aria-expanded', String(aberto));
  }));
  document.querySelectorAll('#btn-clear').forEach((b) => b.addEventListener('click', () => {
    dash.setParams(Object.fromEntries(FILTER_KEYS.map((k) => [k, null])));
    document.querySelectorAll('#f_de, #f_ate').forEach((i) => { i.value = ''; });
  }));

  // busca individual
  const abrirBusca = () => document.querySelectorAll('#busca').forEach((i) => {
    const D = dash.data('colab');
    if (D.status !== 'ok') return;
    const q = i.value.trim().toUpperCase();
    if (!q) return;
    const hit = D.data.find((c) => c.nome === i.value) || D.data.find((c) => c.nome.toUpperCase().includes(q));
    if (hit) { i.value = hit.nome; dash.setParams({pessoa: hit.nome}); }
  });
  document.querySelectorAll('#btn-busca').forEach((b) => b.addEventListener('click', abrirBusca));
  document.querySelectorAll('#busca').forEach((i) => {
    i.addEventListener('change', abrirBusca);
    i.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') abrirBusca(); });
    i.value = dash.params().pessoa || '';
  });

  // atualização: manual e automática a cada 5 minutos
  document.querySelectorAll('#btn-refresh').forEach((b) => b.addEventListener('click', () => dash.refresh('planilha')));

  // parâmetros da gerência
  const LIM = [['lim_atencao', 'atencao'], ['lim_atrasado', 'atrasado'], ['lim_critico', 'critico'], ['lim_cliente', 'cliente'], ['lim_chegada', 'chegada_critico']];
  dash.onData(() => {
    const d = dash.data('limites_vivos');
    if (d.status !== 'ok' || !d.data[0]) return;
    for (const [id, k] of LIM) document.querySelectorAll('#' + id).forEach((i) => { if (document.activeElement !== i) i.value = d.data[0][k]; });
  });
  document.querySelectorAll('#btn-lim').forEach((b) => b.addEventListener('click', async () => {
    const v = {};
    for (const [id, k] of LIM) { const i = document.getElementById(id); v[k] = i ? Math.round(Number(i.value)) : NaN; }
    let ok = Object.values(v).every((n) => Number.isFinite(n) && n >= 1) && v.atencao < v.atrasado && v.atrasado < v.critico;
    if (ok) {
      try { const db = await claude.use('db'); await db.doc('data/limites').set(v); } catch (e) { ok = false; }
    }
    document.querySelectorAll('#lim_ok').forEach((p) => { p.hidden = !ok; });
    document.querySelectorAll('#lim_bad').forEach((p) => { p.hidden = ok; });
  }));

  // ---------- exportação para Excel ----------
  const FILTRO_ROTULO = {f_setor: 'Setor', f_funcao: 'Função', f_status: 'Status', f_uf: 'Estado de origem', f_indic: 'Indicação', f_tipo: 'Tipo de mobilização', f_de: 'Chegada a partir de', f_ate: 'Chegada até'};
  const CAD_COLS = [['cpf', 'CPF'], ['rg', 'RG'], ['nascimento', 'Nascimento'], ['telefone', 'Telefone'], ['email', 'E-mail'], ['cidade_origem', 'Cidade de origem'], ['resp', 'Responsável (RESP)']];
  const tituloTabela = (t) => {
    const box = t.closest('.px-card, .px-modal-box');
    const h = box && box.querySelector('h3');
    return (h ? h.textContent : t.id).replace(/\s+/g, ' ').trim();
  };
  const notasRelatorio = (extra) => {
    const p = dash.params();
    const f = FILTER_KEYS.filter((k) => p[k]).map((k) => FILTRO_ROTULO[k] + ': ' + (/^f_(de|ate)$/.test(k) ? H.fd(p[k]) : p[k]));
    const A = dash.data('arquivo'), a = A.data && A.data[0];
    const quem = (document.querySelector('[data-email]') || {}).textContent || '';
    const n = ['PAREX Engenharia · Projeto MSV – Minaçu/GO · gerado em ' + new Date().toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}) + (quem ? ' por ' + quem.split(' ')[0] : '')];
    n.push('Filtros do painel: ' + (f.length ? f.join(' · ') : 'nenhum (projeto completo)') + (extra ? ' · ' + extra : ''));
    if (a && (a.modificado || a.verificado)) n.push('Dados da planilha de mobilização sincronizados em ' + new Date(a.modificado || a.verificado).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}));
    return n;
  };
  const tipoCol = (fmt) => (fmt === 'date' ? 'date' : fmt === 'int' ? 'int' : fmt === 'dias' ? 'num' : fmt === 'pct' ? 'pct' : 'text');
  H.planilhaDe = (t, nomeAba, titulo) => {
    const {rows} = tableRows(t);
    if (!rows) return null;
    const ths = [...t.querySelectorAll('thead th[data-field]')];
    const columns = ths.map((th) => ({label: th.textContent.trim(), type: tipoCol(th.dataset.fmt)}));
    const P = dash.data('pessoais');
    const comCad = !!t.dataset.person && P.status === 'ok' && Array.isArray(P.data) && P.data.length > 0 && rows.some((r) => r.nome);
    if (comCad) CAD_COLS.forEach(([, l]) => columns.push({label: l, type: 'text'}));
    const linhas = rows.map((r) => {
      const v = ths.map((th) => {
        const x = r[th.dataset.field];
        if (x == null || x === '' || (typeof x === 'number' && !isFinite(x))) return null;
        return typeof x === 'boolean' ? (x ? 'Sim' : 'Não') : x;
      });
      if (comCad) { const c = H.cadastro(r.nome).row; CAD_COLS.forEach(([k]) => v.push(c && c[k] ? c[k] : null)); }
      return v;
    });
    const extra = t.dataset.filter === 'nivel' && dash.params().f_nivel ? 'Nível: ' + dash.params().f_nivel : '';
    const notas = notasRelatorio(extra);
    notas.push(rows.length.toLocaleString('pt-BR') + (rows.length === 1 ? ' registro' : ' registros') + (comCad ? ' · dados de cadastro da aba GERAL (Controle Contratação)' : ''));
    return {name: nomeAba || titulo, title: titulo, notes: notas, columns, rows: linhas};
  };
  const arquivoNome = (t) => 'MSV - ' + t.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70) + ' - ' + new Date().toLocaleString('sv-SE').slice(0, 16).replace(':', 'h').replace(' ', ' ') + '.xlsx';
  H.exportarTabela = (t, titulo) => {
    const tit = titulo || tituloTabela(t);
    const s = H.planilhaDe(t, tit, tit);
    if (!s) { alertaExport('Os dados ainda estão carregando. Tente de novo em instantes.'); return; }
    window.MSVXLSX.download([s], arquivoNome(tit));
    if (window.MSV_API) window.MSV_API.registrar('excel', tit + ' (' + s.rows.length + ' linhas' + (s.columns.some((c) => c.label === 'CPF') ? ', com dados pessoais' : '') + ')');
  };
  const RELATORIO = [['t_pend', 'Pendentes de chegada'], ['t_cheg', 'Chegadas'], ['t_exam', 'Exames'], ['t_trein', 'Treinamentos'], ['t_cracha', 'Crachás'], ['t_garg', 'Radar de gargalos'], ['t_garg_etapas', 'Gargalos por pendência'], ['t_funil', 'Funil'], ['t_func', 'Por função'], ['t_alertas', 'Alertas'], ['t_qual', 'Qualidade dos dados'], ['t_metas', 'Previsto x realizado'], ['t_prazos', 'Tempo entre etapas'], ['t_resp', 'Por responsável']];
  H.exportarCompleto = () => {
    const kp = [...document.querySelectorAll('#executivo .px-kpi')].map((b) => {
      const v = (b.querySelector('.val') || {}).textContent || '';
      const n = Number(v.replace(/\./g, '').replace(',', '.'));
      return [((b.querySelector('.lbl') || {}).textContent || '').trim(), v && isFinite(n) ? n : v || null, ((b.querySelector('.sub') || {}).textContent || '').trim()];
    });
    const sheets = [{name: 'Resumo', title: 'Relatório de Mobilização – Projeto MSV', notes: notasRelatorio(), columns: [{label: 'Indicador', type: 'label'}, {label: 'Quantidade', type: 'int'}, {label: 'Critério', type: 'text'}], rows: kp, noFilter: true}];
    for (const [id, nome] of RELATORIO) {
      const t = document.getElementById(id);
      const s = t && H.planilhaDe(t, nome, tituloTabela(t));
      if (s) sheets.push(s);
    }
    if (sheets.length < 2) { alertaExport('Os dados ainda estão carregando. Tente de novo em instantes.'); return; }
    window.MSVXLSX.download(sheets, arquivoNome('Relatório completo'));
    if (window.MSV_API) window.MSV_API.registrar('relatorio', (sheets.length - 1) + ' abas');
  };
  const alertaExport = (m) => {
    const d = el('div', {class: 'px-toast', role: 'status', text: m});
    document.body.append(d);
    setTimeout(() => d.remove(), 4000);
  };
  const btnXls = (txt, fn, cls) => { const b = el('button', {class: 'px-btn ghost px-xls' + (cls ? ' ' + cls : ''), type: 'button', title: 'Baixar em Excel com os filtros atuais'}, txt); b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); }); return b; };
  document.querySelectorAll('.px-card table.px-table').forEach((t) => {
    const card = t.closest('.px-card');
    const anchor = card.querySelector('.px-count[data-for="' + t.id + '"]') || t.closest('.px-tablewrap');
    const bar = el('div', {class: 'px-xls-bar'});
    anchor.parentNode.insertBefore(bar, anchor);
    bar.append(anchor === t.closest('.px-tablewrap') ? el('span') : anchor, btnXls('⬇ Excel', () => H.exportarTabela(t)));
  });
  document.querySelectorAll('#modal .px-modal-head').forEach((h) => {
    h.insertBefore(btnXls('⬇ Excel', () => {
      const ef = document.getElementById('drill-efetivo');
      const t = document.getElementById(ef && !ef.hidden ? 't_drill_ef' : 't_drill');
      H.exportarTabela(t, ((document.getElementById('modal-title') || {}).textContent || 'Lista').trim());
    }), h.lastElementChild);
  });
  document.querySelectorAll('#btn-relatorio').forEach((b) => b.addEventListener('click', H.exportarCompleto));


  // ---------- melhorias: evolução, metas, qualidade, usuários ----------
  document.querySelectorAll('[data-qtipo]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-qtipo]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    dash.setParams({f_qtipo: b.dataset.qtipo || null});
  }));

  const SERIES = {em_processo: ['Em processo', 'var(--px-navy)'], chegaram: ['Já chegaram', '#1f9d55'], nao_chegaram: ['Ainda não chegaram', 'var(--px-orange)'], criticos: ['Atrasados/críticos', '#d64545'], cracha_liberado: ['Crachás liberados', '#6b5bd2']};
  dash.draw('linhas', (box) => {
    const D = dash.data(box.dataset.source);
    if (D.status !== 'ok') { box.replaceChildren(msg(D.status)); return; }
    const rows = D.data;
    if (!rows.length) { box.replaceChildren(msg('ok', 'O histórico ainda não tem registros. Ele é gravado pelo sincronizador da planilha a partir da atualização do script.')); return; }
    const series = box.dataset.series.split(',').filter((k) => rows.some((r) => r[k] != null));
    const leg = el('div', {class: 'px-legend'}, ...series.map((k) => el('span', null, el('i', {style: 'background:' + SERIES[k][1]}), SERIES[k][0])));
    if (rows.length < 2) {
      const r = rows[0];
      box.replaceChildren(el('p', {class: 'hint', text: 'Primeiro dia gravado: ' + H.fd(r.dia) + '. A curva aparece a partir do segundo dia. Valores de hoje: ' + series.map((k) => SERIES[k][0] + ' ' + (r[k] ?? '—')).join(' · ') + '.'}));
      return;
    }
    const W = Math.max(300, box.clientWidth || 600), Hh = 260, m = {t: 14, r: 14, b: 30, l: 40};
    const pd = (s) => new Date(s + 'T12:00:00Z');
    const x = d3.scaleUtc().domain(d3.extent(rows, (r) => pd(r.dia))).range([m.l, W - m.r]);
    const ymax = d3.max(rows, (r) => d3.max(series, (k) => Number(r[k]) || 0)) || 1;
    const y = d3.scaleLinear().domain([0, ymax]).nice().range([Hh - m.b, m.t]);
    const svg = d3.create('svg').attr('width', W).attr('height', Hh).attr('role', 'img').attr('aria-label', 'Evolução diária');
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickSize(-(W - m.l - m.r)).tickFormat(d3.format('d')))
      .call((g) => g.select('.domain').remove()).call((g) => g.selectAll('line').style('stroke', 'var(--cds-chart-grid, rgba(0,0,0,.08))'));
    svg.append('g').attr('transform', `translate(0,${Hh - m.b})`).call(d3.axisBottom(x).ticks(Math.min(rows.length, Math.floor(W / 70))).tickFormat(d3.utcFormat('%d/%m')))
      .call((g) => g.select('.domain').style('stroke', 'var(--cds-chart-axis, rgba(0,0,0,.3))'));
    for (const k of series) {
      const pts = rows.filter((r) => r[k] != null);
      svg.append('path').datum(pts).attr('fill', 'none').attr('stroke', SERIES[k][1]).attr('stroke-width', 2.2)
        .attr('d', d3.line().x((r) => x(pd(r.dia))).y((r) => y(Number(r[k]))));
      svg.append('g').selectAll('circle').data(pts).join('circle').attr('r', 3).attr('cx', (r) => x(pd(r.dia))).attr('cy', (r) => y(Number(r[k]))).style('fill', SERIES[k][1]);
    }
    const tip = el('div', {class: 'px-tip', hidden: ''});
    const guia = svg.append('line').attr('y1', m.t).attr('y2', Hh - m.b).style('stroke', 'rgba(0,0,0,.25)').style('display', 'none');
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', Hh - m.t - m.b).style('fill', 'transparent')
      .on('mousemove', (ev) => {
        const [mx, my] = d3.pointer(ev, box);
        const dt = x.invert(d3.pointer(ev)[0]);
        const r = rows.reduce((b, c) => (Math.abs(pd(c.dia) - dt) < Math.abs(pd(b.dia) - dt) ? c : b));
        guia.attr('x1', x(pd(r.dia))).attr('x2', x(pd(r.dia))).style('display', null);
        tip.hidden = false;
        tip.textContent = H.fd(r.dia) + ' · ' + series.map((k) => SERIES[k][0] + ': ' + (r[k] ?? '—')).join(' · ');
        tip.style.left = Math.max(0, Math.min(mx + 12, W - 260)) + 'px';
        tip.style.top = my + 12 + 'px';
      }).on('mouseleave', () => { tip.hidden = true; guia.style('display', 'none'); });
    box.replaceChildren(leg, svg.node(), tip);
  });

  dash.draw('funcoes_lista', (dl) => {
    const D = dash.data('colab'), P = dash.data('planilha');
    const set = new Set();
    if (D.status === 'ok') D.data.forEach((c) => { if (c.funcao && c.funcao !== 'Sem informação') set.add(c.funcao); });
    if (P.status === 'ok') P.data.forEach((r) => { if (r.aba === 'EFETIVO' && r.funcao) set.add(r.funcao); });
    dl.replaceChildren(...[...set].sort((a, b) => a.localeCompare(b, 'pt-BR')).map((f) => new Option(f)));
  });

  const api = () => window.MSV_API;
  const aviso = (id, ok, texto) => document.querySelectorAll('#' + id).forEach((p) => { p.hidden = false; p.className = 'px-msg ' + (ok ? 'ok' : 'bad'); p.textContent = texto; });

  dash.draw('metas_editor', (box) => {
    const D = dash.data('metas');
    if (D.status !== 'ok') { box.replaceChildren(msg(D.status)); return; }
    if (!D.data.length) { box.replaceChildren(el('p', {class: 'hint', text: 'Nenhuma meta cadastrada ainda. Informe a função, a quantidade e, se quiser, a data-alvo.'})); return; }
    const ul = el('ul', {class: 'px-metas-lista'});
    for (const m of D.data) {
      const rm = el('button', {class: 'px-btn ghost', type: 'button', title: 'Remover meta'}, 'Remover');
      rm.addEventListener('click', async () => {
        if (rm.dataset.conf !== '1') { rm.dataset.conf = '1'; rm.textContent = 'Confirmar?'; setTimeout(() => { rm.dataset.conf = ''; rm.textContent = 'Remover'; }, 3500); return; }
        const {error} = await api().sb().from('metas').delete().eq('funcao', m.funcao);
        aviso('meta-msg', !error, error ? 'Não foi possível remover: ' + error.message : 'Meta de ' + m.funcao + ' removida.');
        if (!error) { api().registrar('meta', 'removeu ' + m.funcao); await api().recarregar('metas'); }
      });
      const ed = el('button', {class: 'px-btn ghost', type: 'button'}, 'Editar');
      ed.addEventListener('click', () => {
        document.getElementById('meta-funcao').value = m.funcao;
        document.getElementById('meta-qtd').value = m.quantidade;
        document.getElementById('meta-data').value = m.data_alvo || '';
        document.getElementById('meta-qtd').focus();
      });
      ul.append(el('li', null, el('b', {text: m.funcao}), el('span', {text: m.quantidade + ' pessoas' + (m.data_alvo ? ' até ' + H.fd(m.data_alvo) : '') + (m.atualizado_por ? ' · por ' + m.atualizado_por : '')}), ed, rm));
    }
    box.replaceChildren(ul);
  });
  document.querySelectorAll('#form-meta').forEach((f) => f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const funcao = document.getElementById('meta-funcao').value.trim().toUpperCase().replace(/\s+/g, ' ');
    const quantidade = Math.round(Number(document.getElementById('meta-qtd').value));
    const data_alvo = document.getElementById('meta-data').value || null;
    if (!funcao || !Number.isFinite(quantidade) || quantidade < 0) { aviso('meta-msg', false, 'Informe a função e uma quantidade válida.'); return; }
    const {error} = await api().sb().from('metas').upsert({funcao, quantidade, data_alvo, atualizado_em: new Date().toISOString(), atualizado_por: api().email()});
    aviso('meta-msg', !error, error ? 'Não foi salvo: ' + error.message : 'Meta de ' + funcao + ' salva: ' + quantidade + ' pessoas.');
    if (!error) { api().registrar('meta', funcao + ' = ' + quantidade); f.reset(); await api().recarregar('metas'); }
  }));

  dash.draw('usuarios_tabela', (box) => {
    const D = dash.data('usuarios');
    if (D.status !== 'ok') { box.replaceChildren(msg(D.status, D.status === 'error' ? 'Não foi possível carregar os usuários: ' + (D.message || '') : null)); return; }
    const t = el('table', {class: 'px-table px-users'});
    t.append(el('thead', null, el('tr', null, ...['E-mail', 'Nome', 'Perfil', 'Relatório 7h', 'Último acesso', ''].map((h) => el('th', {text: h})))));
    const tb = el('tbody');
    const eu = (api() && api().email() || '').toLowerCase();
    for (const u of D.data) {
      const sel = el('select', {'aria-label': 'Perfil de ' + u.email}, new Option('Leitura', 'leitura'), new Option('Gerência', 'gerencia'));
      sel.value = u.perfil;
      const cb = el('input', {type: 'checkbox', 'aria-label': 'Recebe relatório'});
      cb.checked = !!u.recebe_relatorio;
      const salvar = async () => {
        const {data, error} = await api().sb().rpc('salvar_usuario', {p_email: u.email, p_nome: u.nome || '', p_perfil: sel.value, p_recebe: cb.checked});
        aviso('u-msg', !error, error ? error.message : data);
        await api().recarregar('usuarios');
      };
      sel.addEventListener('change', salvar);
      cb.addEventListener('change', salvar);
      const rm = el('button', {class: 'px-btn ghost', type: 'button'}, 'Remover');
      if (u.email.toLowerCase() === eu) { rm.disabled = true; rm.title = 'Você não pode remover o seu próprio acesso'; sel.disabled = true; }
      rm.addEventListener('click', async () => {
        if (rm.dataset.conf !== '1') { rm.dataset.conf = '1'; rm.textContent = 'Confirmar remoção'; setTimeout(() => { rm.dataset.conf = ''; rm.textContent = 'Remover'; }, 3500); return; }
        const {data, error} = await api().sb().rpc('remover_usuario', {p_email: u.email});
        aviso('u-msg', !error, error ? error.message : data);
        await api().recarregar('usuarios');
      });
      const env = el('button', {class: 'px-btn ghost', type: 'button', title: 'Mandar de novo o e-mail com o link de acesso'}, 'Enviar link');
      env.addEventListener('click', async () => {
        env.disabled = true;
        const erro = await api().convidar(u.email);
        aviso('u-msg', !erro, erro || 'Link de acesso enviado para ' + u.email + '.');
        env.disabled = false;
      });
      tb.append(el('tr', null, el('td', {class: 'name', text: u.email}), el('td', {text: u.nome || '—'}), el('td', null, sel), el('td', null, cb),
        el('td', {text: u.ultimo_acesso ? new Date(u.ultimo_acesso).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}) : 'nunca entrou'}), el('td', {class: 'px-acoes'}, env, rm)));
    }
    t.append(tb);
    box.replaceChildren(el('div', {class: 'px-tablewrap'}, t));
  });
  document.querySelectorAll('#form-usuario').forEach((f) => f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const email = document.getElementById('u-email').value.trim().toLowerCase();
    const perfilSel = document.getElementById('u-perfil').value;
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    const {error} = await api().sb().rpc('salvar_usuario', {p_email: email, p_nome: document.getElementById('u-nome').value,
      p_perfil: perfilSel, p_recebe: perfilSel === 'gerencia' && document.getElementById('u-recebe').checked});
    if (error) { aviso('u-msg', false, 'Não foi liberado: ' + error.message); btn.disabled = false; return; }
    let texto = 'Acesso liberado para ' + email + ' (' + (perfilSel === 'gerencia' ? 'gerência' : 'leitura') + '). ';
    let ok = true;
    if (document.getElementById('u-convite').checked) {
      const erro = await api().convidar(email);
      if (erro) { texto += erro; ok = false; } else texto += 'O link de acesso foi enviado para o e-mail da pessoa.';
    } else texto += 'A pessoa entra pela tela de login informando este e-mail.';
    aviso('u-msg', ok, texto);
    f.reset();
    document.getElementById('u-convite').checked = true;
    btn.disabled = false;
    await api().recarregar('usuarios');
  }));

  dash.draw('dominios_lista', (box) => {
    const D = dash.data('dominios');
    if (D.status !== 'ok') { box.replaceChildren(msg(D.status, D.status === 'error' ? 'Não foi possível carregar: ' + (D.message || '') : null)); return; }
    if (!D.data.length) { box.replaceChildren(el('p', {class: 'hint', text: 'Nenhum domínio liberado. Hoje só entram as pessoas cadastradas pelo e-mail.'})); return; }
    const ul = el('ul', {class: 'px-metas-lista'});
    for (const d of D.data) {
      const rm = el('button', {class: 'px-btn ghost', type: 'button'}, 'Remover');
      rm.addEventListener('click', async () => {
        if (rm.dataset.conf !== '1') { rm.dataset.conf = '1'; rm.textContent = 'Confirmar?'; setTimeout(() => { rm.dataset.conf = ''; rm.textContent = 'Remover'; }, 3500); return; }
        const {data, error} = await api().sb().rpc('remover_dominio', {p_dominio: d.dominio});
        aviso('d-msg', !error, error ? error.message : data);
        await api().recarregar('usuarios');
      });
      ul.append(el('li', null, el('b', {text: '@' + d.dominio}), el('span', {text: 'perfil ' + (d.perfil === 'gerencia' ? 'gerência' : 'leitura') + (d.criado_por ? ' · liberado por ' + d.criado_por : '')}), rm));
    }
    box.replaceChildren(ul);
  });
  document.querySelectorAll('#form-dominio').forEach((f) => f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const {data, error} = await api().sb().rpc('salvar_dominio', {p_dominio: document.getElementById('d-dominio').value, p_perfil: document.getElementById('d-perfil').value});
    aviso('d-msg', !error, error ? error.message : data);
    if (!error) { f.reset(); await api().recarregar('usuarios'); }
  }));
  document.querySelectorAll('#btn-config').forEach((b) => b.addEventListener('click', () => H.go('usuarios')));
  document.querySelectorAll('#u-perfil').forEach((s) => s.addEventListener('change', () => {
    const r = document.getElementById('u-recebe');
    r.disabled = s.value !== 'gerencia';
    if (r.disabled) r.checked = false;
  }));
  document.querySelectorAll('#u-recebe').forEach((r) => { r.disabled = true; });

  // impressão: todas as páginas
  let printPrev = null;
  window.addEventListener('beforeprint', () => { if (printPrev == null) printPrev = PAGES.find((id) => !document.getElementById(id).hidden); document.querySelectorAll('.px-page').forEach((s) => { s.hidden = false; }); });
  window.addEventListener('afterprint', () => { if (printPrev != null) { H.go(printPrev); printPrev = null; } });
})();

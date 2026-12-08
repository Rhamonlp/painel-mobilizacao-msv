// Motor do painel fora do Claude: login Google via Supabase, leitura dos dados e redesenho da página.
(function () {
  const CFG = window.MSV_CONFIG || {};
  const ok = (r) => ({status: 'ok', data: r, refreshing: false});
  const sources = {planilha: {status: 'loading', data: []}, arquivo: {status: 'loading', data: []}, limites: {status: 'loading', data: []}, pessoais: {status: 'loading', data: []}, metas: {status: 'loading', data: []}, historico: {status: 'loading', data: []}, usuarios: {status: 'loading', data: []}, dominios: {status: 'loading', data: []}, log: {status: 'loading', data: []}};
  const calcs = {};
  const draws = {};
  const mounts = new Map();
  const onDataFns = [];
  const DEFAULTS = {f_setor: '', f_funcao: '', f_status: '', f_uf: '', f_indic: '', f_tipo: '', f_de: '', f_ate: '', f_nivel: '', f_qtipo: '', pessoa: '', lista: ''};
  let params = Object.assign({}, DEFAULTS);
  let memo = {};
  let started = false;
  let pending = false;

  function calcData(id) {
    if (memo[id]) return memo[id];
    const c = calcs[id];
    const ins = c.inputs.map((i) => data(i));
    const bad = ins.find((d) => d.status !== 'ok');
    let res;
    if (bad) res = {status: bad.status, data: null, message: bad.message};
    else {
      try { res = {status: 'ok', data: c.fn(...ins.map((d) => d.data)), refreshing: ins.some((d) => d.refreshing)}; }
      catch (e) { console.error('Cálculo ' + id, e); res = {status: 'error', data: null, message: String(e.message || e)}; }
    }
    memo[id] = res;
    return res;
  }
  function data(id) { return calcs[id] ? calcData(id) : sources[id] || {status: 'missing', data: []}; }

  function visible(el) { return !el.closest('[hidden]'); }
  function runDraws(only) {
    if (!started) return;
    for (const name of only ? [only] : Object.keys(draws)) {
      const d = draws[name];
      document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => {
        if (!visible(el)) return;
        try {
          if (typeof d === 'function') d(el);
          else {
            let m = mounts.get(el);
            if (!m) { el.replaceChildren(); m = {made: d.mount ? d.mount(el) : null}; mounts.set(el, m); }
            if (d.update) d.update(el, m.made);
          }
        } catch (e) { console.error('Desenho ' + name, e); }
      });
    }
  }
  function changed() {
    memo = {};
    onDataFns.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
    runDraws();
  }
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; runDraws(); });
  }

  window.dash = {
    colors: ['var(--px-navy)', 'var(--px-orange)', '#6b5bd2', '#1f9d55'],
    data,
    calc: (id, o) => { calcs[id] = o; },
    loader: () => {},
    draw: (name, fn) => { if (fn === undefined) runDraws(name); else draws[name] = fn; },
    onData: (fn) => { onDataFns.push(fn); if (started) fn(); },
    params: () => Object.assign({}, params),
    setParams: (o) => { for (const [k, v] of Object.entries(o)) params[k] = v == null ? '' : v; changed(); },
    resetParams: () => { params = Object.assign({}, DEFAULTS); changed(); },
    setLink: (id) => { try { history.replaceState(null, '', '#' + id); } catch (e) {} },
    refresh: () => { carregar(true); },
  };

  // ---------- Supabase ----------
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  let user = null;
  let ultimoId = null;

  window.claude = {
    use: async (name) => name !== 'db' ? null : {
      doc: () => ({
        set: async (v) => {
          const {error} = await sb.from('parametros').update(Object.assign({}, v, {atualizado_em: new Date().toISOString(), atualizado_por: user && user.email})).eq('id', 1);
          if (error) throw error;
          await carregarLimites();
          changed();
        },
      }),
    },
  };

  async function carregarLimites() {
    const {data: p, error} = await sb.from('parametros').select('atencao,atrasado,critico,cliente,chegada_critico').eq('id', 1).maybeSingle();
    sources.limites = error ? {status: 'error', data: [], message: error.message} : ok(p ? [p] : []);
  }

  async function carregarPessoais() {
    const {data: p, error} = await sb.from('dados_pessoais').select('linhas,atualizado_em').eq('id', 1).maybeSingle();
    sources.pessoais = error ? {status: 'error', data: [], message: error.message} : ok(p && Array.isArray(p.linhas) ? p.linhas : []);
  }

  async function carregarMetas() {
    const {data: m, error} = await sb.from('metas').select('funcao,quantidade,data_alvo,atualizado_em,atualizado_por').order('funcao');
    sources.metas = error ? {status: 'error', data: [], message: error.message} : ok(m || []);
  }
  async function carregarHistorico() {
    const {data: h, error} = await sb.from('indicadores_diarios').select('dia,dados').order('dia').limit(800);
    sources.historico = error ? {status: 'error', data: [], message: error.message} : ok(h || []);
  }
  const ACOES = {login: 'Entrou no painel', ficha: 'Abriu a ficha de', excel: 'Baixou Excel', relatorio: 'Baixou o relatório completo', usuario_salvo: 'Liberou/alterou acesso', usuario_removido: 'Removeu acesso', convite: 'Enviou link de acesso para', dominio_salvo: 'Liberou domínio', dominio_removido: 'Removeu domínio', meta: 'Alterou meta'};
  async function carregarUsuarios() {
    if (perfil !== 'gerencia') { sources.usuarios = ok([]); sources.log = ok([]); sources.dominios = ok([]); return; }
    const [{data: u, error: e1}, {data: l, error: e2}, {data: d, error: e3}] = await Promise.all([
      sb.rpc('listar_usuarios'),
      sb.from('log_acesso').select('id,em,email,acao,detalhe').gte('em', new Date(Date.now() - 90 * 864e5).toISOString()).order('em', {ascending: false}).limit(1000),
      sb.rpc('listar_dominios'),
    ]);
    sources.dominios = e3 ? {status: 'error', data: [], message: e3.message} : ok(d || []);
    sources.usuarios = e1 ? {status: 'error', data: [], message: e1.message} : ok(u || []);
    sources.log = e2 ? {status: 'error', data: [], message: e2.message} : ok((l || []).map((r) => Object.assign({}, r, {
      quando: new Date(r.em).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}), acao_txt: ACOES[r.acao] || r.acao})));
  }
  let perfil = null;
  window.MSV_API = {
    sb: () => sb,
    perfil: () => perfil,
    email: () => (user && user.email) || '',
    convidar: async (email) => {
      const {error} = await sb.auth.signInWithOtp({email, options: {emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true}});
      if (error) return /rate|limit|429|seconds/i.test(error.message + error.status) ? 'O limite de e-mails de acesso foi atingido (cerca de 2 por hora). O acesso já está liberado: peça para a pessoa entrar pela tela de login daqui a pouco.' : 'O acesso está liberado, mas o link não foi enviado: ' + error.message;
      window.MSV_API.registrar('convite', email);
      return null;
    },
    registrar: (acao, detalhe) => { try { sb.rpc('registrar_acesso', {p_acao: acao, p_detalhe: detalhe || null}).then(() => {}, () => {}); } catch (e) {} },
    recarregar: async (qual) => {
      if (qual === 'metas') await carregarMetas();
      else if (qual === 'usuarios') await carregarUsuarios();
      changed();
    },
  };

  async function carregar(forcar) {
    if (sources.planilha.status === 'ok') { sources.planilha.refreshing = true; schedule(); }
    try {
      const [{data: st, error: e1}, {data: ult, error: e2}] = await Promise.all([
        sb.from('status_sync').select('verificado_em,ok,erro').eq('id', 1).maybeSingle(),
        sb.from('snapshots').select('id,sincronizado_em,planilha_alterada_em').order('id', {ascending: false}).limit(1).maybeSingle(),
      ]);
      if (e1 || e2) throw (e1 || e2);
      if (!ult) throw new Error('Ainda não há dados: rode "Sincronizar agora" na planilha.');
      if (forcar || ult.id !== ultimoId || sources.planilha.status !== 'ok') {
        const {data: snap, error} = await sb.from('snapshots').select('linhas').eq('id', ult.id).single();
        if (error) throw error;
        sources.planilha = ok(snap.linhas);
        ultimoId = ult.id;
        await Promise.all([carregarLimites(), carregarPessoais(), carregarMetas(), carregarHistorico(), carregarUsuarios()]);
      }
      sources.planilha.refreshing = false;
      sources.arquivo = ok([{modificado: ult.planilha_alterada_em, enviado: ult.sincronizado_em, verificado: st && st.verificado_em, sync_ok: st ? st.ok : null, erro: st && st.erro, lido_em: new Date().toISOString()}]);
    } catch (e) {
      console.error(e);
      if (sources.planilha.status === 'ok') { sources.planilha.refreshing = false; sources.arquivo = {status: 'error', data: sources.arquivo.data, message: String(e.message || e)}; }
      else sources.planilha = {status: 'error', data: [], message: String(e.message || e)};
    }
    changed();
  }

  // ---------- login ----------
  const $ = (s) => document.querySelector(s);
  function tela(qual, texto) {
    $('#tela-login').hidden = qual !== 'login';
    $('#tela-negado').hidden = qual !== 'negado';
    $('#px-app').hidden = qual !== 'app';
    if (texto) document.querySelectorAll('[data-email]').forEach((e) => { e.textContent = texto; });
  }
  async function entrar() {
    const {data: s} = await sb.auth.getSession();
    user = s.session ? s.session.user : null;
    if (!user) { tela('login'); return; }
    const {data: cad} = await sb.rpc('meu_acesso');
    if (!cad) { tela('negado', user.email); return; }
    perfil = cad.perfil;
    tela('app', user.email + (cad.perfil === 'gerencia' ? ' · gerência' : ''));
    try { if (!sessionStorage.getItem('msv_login')) { sessionStorage.setItem('msv_login', '1'); window.MSV_API.registrar('login', navigator.userAgent.includes('Mobile') ? 'celular' : 'computador'); } } catch (e) {}
    document.querySelectorAll('[data-so-gerencia]').forEach((e) => { e.hidden = cad.perfil !== 'gerencia'; });
    if (!started) {
      started = true;
      onDataFns.forEach((f) => f());
      runDraws();
      await carregar(true);
      setInterval(() => carregar(false), Math.max(30, CFG.ATUALIZAR_A_CADA_SEGUNDOS || 60) * 1000);
      setInterval(() => runDraws('sync'), 30000);
    }
  }
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-login-email]').forEach((f) => f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const email = f.querySelector('input').value.trim();
      const {error} = await sb.auth.signInWithOtp({email, options: {emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true}});
      document.querySelectorAll('[data-login-enviado]').forEach((p) => { p.hidden = !!error; });
      document.querySelectorAll('[data-login-erro]').forEach((p) => { p.hidden = !error; });
    }));
    document.querySelectorAll('[data-sair]').forEach((b) => b.addEventListener('click', async () => { await sb.auth.signOut(); location.reload(); }));
    new MutationObserver((ms) => { if (ms.some((m) => m.target.matches && m.target.matches('.px-page, .px-modal, .px-tablewrap, #px-app'))) schedule(); })
      .observe(document.body, {subtree: true, attributes: true, attributeFilter: ['hidden']});
    let rt = null;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => runDraws(), 200); });
    sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' && !started) entrar(); });
    entrar();
  });
})();

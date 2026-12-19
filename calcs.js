// Camada de tratamento: uma linha por candidato da aba MOBILIZAÇÃO, cruzada com o CRONOGRAMA SSMA pelo nome.
// Nada é escrito na planilha. Ausência de informação fica vazia ("Sem informação"), nunca vira data.
// Equivalente ao DIATRABALHO (WORKDAY) da planilha: soma n dias úteis (seg a sex, sem feriados) a uma data AAAA-MM-DD.
function msvWorkday(iso, n) {
  if (!iso) return null;
  const t = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  let k = 0;
  while (k < n) { t.setUTCDate(t.getUTCDate() + 1); const w = t.getUTCDay(); if (w !== 0 && w !== 6) k++; }
  return t.toISOString().slice(0, 10);
}
dash.calc('colab', {
  title: 'Colaboradores em mobilização (tratado)',
  description: 'Uma linha por candidato da aba MOBILIZAÇÃO, com o cronograma SSMA, a etapa atual, os dias sem movimentação e as classificações calculadas para hoje.',
  inputs: ['planilha', 'limites'],
  fn: (planilha, limites) => {
    const L = Object.assign({atencao: 3, atrasado: 5, critico: 7, cliente: 5, chegada_critico: 3}, (limites && limites[0]) || {});
    for (const k of ['atencao', 'atrasado', 'critico', 'cliente', 'chegada_critico']) L[k] = Number(L[k]);
    const now = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const hoje = now.getFullYear() + '-' + p2(now.getMonth() + 1) + '-' + p2(now.getDate());
    const isD = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);
    const d = (v) => (isD(v) ? v.slice(0, 10) : null);
    const txt = (v) => (typeof v === 'string' && !isD(v) ? v : null);
    const diff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z ]+/g, ' ').replace(/\s+/g, ' ').trim();
    const cron = {};
    for (const r of planilha) if (r.aba === 'CRONOGRAMA') cron[norm(r.nome)] = r;
    const efet = new Set(planilha.filter((r) => r.aba === 'EFETIVO').map((r) => norm(r.nome)));
    const vistos = {};
    const out = [];
    for (const r of planilha) {
      if (r.aba !== 'MOBILIZACAO') continue;
      const key = norm(r.nome);
      vistos[key] = (vistos[key] || 0) + 1;
      const c = cron[key] || {};
      const passagemTxt = txt(r.passagem_solic) || txt(r.chegada);
      const local = passagemTxt === 'LOCAL';
      const res = r.result_consulta || null;
      const desist = ['NÃO TEM INTERESSE', 'REPROVADO'].includes(res) || /DESIST|REPROV|NÃO COMPARECEU/i.test(String(r.status_planilha || '') + ' ' + String(r.contratacao || ''));
      const chegadaPrev = d(r.chegada);
      const exame = d(r.exame);
      const contratacao = d(r.contratacao);
      const solic = d(r.solic_cracha) || d(c.solic_efet);
      const lib = d(r.lib_cracha) || d(c.lib_efet);
      const prevSolic = d(c.prev_solic) || d(r.prev_solic_cracha);
      const prevLib = d(r.prev_lib_cracha) || d(c.prev_lib);
      const inicio = d(c.inicio_trein);
      const conclusao = d(c.conclusao_efet) || d(c.conclusao_prev);
      const saida = d(r.saida);
      // Tipo de mobilização (derivado da coluna PASSAGEM SOLICITADA)
      let tipo = 'Sem informação';
      if (local) tipo = 'Local (Minaçu)';
      else if (d(r.passagem_solic) || d(r.dt_compra) || chegadaPrev) tipo = 'Com passagem';
      else if (passagemTxt && /POR CONTA/.test(passagemTxt)) tipo = 'Por conta própria';
      else if (passagemTxt) tipo = 'A definir (' + passagemTxt.toLowerCase() + ')';
      // Status pela regra da própria planilha (coluna STATUS da MOBILIZAÇÃO, versão de dez/2026), recalculado para hoje
      let status;
      const W = d(r.prev_solic_cracha), X = d(r.prev_lib_cracha);
      const K = d(r.dt_result_consulta);
      const localAprov = local && res === 'APROVADO' && !!K;
      const vigiaZelador = ['VIGIA', 'ZELADOR'].includes(String(r.funcao || '').trim().toUpperCase());
      if (desist) status = 'DESISTIU \\ REPROVADO';
      else if (lib) status = 'MOBILIZADO';
      else if (d(r.solic_cracha)) status = 'AVALIAÇÃO CLIENTE\\CRACHÁ';
      else if (contratacao) status = vigiaZelador ? 'VERIFICAR INTRODUTORIO' : X && hoje > X ? 'ATRASADO NÃO MOBILIZADO' : W && hoje > W ? 'ATRASADO SOLICITAÇÃO CRACHÁ' : 'CONTRATADO EM TREINAMENTO';
      else if (exame && hoje > exame) status = 'AGUARDANDO LIBERAÇÃO ASO';
      else if (!exame && (chegadaPrev ? hoje > msvWorkday(chegadaPrev, 5) : localAprov && hoje > msvWorkday(K, 5))) status = 'NÃO APRESENTADO P/ EXAME';
      else if (exame || (chegadaPrev && chegadaPrev <= hoje) || localAprov) status = 'EXAME';
      else if (saida && hoje >= saida && (!chegadaPrev || chegadaPrev > hoje)) status = 'EM VIAGEM';
      else if (res === 'APROVADO' && !txt(r.passagem_solic)) status = 'PASSAGEM';
      else status = 'PROSPECÇÃO';
      // Passagem
      let sitPassagem = 'Não solicitada';
      if (local) sitPassagem = 'Local';
      else if (chegadaPrev && chegadaPrev <= hoje) sitPassagem = 'Viagem concluída';
      else if (saida && saida <= hoje) sitPassagem = 'Em viagem';
      else if (d(r.dt_compra)) sitPassagem = 'Comprada';
      else if (d(r.passagem_solic)) sitPassagem = 'Solicitada (sem compra)';
      else if (passagemTxt) sitPassagem = passagemTxt;
      // Chegada: a planilha tem uma data de chegada. Pela regra do exame no dia da chegada, a chegada fica
      // confirmada quando há exame admissional registrado (ou quando o colaborador é local).
      const chegou = !desist && (local || !!exame);
      const atrasoCheg = !chegou && chegadaPrev && chegadaPrev < hoje ? diff(hoje, chegadaPrev) : null;
      let classCheg = 'Sem informação';
      if (desist) classCheg = 'Desistente';
      else if (chegou) classCheg = 'Chegou';
      else if (chegadaPrev) {
        const dd = diff(hoje, chegadaPrev);
        classCheg = dd < 0 ? 'No prazo' : dd === 0 ? 'Atenção' : dd < L.chegada_critico ? 'Atrasado' : 'Crítico';
      }
      // Exame
      let sitExame = 'Ainda não aplicável';
      let diasAguardExame = null;
      if (exame && exame <= hoje) sitExame = contratacao ? 'Realizado – contratado' : 'Realizado – aguardando ASO';
      else if (exame) sitExame = 'Agendado';
      else if (local && res === 'APROVADO' && !desist) { sitExame = 'Aguardando exame (local)'; diasAguardExame = d(r.dt_result_consulta) ? Math.max(0, diff(hoje, d(r.dt_result_consulta))) : null; }
      else if (chegadaPrev && chegadaPrev <= hoje) { sitExame = chegadaPrev < hoje ? 'Atrasado – sem exame registrado' : 'Previsto para hoje'; diasAguardExame = diff(hoje, chegadaPrev); }
      else if (chegadaPrev) sitExame = 'Agendado (no dia da chegada)';
      const esperaExame = exame && chegadaPrev ? diff(exame, chegadaPrev) : null;
      const contratado = !!(contratacao && contratacao <= hoje);
      // Treinamento
      let sitTrein = 'Aguardando contratação';
      if (contratado) {
        if (!inicio) sitTrein = 'Sem cronograma';
        else if (inicio > hoje) sitTrein = 'Aguardando início';
        else if (conclusao && conclusao < hoje) sitTrein = 'Concluído';
        else sitTrein = 'Em treinamento';
      }
      // Crachá: quem está com a responsabilidade
      let sitCracha = 'Não iniciado';
      let resp = '—';
      let diasCliente = null;
      if (lib) { sitCracha = 'Liberado pelo cliente'; resp = 'Concluído'; }
      else if (solic) {
        diasCliente = diff(hoje, solic);
        resp = 'Cliente';
        sitCracha = prevLib && prevLib < hoje ? 'Solicitado – liberação atrasada (cliente)' : 'Solicitado – aguardando cliente';
      } else if (contratado) {
        resp = 'PAREX';
        sitCracha = prevSolic && prevSolic < hoje ? 'Solicitação atrasada (PAREX)' : prevSolic === hoje ? 'Solicitar hoje (PAREX)' : 'Pendente de solicitação (PAREX)';
      }
      // Etapa atual do funil
      const passos = [
        true,
        !!d(r.dt_consulta),
        res === 'APROVADO',
        local || !!d(r.passagem_solic) || !!d(r.dt_compra),
        local || !!(saida && saida <= hoje),
        local || !!(chegadaPrev && chegadaPrev <= hoje) || !!exame,
        !!(exame && exame <= hoje),
        contratado,
        contratado && !!inicio && inicio <= hoje,
        contratado && !!conclusao && conclusao < hoje,
        !!solic,
        !!lib,
        !!lib || efet.has(key),
      ];
      let etapaN = 1;
      for (let i = 0; i < passos.length; i++) if (passos[i]) etapaN = i + 1;
      const ETAPAS = ['Prospecção', 'Consulta de CPF', 'Aprovação', 'Passagem', 'Em viagem', 'Chegada em Minaçu', 'Exame admissional', 'Contratação', 'Treinamento', 'Avaliação do cliente', 'Solicitação de crachá', 'Liberação de crachá', 'Mobilizado'];
      // Última movimentação: a data mais recente (até hoje) entre as etapas registradas
      const marcos = [
        ['Currículo recebido', d(r.dt_curriculo)], ['Contato', d(r.dt_contato)], ['Consulta de CPF', d(r.dt_consulta)],
        ['Resultado do CPF', d(r.dt_result_consulta)], ['Passagem solicitada', d(r.passagem_solic)], ['Passagem comprada', d(r.dt_compra)],
        ['Saída de viagem', saida], ['Chegada em Minaçu', chegadaPrev], ['Exame admissional', exame], ['Contratação', contratacao],
        ['Início dos treinamentos', contratado ? inicio : null], ['Conclusão dos treinamentos', contratado ? conclusao : null], ['Solicitação de crachá', solic], ['Liberação de crachá', lib],
      ].filter((m) => m[1] && m[1] <= hoje);
      marcos.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
      const ult = marcos.length ? marcos[marcos.length - 1] : null;
      const diasSemMov = ult ? diff(hoje, ult[1]) : null;
      const futuros = [
        ['Chegada prevista', !chegou && chegadaPrev && chegadaPrev > hoje ? chegadaPrev : null],
        ['Saída de viagem', !local && saida && saida > hoje ? saida : null],
        ['Início dos treinamentos', contratado && inicio && inicio > hoje ? inicio : null],
        ['Conclusão dos treinamentos', contratado && conclusao && conclusao >= hoje && inicio && inicio <= hoje ? conclusao : null],
        ['Solicitação de crachá', contratado && !solic && prevSolic && prevSolic > hoje ? prevSolic : null],
        ['Contratação', !contratado && d(r.contratacao) && d(r.contratacao) > hoje ? d(r.contratacao) : null],
      ].filter((f) => f[1]);
      futuros.sort((a, b) => (a[1] < b[1] ? -1 : 1));
      // Radar de gargalos por prazo da etapa: o que está pendente, com quem, desde quando e até quando deveria ter sido resolvido.
      // Prazo = previsão calculada pela própria planilha (exame, contratação, crachá, liberação). Sem previsão na planilha,
      // conta-se o tempo na etapa desde a data de entrada nela.
      const br = (v) => (v ? v.split('-').reverse().join('/') : '—');
      const maxD = (...xs) => xs.filter(Boolean).sort().pop() || null;
      let pend = null, respPend = null, refPend = null, prazo = null;
      const passTxt = txt(r.passagem_solic);
      const emEspera = status === 'PROSPECÇÃO' && !!passTxt && passTxt !== 'LOCAL';
      if (status === 'PROSPECÇÃO') {
        pend = emEspera ? 'Candidato: ' + passTxt.toLowerCase() : res === 'AGUARDANDO' || (d(r.dt_consulta) && !res) ? 'Resultado da consulta do CPF' : 'Contato e consulta do CPF';
        respPend = emEspera ? 'Candidato' : 'RH / Recrutamento';
        refPend = maxD(d(r.dt_curriculo), d(r.dt_contato), d(r.dt_consulta), K);
      } else if (status === 'PASSAGEM') {
        respPend = 'Logística (passagens)';
        if (d(r.dt_compra)) { pend = 'Saída de viagem'; refPend = d(r.dt_compra); prazo = saida; }
        else if (d(r.passagem_solic)) { pend = 'Compra da passagem'; refPend = d(r.passagem_solic); }
        else { pend = 'Solicitar passagem'; refPend = K; }
      } else if (status === 'EM VIAGEM') {
        pend = 'Chegada em Minaçu'; respPend = 'Logística (passagens)'; refPend = saida; prazo = chegadaPrev;
      } else if (status === 'EXAME') {
        pend = 'Exame admissional'; respPend = 'RH / Medicina do trabalho'; refPend = chegadaPrev || K; prazo = d(r.prev_exame) || chegadaPrev;
      } else if (status === 'NÃO APRESENTADO P/ EXAME') {
        pend = 'Candidato não se apresentou para o exame'; respPend = 'Candidato / RH'; refPend = chegadaPrev || K; prazo = d(r.prev_exame) || chegadaPrev;
      } else if (status === 'AGUARDANDO LIBERAÇÃO ASO') {
        pend = 'Liberação do ASO e contratação'; respPend = 'Medicina / DP'; refPend = exame; prazo = d(r.prev_contratacao) || msvWorkday(exame, 1);
      } else if (status === 'CONTRATADO EM TREINAMENTO' || status === 'VERIFICAR INTRODUTORIO') {
        pend = status === 'VERIFICAR INTRODUTORIO' ? 'Verificar introdutório (vigia/zelador) e solicitar crachá' : 'Treinamentos e solicitação do crachá';
        respPend = 'SSMA (PAREX)'; refPend = contratacao; prazo = W || prevSolic;
      } else if (status === 'ATRASADO SOLICITAÇÃO CRACHÁ' || status === 'ATRASADO NÃO MOBILIZADO') {
        pend = 'Solicitar crachá ao cliente'; respPend = 'SSMA (PAREX)'; refPend = contratacao; prazo = W || prevSolic;
      } else if (status === 'AVALIAÇÃO CLIENTE\\CRACHÁ') {
        pend = 'Avaliação e liberação do crachá'; respPend = 'Cliente'; refPend = solic; prazo = X || prevLib;
      }
      const diasNaEtapa = refPend && refPend <= hoje ? diff(hoje, refPend) : null;
      const diasAtraso = prazo ? diff(hoje, prazo) : null;
      let gargalo;
      let motivo = '';
      if (desist) { gargalo = 'Desistente'; motivo = 'Desistiu ou foi reprovado'; }
      else if (lib) { gargalo = 'Concluído'; motivo = 'Crachá liberado'; }
      else if (solic) {
        gargalo = 'Aguardando cliente';
        motivo = 'Crachá solicitado há ' + diasCliente + ' dia(s)' + (diasAtraso > 0 ? ', liberação prevista para ' + br(prazo) + ' (vencida)' : '') + ' – depende do cliente';
      } else if (emEspera) { gargalo = 'Em espera'; motivo = pend + (diasNaEtapa != null ? ' · ' + diasNaEtapa + ' dia(s) desde ' + br(refPend) : ''); }
      else if (prazo && diasAtraso <= 0) {
        gargalo = 'Normal';
        motivo = pend + ': prazo ' + (diasAtraso === 0 ? 'vence hoje' : 'até ' + br(prazo));
      } else if (prazo) {
        // Prazo da planilha já vencido: pelo menos Atenção; Atrasado e Crítico pelos limites da gerência (dias além do prazo)
        gargalo = diasAtraso >= L.critico ? 'Crítico' : diasAtraso >= L.atrasado ? 'Atrasado' : 'Atenção';
        motivo = pend + ': prazo era ' + br(prazo) + ' (' + diasAtraso + ' dia(s) de atraso)';
      } else if (diasNaEtapa != null) {
        gargalo = diasNaEtapa >= L.critico ? 'Crítico' : diasNaEtapa >= L.atrasado ? 'Atrasado' : diasNaEtapa >= L.atencao ? 'Atenção' : 'Normal';
        motivo = pend + ': ' + diasNaEtapa + ' dia(s) na etapa, desde ' + br(refPend);
      } else if (futuros.length) { gargalo = 'Normal'; motivo = futuros[0][0] + ' prevista para ' + br(futuros[0][1]); }
      else if (diasSemMov == null) { gargalo = 'Sem informação'; motivo = 'Nenhuma data registrada'; }
      else {
        gargalo = diasSemMov >= L.critico ? 'Crítico' : diasSemMov >= L.atrasado ? 'Atrasado' : diasSemMov >= L.atencao ? 'Atenção' : 'Normal';
        motivo = diasSemMov + ' dia(s) desde: ' + ult[0];
      }
      const cidade = r.cidade || null;
      const ufm = cidade ? /\(([A-Z]{2})\)|[\/\- ]([A-Z]{2})$/.exec(String(cidade).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim()) : null;
      out.push({
        nome: r.nome, linha: r.linha, qtd: r.qtd, funcao: r.funcao || 'Sem informação', setor: r.setor || 'Sem informação', cidade: cidade || 'Sem informação',
        uf: ufm ? ufm[1] || ufm[2] : 'Sem informação', indicacao: r.indicacao || 'Sem informação', tipo_mob: tipo,
        status: status, status_planilha: r.status_planilha || null, desistente: desist,
        dt_curriculo: d(r.dt_curriculo), dt_contato: d(r.dt_contato), dt_consulta: d(r.dt_consulta), dt_result_consulta: d(r.dt_result_consulta),
        consulta_cpf: res || (d(r.dt_consulta) ? 'Aguardando resultado' : 'Não consultado'),
        passagem_solic: d(r.passagem_solic), dt_compra: d(r.dt_compra), saida: saida, sit_passagem: sitPassagem,
        chegada_prev: chegadaPrev, hora_chegada: typeof r.hora_chegada === 'string' && /^\d\d:\d\d$/.test(r.hora_chegada) ? r.hora_chegada : null,
        chegou: chegou, chegada_conf: local ? 'Local' : exame, dias_atraso_chegada: atrasoCheg, class_chegada: classCheg,
        prev_exame: d(r.prev_exame), exame: exame, sit_exame: sitExame, dias_aguard_exame: diasAguardExame, espera_exame: esperaExame,
        prev_contratacao: d(r.prev_contratacao), contratacao: contratacao, contratado: contratado,
        inicio_trein: inicio, conclusao_trein: conclusao, conclusao_efetiva: !!d(c.conclusao_efet), sit_trein: sitTrein, situacao_cronograma: c.situacao || null,
        prev_solic: prevSolic, solic: solic, prev_lib: prevLib, lib: lib, sit_cracha: sitCracha, resp_cracha: resp, dias_aguard_cliente: diasCliente,
        dias_conc_solic: solic && conclusao ? diff(solic, conclusao) : null, dias_solic_lib: lib && solic ? diff(lib, solic) : null,
        etapa_n: etapaN, etapa: ETAPAS[etapaN - 1],
        ult_mov: ult ? ult[1] : null, ult_mov_etapa: ult ? ult[0] : null, dias_sem_mov: diasSemMov,
        prox_etapa: futuros.length ? futuros[0][0] : null, prox_data: futuros.length ? futuros[0][1] : null,
        gargalo: gargalo, motivo: motivo, duplicado: false,
        pendencia: pend || (lib ? 'Concluído' : desist ? 'Desistente' : null), resp_pend: respPend, ref_pend: refPend, prazo_etapa: prazo,
        dias_na_etapa: diasNaEtapa, dias_atraso_etapa: diasAtraso != null && diasAtraso > 0 ? diasAtraso : null, em_espera: emEspera,
        garg_ordem: ({'Crítico': 5, 'Atrasado': 4, 'Atenção': 3, 'Aguardando cliente': 2, 'Em espera': 1, 'Normal': 0}[gargalo] || 0) * 1000 + Math.min(999, Math.max(0, diasAtraso > 0 ? diasAtraso : diasNaEtapa || 0)),
      });
    }
    for (const o of out) o.duplicado = vistos[norm(o.nome)] > 1;
    return out;
  },
});

// Filtros globais aplicados
dash.calc('colab_f', {
  title: 'Colaboradores (com os filtros da página)',
  description: 'As mesmas linhas, só com os filtros globais aplicados (setor, função, status, cidade, indicação, tipo e período de chegada).',
  inputs: ['colab'],
  fn: (colab) => {
    const p = dash.params();
    const eq = (v, f) => !f || String(v) === String(f);
    return colab.filter((c) => eq(c.setor, p.f_setor) && eq(c.funcao, p.f_funcao) && eq(c.status, p.f_status) && eq(c.uf, p.f_uf) &&
      eq(c.indicacao, p.f_indic) && eq(c.tipo_mob, p.f_tipo) &&
      (!p.f_de || (c.chegada_prev && c.chegada_prev >= p.f_de)) && (!p.f_ate || (c.chegada_prev && c.chegada_prev <= p.f_ate)));
  },
});

dash.calc('efetivo_f', {
  title: 'Efetivo mobilizado (aba EFETIVO)',
  description: 'Colaboradores já no efetivo do projeto, com os filtros de setor e função aplicados (a aba não tem cidade nem indicação).',
  inputs: ['planilha'],
  fn: (planilha) => {
    const p = dash.params();
    return planilha.filter((r) => r.aba === 'EFETIVO' && (!p.f_setor || r.setor === p.f_setor) && (!p.f_funcao || r.funcao === p.f_funcao))
      .map((r) => ({nome: r.nome, chapa: r.chapa, funcao: r.funcao, setor: r.setor, tipo: r.tipo, admissao: r.admissao, mao_obra: r.mao_obra, cracha: r.cracha, transferencia: r.transferencia}));
  },
});

dash.calc('kpis', {
  title: 'Indicadores do painel executivo',
  description: 'Contagens sobre os colaboradores filtrados. Desistentes ficam fora de todas as contagens de processo.',
  inputs: ['colab_f', 'efetivo_f'],
  fn: (colab_f, efetivo_f) => {
    const a = colab_f.filter((c) => !c.desistente);
    const em = a.filter((c) => !c.lib);
    return [{
      em_processo: em.length,
      mobilizados: efetivo_f.filter((e) => String(e.cracha || '').toUpperCase() === 'LIBERADO').length,
      efetivo_total: efetivo_f.length,
      chegaram: a.filter((c) => c.chegou).length,
      nao_chegaram: em.filter((c) => !c.chegou).length,
      chegada_vencida: em.filter((c) => !c.chegou && c.dias_atraso_chegada != null).length,
      aguard_exame: a.filter((c) => !c.exame && (c.dias_aguard_exame != null)).length,
      aguard_trein: a.filter((c) => c.exame && ['Aguardando contratação', 'Aguardando início', 'Sem cronograma'].includes(c.sit_trein)).length,
      cracha_pendente: a.filter((c) => c.resp_cracha === 'PAREX' && /atrasada|hoje/.test(c.sit_cracha)).length,
      cracha_cliente: a.filter((c) => c.resp_cracha === 'Cliente').length,
      cracha_liberado: a.filter((c) => c.lib).length,
      criticos: a.filter((c) => c.gargalo === 'Atrasado' || c.gargalo === 'Crítico').length,
      desistentes: colab_f.filter((c) => c.desistente).length,
      chegam_hoje: em.filter((c) => !c.chegou && c.chegada_prev === (new Date()).toLocaleDateString('sv-SE')).length,
    }];
  },
});

dash.calc('chegadas_dia', {
  title: 'Chegadas previstas × confirmadas por dia',
  description: 'Prevista: data CHEGADA EM MINAÇU. Confirmada: data do exame admissional (o exame é feito no dia da chegada). Locais ficam fora.',
  inputs: ['colab_f'],
  fn: (colab_f) => {
    const a = colab_f.filter((c) => !c.desistente && c.tipo_mob !== 'Local (Minaçu)');
    const days = {};
    const add = (k, f) => { if (!k) return; (days[k] = days[k] || {dia: k, previstas: 0, confirmadas: 0})[f]++; };
    for (const c of a) { add(c.chegada_prev, 'previstas'); add(c.exame, 'confirmadas'); }
    return Object.values(days).sort((x, y) => (x.dia < y.dia ? -1 : 1));
  },
});

dash.calc('chegadas_kpi', {
  title: 'Cumprimento das chegadas previstas',
  description: 'Entre quem tinha chegada prevista até ontem, quantos têm a chegada confirmada por exame registrado.',
  inputs: ['colab_f'],
  fn: (colab_f) => {
    const hoje = new Date().toLocaleDateString('sv-SE');
    const a = colab_f.filter((c) => !c.desistente && c.tipo_mob !== 'Local (Minaçu)' && c.chegada_prev && c.chegada_prev < hoje);
    const conf = a.filter((c) => c.chegou).length;
    const prox = colab_f.filter((c) => !c.desistente && !c.chegou && c.chegada_prev && c.chegada_prev >= hoje);
    return [{previstas_vencidas: a.length, confirmadas: conf, nao_confirmadas: a.length - conf, cumprimento: a.length ? conf / a.length : null,
      proximos_7: prox.filter((c) => c.chegada_prev <= new Date(Date.now() + 7 * 864e5).toLocaleDateString('sv-SE')).length, a_caminho: prox.length}];
  },
});

dash.calc('exames_kpi', {
  title: 'Indicadores de exame admissional',
  description: 'Aguardando: chegada prevista já passou (ou local aprovado) e sem exame. Atrasado: chegada anterior a hoje e sem exame. Espera média: dias entre a chegada e o exame.',
  inputs: ['colab_f'],
  fn: (colab_f) => {
    const a = colab_f.filter((c) => !c.desistente);
    const esp = a.map((c) => c.espera_exame).filter((v) => v != null && v >= 0);
    return [{
      aguardando: a.filter((c) => !c.exame && c.dias_aguard_exame != null).length,
      agendados: a.filter((c) => /^Agendado/.test(c.sit_exame)).length,
      realizados: a.filter((c) => c.exame && c.sit_exame.startsWith('Realizado')).length,
      aguard_resultado: a.filter((c) => c.sit_exame === 'Realizado – aguardando ASO').length,
      atrasados: a.filter((c) => c.sit_exame === 'Atrasado – sem exame registrado' || (c.sit_exame === 'Aguardando exame (local)' && c.dias_aguard_exame >= 3)).length,
      espera_media: esp.length ? esp.reduce((s, v) => s + v, 0) / esp.length : null,
    }];
  },
});

dash.calc('trein_kpi', {
  title: 'Indicadores de contratação e treinamento',
  description: 'Treinamentos pelo CRONOGRAMA SSMA (início e conclusão previstos ou efetivos).',
  inputs: ['colab_f'],
  fn: (colab_f) => {
    const a = colab_f.filter((c) => !c.desistente);
    return [{
      aguard_contratacao: a.filter((c) => c.exame && !c.contratado).length,
      contratados: a.filter((c) => c.contratado).length,
      aguard_inicio: a.filter((c) => c.sit_trein === 'Aguardando início').length,
      em_treinamento: a.filter((c) => c.sit_trein === 'Em treinamento').length,
      concluidos: a.filter((c) => c.sit_trein === 'Concluído').length,
      sem_cronograma: a.filter((c) => c.sit_trein === 'Sem cronograma').length,
    }];
  },
});

dash.calc('trein_dia', {
  title: 'Treinamentos por dia (início e conclusão previstos)',
  description: 'Quantos colaboradores contratados ou com exame começam e terminam os treinamentos em cada dia, pelo CRONOGRAMA SSMA.',
  inputs: ['colab_f'],
  fn: (colab_f) => {
    const days = {};
    const add = (k, f) => { if (!k) return; (days[k] = days[k] || {dia: k, inicios: 0, conclusoes: 0})[f]++; };
    for (const c of colab_f) if (!c.desistente && c.exame) { add(c.inicio_trein, 'inicios'); add(c.conclusao_trein, 'conclusoes'); }
    return Object.values(days).sort((x, y) => (x.dia < y.dia ? -1 : 1));
  },
});

dash.calc('cracha_kpi', {
  title: 'Indicadores de crachá',
  description: 'PAREX: contratado e crachá ainda não solicitado. Cliente: solicitado e não liberado. Tempos médios só onde as duas datas existem.',
  inputs: ['colab_f'],
  fn: (colab_f) => {
    const a = colab_f.filter((c) => !c.desistente);
    const avg = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
    return [{
      nao_solicitados: a.filter((c) => c.resp_cracha === 'PAREX').length,
      solicitados: a.filter((c) => c.solic).length,
      aguard_avaliacao: a.filter((c) => c.sit_cracha === 'Solicitado – aguardando cliente').length,
      aguard_liberacao: a.filter((c) => c.sit_cracha === 'Solicitado – liberação atrasada (cliente)').length,
      liberados: a.filter((c) => c.lib).length,
      atrasadas: a.filter((c) => c.sit_cracha === 'Solicitação atrasada (PAREX)').length,
      solicitar_hoje: a.filter((c) => c.sit_cracha === 'Solicitar hoje (PAREX)').length,
      media_conc_solic: avg(a.map((c) => c.dias_conc_solic).filter((v) => v != null)),
      media_solic_lib: avg(a.map((c) => c.dias_solic_lib).filter((v) => v != null)),
    }];
  },
});

dash.calc('gargalo_kpi', {
  title: 'Radar de gargalos – contagem por classificação',
  description: 'Classificação pelo prazo da etapa atual (previsões da planilha) ou, sem previsão, pelos dias na etapa, com os limites da gerência. Crachá com o cliente fica em "Aguardando cliente"; candidato que avisou que vem depois fica em "Em espera".',
  inputs: ['colab_f'],
  fn: (colab_f) => {
    const ordem = ['Normal', 'Atenção', 'Atrasado', 'Crítico', 'Aguardando cliente', 'Em espera', 'Sem informação'];
    const a = colab_f.filter((c) => !c.desistente && c.gargalo !== 'Concluído');
    return ordem.map((g) => ({classe: g, pessoas: a.filter((c) => c.gargalo === g).length}));
  },
});

// Radar por etapa: onde a fila está parada e com quem está a pendência
const MSV_GARG_ATIVO = (c) => !c.desistente && !c.lib && c.pendencia && c.gargalo !== 'Concluído';
dash.calc('gargalo_etapas', {
  title: 'Radar de gargalos por pendência',
  description: 'Uma linha por pendência (etapa atual). Fila: pessoas na pendência. Atrasados: Atenção, Atrasado ou Crítico. Maior espera: mais dias na etapa. Tempo médio histórico: média de dias que essa etapa levou para quem já passou por ela.',
  inputs: ['colab_f'],
  fn: (colab_f) => {
    const avg = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
    const hist = (a, b) => avg(colab_f.filter((c) => !c.desistente && c[a] && c[b] && c[b] >= c[a]).map((c) => msvDiff(c[b], c[a])));
    const HIST = {
      'Solicitar passagem': hist('dt_result_consulta', 'passagem_solic'), 'Compra da passagem': hist('passagem_solic', 'dt_compra'),
      'Saída de viagem': hist('dt_compra', 'saida'), 'Chegada em Minaçu': hist('saida', 'chegada_prev'),
      'Exame admissional': hist('chegada_prev', 'exame'), 'Liberação do ASO e contratação': hist('exame', 'contratacao'),
      'Treinamentos e solicitação do crachá': hist('contratacao', 'solic'), 'Solicitar crachá ao cliente': hist('contratacao', 'solic'),
      'Verificar introdutório (vigia/zelador) e solicitar crachá': hist('contratacao', 'solic'), 'Avaliação e liberação do crachá': hist('solic', 'lib'),
    };
    const g = {};
    for (const c of colab_f) {
      if (!MSV_GARG_ATIVO(c)) continue;
      const k = c.em_espera ? 'Candidato em espera' : c.pendencia;
      const o = (g[k] = g[k] || {pendencia: k, responsavel: c.resp_pend || 'Sem informação', etapa_n: c.etapa_n, fila: 0, no_prazo: 0, atencao: 0, atrasado: 0, critico: 0, atrasados: 0, maior_espera: null, soma: 0, n: 0, tempo_medio_hist: HIST[k] == null ? null : HIST[k]});
      o.fila++;
      if (c.gargalo === 'Normal') o.no_prazo++;
      if (c.gargalo === 'Atenção') o.atencao++;
      if (c.gargalo === 'Atrasado') o.atrasado++;
      if (c.gargalo === 'Crítico') o.critico++;
      if (['Atenção', 'Atrasado', 'Crítico'].includes(c.gargalo)) o.atrasados++;
      if (c.dias_na_etapa != null) { o.maior_espera = Math.max(o.maior_espera || 0, c.dias_na_etapa); o.soma += c.dias_na_etapa; o.n++; }
    }
    return Object.values(g).map((o) => Object.assign(o, {espera_media: o.n ? o.soma / o.n : null, pct_atrasado: o.fila ? o.atrasados / o.fila : null}))
      .sort((a, b) => b.critico - a.critico || b.atrasados - a.atrasados || b.fila - a.fila);
  },
});

dash.calc('gargalo_resp', {
  title: 'Pendências atrasadas por responsável',
  description: 'Quantas pessoas estão em Atenção, Atrasado ou Crítico (no cliente: crachá aguardando há mais dias que o limite da gerência), agrupadas por quem precisa agir (logística, RH, medicina, SSMA, cliente ou o próprio candidato).',
  inputs: ['colab_f', 'limites'],
  fn: (colab_f, limites) => {
    const limCli = Number(((limites && limites[0]) || {}).cliente || 5);
    const g = {};
    for (const c of colab_f) {
      if (!MSV_GARG_ATIVO(c)) continue;
      const k = c.resp_pend || 'Sem informação';
      const o = (g[k] = g[k] || {responsavel: k, fila: 0, atrasados: 0, criticos: 0});
      o.fila++;
      if (['Atenção', 'Atrasado', 'Crítico'].includes(c.gargalo) || (c.gargalo === 'Aguardando cliente' && c.dias_aguard_cliente >= limCli)) o.atrasados++;
      if (c.gargalo === 'Crítico') o.criticos++;
    }
    return Object.values(g).sort((a, b) => b.atrasados - a.atrasados || b.fila - a.fila);
  },
});

dash.calc('funil', {
  title: 'Funil de mobilização',
  description: 'Alcançaram: chegaram pelo menos até a etapa. Na etapa: etapa atual. Parados: na etapa e classificados como Atenção, Atrasado ou Crítico no radar de gargalos.',
  inputs: ['colab_f', 'limites'],
  fn: (colab_f, limites) => {
    const lim = Number(((limites && limites[0]) || {}).atencao || 3);
    const ETAPAS = ['Prospecção', 'Consulta de CPF', 'Aprovação', 'Passagem', 'Em viagem', 'Chegada em Minaçu', 'Exame admissional', 'Contratação', 'Treinamento', 'Avaliação do cliente', 'Solicitação de crachá', 'Liberação de crachá', 'Mobilizado'];
    const a = colab_f.filter((c) => !c.desistente);
    let prev = null;
    return ETAPAS.map((e, i) => {
      const alc = a.filter((c) => c.etapa_n >= i + 1).length;
      const at = a.filter((c) => c.etapa_n === i + 1);
      const row = {ordem: i + 1, etapa: e, alcancaram: alc, na_etapa: at.length,
        parados: at.filter((c) => ['Atenção', 'Atrasado', 'Crítico'].includes(c.gargalo)).length,
        conversao: prev ? alc / prev : null};
      prev = alc;
      return row;
    });
  },
});

dash.calc('alertas', {
  title: 'Alertas gerenciais',
  description: 'Regras automáticas sobre os colaboradores filtrados. Prioridade 1 = alta, 2 = média, 3 = baixa.',
  inputs: ['colab_f', 'limites'],
  fn: (colab_f, limites) => {
    const L = Object.assign({atencao: 3, atrasado: 5, critico: 7, cliente: 5, chegada_critico: 3}, (limites && limites[0]) || {});
    const hoje = new Date().toLocaleDateString('sv-SE');
    const diff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);
    const out = [];
    const add = (c, pr, tipo, det, dias) => out.push({id: c.nome + ' · ' + tipo, nome: c.nome, funcao: c.funcao, setor: c.setor, prioridade: pr,
      nivel: pr === 1 ? 'Alta' : pr === 2 ? 'Média' : 'Baixa', tipo, detalhe: det, dias: dias == null ? null : dias});
    for (const c of colab_f) {
      if (c.desistente || c.lib) continue;
      if (c.sit_exame === 'Atrasado – sem exame registrado') add(c, c.dias_aguard_exame >= Number(L.chegada_critico) ? 1 : 2, 'Chegada prevista vencida sem exame', 'Chegada prevista em ' + c.chegada_prev.split('-').reverse().join('/') + '; nenhum exame registrado (não chegou ou não fez exame)', c.dias_aguard_exame);
      if (c.sit_exame === 'Aguardando exame (local)' && c.dias_aguard_exame >= Number(L.atencao)) add(c, 2, 'Local aprovado sem exame', 'CPF aprovado há ' + c.dias_aguard_exame + ' dia(s) e sem exame registrado', c.dias_aguard_exame);
      if (c.sit_exame === 'Realizado – aguardando ASO') { const dd = diff(hoje, c.exame); if (dd >= Number(L.atencao)) add(c, dd >= Number(L.critico) ? 1 : 2, 'Exame aguardando liberação há muitos dias', 'Exame em ' + c.exame.split('-').reverse().join('/') + ' e ainda sem contratação', dd); }
      if (c.sit_cracha === 'Solicitação atrasada (PAREX)') add(c, 1, 'Treinamento concluído e crachá não solicitado', 'Solicitação prevista para ' + c.prev_solic.split('-').reverse().join('/'), diff(hoje, c.prev_solic));
      if (c.sit_cracha === 'Solicitar hoje (PAREX)') add(c, 2, 'Crachá deve ser solicitado hoje', 'Previsão de solicitação: hoje', 0);
      if (c.resp_cracha === 'Cliente' && c.dias_aguard_cliente >= Number(L.cliente)) add(c, 2, 'Crachá aguardando o cliente há muito tempo', 'Solicitado em ' + c.solic.split('-').reverse().join('/'), c.dias_aguard_cliente);
      if (c.gargalo === 'Crítico' || c.gargalo === 'Atrasado') add(c, c.gargalo === 'Crítico' ? 1 : 2, 'Gargalo: ' + (c.resp_pend || 'etapa parada'), c.motivo, c.dias_atraso_etapa != null ? c.dias_atraso_etapa : c.dias_na_etapa != null ? c.dias_na_etapa : c.dias_sem_mov);
      if (c.passagem_solic && !c.dt_compra && c.tipo_mob === 'Com passagem' && diff(hoje, c.passagem_solic) >= 2) add(c, 2, 'Passagem solicitada e não comprada', 'Solicitada em ' + c.passagem_solic.split('-').reverse().join('/'), diff(hoje, c.passagem_solic));
      const falta = [];
      if (c.funcao === 'Sem informação') falta.push('função');
      if (c.setor === 'Sem informação') falta.push('setor');
      if (c.cidade === 'Sem informação') falta.push('cidade');
      if (c.consulta_cpf === 'APROVADO' && c.tipo_mob === 'Sem informação') falta.push('situação da passagem');
      if (c.duplicado) falta.push('nome repetido na planilha');
      if (falta.length) add(c, 3, 'Informações incompletas', 'Falta: ' + falta.join(', '), null);
    }
    return out.sort((x, y) => x.prioridade - y.prioridade || (y.dias || 0) - (x.dias || 0));
  },
});

dash.calc('alertas_kpi', {
  title: 'Alertas por prioridade',
  description: 'Quantidade de alertas abertos por prioridade.',
  inputs: ['alertas'],
  fn: (alertas) => [{alta: alertas.filter((a) => a.prioridade === 1).length, media: alertas.filter((a) => a.prioridade === 2).length, baixa: alertas.filter((a) => a.prioridade === 3).length, pessoas: new Set(alertas.map((a) => a.nome)).size}],
});

dash.calc('por_etapa', {
  title: 'Colaboradores por etapa atual',
  description: 'Etapa mais avançada que cada colaborador já alcançou (desistentes fora).',
  inputs: ['funil'],
  fn: (funil) => funil.map((f) => ({etapa: f.etapa, pessoas: f.na_etapa, parados: f.parados})),
});

function msvAgg(dim) {
  return (colab_f) => {
    const g = {};
    for (const c of colab_f) {
      if (c.desistente) continue;
      const k = c[dim] || 'Sem informação';
      const o = (g[k] = g[k] || {grupo: k, total: 0, pendentes_chegada: 0, aguard_exame: 0, atrasados: 0, mobilizados: 0});
      o.total++;
      if (!c.chegou && !c.lib) o.pendentes_chegada++;
      if (!c.exame && c.dias_aguard_exame != null) o.aguard_exame++;
      if (c.gargalo === 'Atrasado' || c.gargalo === 'Crítico') o.atrasados++;
      if (c.lib) o.mobilizados++;
    }
    return Object.values(g).sort((a, b) => b.pendentes_chegada - a.pendentes_chegada || b.total - a.total);
  };
}
dash.calc('agg_setor', {title: 'Por setor', description: 'Totais por setor: em processo, pendentes de chegada, aguardando exame e atrasados/críticos.', inputs: ['colab_f'], fn: msvAgg('setor')});
dash.calc('agg_funcao', {title: 'Por função', description: 'Totais por função.', inputs: ['colab_f'], fn: msvAgg('funcao')});
dash.calc('agg_uf', {title: 'Por estado de origem', description: 'Totais pelo estado (UF) tirado da coluna CIDADE.', inputs: ['colab_f'], fn: msvAgg('uf')});
dash.calc('agg_indicacao', {title: 'Por indicação de currículo', description: 'Totais pela coluna INDICAÇÃO CURRÍCULO.', inputs: ['colab_f'], fn: msvAgg('indicacao')});
dash.calc('agg_tipo', {title: 'Por tipo de mobilização', description: 'Totais pelo tipo de mobilização (derivado da coluna PASSAGEM SOLICITADA).', inputs: ['colab_f'], fn: msvAgg('tipo_mob')});



dash.calc('limites_vivos', {
  title: 'Parâmetros da gerência em uso',
  description: 'Limites salvos pela gerência; onde nada foi salvo valem 3, 5 e 7 dias, 5 dias para crachá com o cliente e 3 dias para chegada crítica.',
  inputs: ['limites'],
  fn: (limites) => {
    const L = Object.assign({atencao: 3, atrasado: 5, critico: 7, cliente: 5, chegada_critico: 3}, (limites && limites[0]) || {});
    const n = (v) => Number(v);
    return [{atencao: n(L.atencao), atrasado: n(L.atrasado), critico: n(L.critico), cliente: n(L.cliente), chegada_critico: n(L.chegada_critico), chegada_critico_menos1: n(L.chegada_critico) - 1}];
  },
});

// ---------- Melhorias: prazos, metas, qualidade, responsáveis, histórico ----------
function msvNorm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
function msvDiff(a, b) { return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000); }
function msvCadastroIdx(pessoais) {
  const m = {};
  for (const p of pessoais || []) { const k = msvNorm(p.nome); if (k && !m[k]) m[k] = p; }
  return m;
}

dash.calc('prazos', {
  title: 'Tempo entre etapas',
  description: 'Dias corridos entre uma etapa e a seguinte, para quem já passou pelas duas. Mostra onde o processo demora mais. Datas fora de ordem ficam de fora (aparecem em Qualidade dos dados).',
  inputs: ['colab_f'],
  fn: (colab_f) => {
    const a = colab_f.filter((c) => !c.desistente);
    const pares = [
      ['Currículo → contato', 'dt_curriculo', 'dt_contato', 'PAREX'],
      ['Contato → consulta de CPF', 'dt_contato', 'dt_consulta', 'PAREX'],
      ['Consulta de CPF → resultado', 'dt_consulta', 'dt_result_consulta', 'PAREX'],
      ['Resultado do CPF → passagem solicitada', 'dt_result_consulta', 'passagem_solic', 'PAREX'],
      ['Passagem solicitada → comprada', 'passagem_solic', 'dt_compra', 'PAREX'],
      ['Compra → chegada em Minaçu', 'dt_compra', 'chegada_conf', 'Colaborador / viagem'],
      ['Chegada → exame admissional', 'chegada_prev', 'exame', 'PAREX / clínica'],
      ['Exame → contratação', 'exame', 'contratacao', 'PAREX'],
      ['Contratação → solicitação de crachá', 'contratacao', 'solic', 'PAREX'],
      ['Solicitação → liberação do crachá', 'solic', 'lib', 'Cliente'],
      ['Total: chegada → crachá liberado', 'chegada_prev', 'lib', 'Todos'],
    ];
    const isD = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
    return pares.map(([etapa, de, ate, resp], i) => {
      const xs = a.filter((c) => isD(c[de]) && isD(c[ate])).map((c) => msvDiff(c[ate], c[de])).filter((d) => d >= 0).sort((x, y) => x - y);
      const q = (p) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(p * (xs.length - 1) + 0.5))] : null);
      return {ordem: i + 1, etapa, responsavel: resp, pessoas: xs.length,
        media: xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null, mediana: q(0.5), p90: q(0.9), maximo: xs.length ? xs[xs.length - 1] : null};
    });
  },
});

dash.calc('metas_vs', {
  title: 'Previsto × realizado por função',
  description: 'Meta de efetivo cadastrada pela gerência, comparada com o efetivo liberado (aba EFETIVO) e com quem ainda está em mobilização para a mesma função.',
  inputs: ['metas', 'colab_f', 'efetivo_f'],
  fn: (metas, colab_f, efetivo_f) => {
    const hoje = new Date().toLocaleDateString('sv-SE');
    return (metas || []).map((m) => {
      const k = msvNorm(m.funcao);
      const real = efetivo_f.filter((e) => msvNorm(e.funcao) === k && String(e.cracha || '').toUpperCase() === 'LIBERADO').length;
      const proc = colab_f.filter((c) => msvNorm(c.funcao) === k && !c.desistente && !c.lib);
      const meta = Number(m.quantidade) || 0;
      const falta = Math.max(0, meta - real);
      const cobert = real + proc.length;
      let situacao = 'Meta atingida';
      if (falta > 0) situacao = cobert >= meta ? 'Coberta pelo processo' : 'Faltam candidatos';
      if (falta > 0 && m.data_alvo && m.data_alvo < hoje) situacao = 'Prazo vencido';
      return {funcao: m.funcao, meta, data_alvo: m.data_alvo || null, mobilizados: real, em_processo: proc.length,
        chegaram: proc.filter((c) => c.chegou).length, falta, sem_candidato: Math.max(0, meta - cobert),
        atingido: meta ? real / meta : null, dias_para_alvo: m.data_alvo ? msvDiff(m.data_alvo, hoje) : null, situacao};
    }).sort((a, b) => b.falta - a.falta);
  },
});

dash.calc('metas_kpi', {
  title: 'Totais das metas',
  description: 'Soma das metas cadastradas e do realizado.',
  inputs: ['metas_vs'],
  fn: (mv) => {
    const s = (k) => mv.reduce((t, r) => t + (r[k] || 0), 0);
    const meta = s('meta');
    return [{funcoes: mv.length, meta, mobilizados: s('mobilizados'), em_processo: s('em_processo'), falta: s('falta'), sem_candidato: s('sem_candidato'),
      atingido: meta ? Math.min(s('mobilizados'), meta) / meta : null, vencidas: mv.filter((r) => r.situacao === 'Prazo vencido').length}];
  },
});

dash.calc('qualidade', {
  title: 'Qualidade dos dados',
  description: 'Pontos da planilha que precisam ser conferidos ou corrigidos na origem. Nada é corrigido automaticamente.',
  inputs: ['colab_f', 'pessoais'],
  fn: (colab_f, pessoais) => {
    const hoje = new Date().toLocaleDateString('sv-SE');
    const fd = (v) => v.split('-').reverse().join('/');
    const out = [];
    const add = (c, gravidade, tipo, detalhe, onde) => out.push({id: c.nome + ' · ' + tipo, nome: c.nome, funcao: c.funcao, setor: c.setor, gravidade,
      prioridade: gravidade === 'Alta' ? 1 : gravidade === 'Média' ? 2 : 3, tipo, detalhe, onde: onde || ('MOBILIZAÇÃO, linha ' + c.linha)});
    const temCad = Array.isArray(pessoais) && pessoais.length > 0;
    const idx = temCad ? msvCadastroIdx(pessoais) : {};
    const chaves = Object.keys(idx);
    const PART = ['DA', 'DE', 'DO', 'DAS', 'DOS', 'E'];
    const toks = (s) => s.split(' ').filter((w) => w && !PART.includes(w));
    const lev = (a, b) => {
      const m = a.length, n = b.length;
      let prev = Array.from({length: n + 1}, (_, j) => j);
      for (let i = 1; i <= m; i++) {
        const cur = [i];
        for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = cur;
      }
      return prev[n];
    };
    const parecido = (k) => {
      const t = toks(k), tj = t.join(' ');
      let best = null, bs = 0;
      for (const o of chaves) {
        const u = toks(o);
        if (u[0] !== t[0]) continue;
        const uj = u.join(' ');
        const sub = Math.min(t.length, u.length) >= 2 && (t.every((w) => u.includes(w)) || u.every((w) => t.includes(w)));
        const sc = sub ? 0.95 : 1 - lev(tj, uj) / Math.max(tj.length, uj.length);
        if (sc > bs) { bs = sc; best = o; }
      }
      return bs >= 0.8 ? idx[best].nome : null;
    };
    const cpfOk = (s) => {
      const d = String(s || '').replace(/\D/g, '');
      if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
      const dv = (n) => { let t = 0; for (let i = 0; i < n; i++) t += Number(d[i]) * (n + 1 - i); const r = (t * 10) % 11; return r === 10 ? 0 : r; };
      return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
    };
    const visto = new Set();
    for (const c of colab_f) {
      if (c.desistente) continue;
      const ativo = !c.lib;
      if (ativo && !c.chegou && c.chegada_prev && c.chegada_prev < hoje) add(c, 'Alta', 'Chegada a validar', 'Chegada prevista em ' + fd(c.chegada_prev) + ' já passou e não há exame registrado. Confirmar se chegou e lançar o exame, ou corrigir a data.');
      if (c.duplicado && !visto.has(c.nome)) { visto.add(c.nome); add(c, 'Alta', 'Nome repetido', 'O mesmo nome aparece mais de uma vez na aba MOBILIZAÇÃO.'); }
      if (c.exame && c.chegada_prev && c.exame < c.chegada_prev) add(c, 'Média', 'Datas fora de ordem', 'Exame (' + fd(c.exame) + ') antes da chegada prevista (' + fd(c.chegada_prev) + ').');
      if (c.contratacao && c.exame && c.contratacao < c.exame) add(c, 'Média', 'Datas fora de ordem', 'Contratação (' + fd(c.contratacao) + ') antes do exame (' + fd(c.exame) + ').');
      if (c.lib && c.solic && c.lib < c.solic) add(c, 'Média', 'Datas fora de ordem', 'Liberação do crachá (' + fd(c.lib) + ') antes da solicitação (' + fd(c.solic) + ').');
      if (c.dt_compra && c.passagem_solic && c.dt_compra < c.passagem_solic) add(c, 'Baixa', 'Datas fora de ordem', 'Compra da passagem (' + fd(c.dt_compra) + ') antes da solicitação (' + fd(c.passagem_solic) + ').');
      if (c.saida && c.chegada_prev && c.saida > c.chegada_prev) add(c, 'Média', 'Datas fora de ordem', 'Saída de viagem (' + fd(c.saida) + ') depois da chegada (' + fd(c.chegada_prev) + ').');
      if (c.contratacao && c.contratacao > hoje && c.exame && c.exame <= hoje && c.status === 'CONTRATADO EM TREINAMENTO') add(c, 'Baixa', 'Data futura', 'Contratação lançada para o futuro (' + fd(c.contratacao) + ').');
      for (const [k, l] of [['chegada_prev', 'Chegada'], ['exame', 'Exame'], ['contratacao', 'Contratação'], ['solic', 'Solicitação de crachá']]) {
        const v = c[k];
        if (v && (v < '2025-01-01' || msvDiff(v, hoje) > 365)) add(c, 'Média', 'Data improvável', l + ' em ' + fd(v) + ' (verificar o ano).');
      }
      const falta = [];
      if (c.funcao === 'Sem informação') falta.push('função');
      if (c.setor === 'Sem informação') falta.push('setor');
      if (c.cidade === 'Sem informação') falta.push('cidade');
      if (falta.length) add(c, 'Baixa', 'Campo vazio', 'Sem ' + falta.join(', ') + '.');
      if (temCad && ativo) {
        const p = idx[msvNorm(c.nome)];
        if (!p) {
          const s = parecido(msvNorm(c.nome));
          add(c, s ? 'Média' : 'Baixa', 'Sem cadastro', s ? 'Não encontrado na aba GERAL com este nome. Nome parecido lá: ' + s + '. Igualar a grafia nas duas planilhas.' : 'Não encontrado na aba GERAL da planilha de contratação.', 'GERAL (Controle Contratação)');
        } else {
          const f = [];
          if (!p.cpf) f.push('CPF vazio'); else if (!cpfOk(p.cpf)) f.push('CPF ' + p.cpf + ' com dígito inválido');
          if (!p.telefone) f.push('telefone vazio');
          if (f.length) add(c, p.cpf && !cpfOk(p.cpf) ? 'Média' : 'Baixa', 'Cadastro incompleto', f.join(' · ') + '.', 'GERAL, linha ' + p.linha);
        }
      }
    }
    return out.sort((x, y) => x.prioridade - y.prioridade || x.tipo.localeCompare(y.tipo) || x.nome.localeCompare(y.nome));
  },
});

dash.calc('qualidade_kpi', {
  title: 'Resumo da qualidade dos dados',
  description: 'Quantidade de pontos a conferir por tipo.',
  inputs: ['qualidade'],
  fn: (q) => {
    const n = (t) => q.filter((x) => x.tipo === t).length;
    return [{total: q.length, pessoas: new Set(q.map((x) => x.nome)).size, alta: q.filter((x) => x.gravidade === 'Alta').length,
      a_validar: n('Chegada a validar'), repetidos: n('Nome repetido'), fora_ordem: n('Datas fora de ordem') + n('Data improvável') + n('Data futura'),
      sem_cadastro: n('Sem cadastro'), cadastro_incompleto: n('Cadastro incompleto'), vazios: n('Campo vazio')}];
  },
});

dash.calc('agg_resp', {
  title: 'Pendências por responsável (RESP)',
  description: 'Responsável tirado da coluna RESP da aba GERAL (planilha de contratação), cruzado pelo nome. Só aparece para o perfil gerência.',
  inputs: ['colab_f', 'pessoais'],
  fn: (colab_f, pessoais) => {
    if (!Array.isArray(pessoais) || !pessoais.length) return [];
    const idx = msvCadastroIdx(pessoais);
    const g = {};
    for (const c of colab_f) {
      if (c.desistente || c.lib) continue;
      const p = idx[msvNorm(c.nome)];
      const k = (p && p.resp) || 'Sem responsável';
      const o = (g[k] = g[k] || {grupo: k, total: 0, pendentes_chegada: 0, aguard_exame: 0, atrasados: 0, criticos: 0, cracha_parex: 0, a_validar: 0});
      o.total++;
      if (!c.chegou) o.pendentes_chegada++;
      if (!c.exame && c.dias_aguard_exame != null) o.aguard_exame++;
      if (c.gargalo === 'Atrasado') o.atrasados++;
      if (c.gargalo === 'Crítico') o.criticos++;
      if (c.resp_cracha === 'PAREX' && /atrasada|hoje/.test(c.sit_cracha)) o.cracha_parex++;
      if (c.sit_exame === 'Atrasado – sem exame registrado') o.a_validar++;
    }
    return Object.values(g).sort((a, b) => (b.criticos + b.atrasados) - (a.criticos + a.atrasados) || b.total - a.total);
  },
});

dash.calc('resumo_dia', {
  title: 'Fotografia do dia (para o histórico)',
  description: 'Os números principais do dia, gravados uma vez por sincronização para montar a evolução.',
  inputs: ['kpis', 'gargalo_kpi', 'alertas_kpi', 'funil', 'qualidade_kpi'],
  fn: (kpis, garg, al, funil, qk) => {
    const o = Object.assign({}, kpis[0]);
    for (const g of garg) o['garg_' + msvNorm(g.classe).toLowerCase().replace(/ /g, '_')] = g.pessoas;
    o.alertas_alta = al[0].alta; o.alertas_media = al[0].media;
    for (const f of funil) o['etapa_' + f.ordem] = f.na_etapa;
    o.qualidade_alta = qk[0].alta;
    return [o];
  },
});

dash.calc('historico_vivo', {
  title: 'Evolução diária',
  description: 'Uma linha por dia, com os números gravados pelo sincronizador (sem filtros). Começa no dia em que o histórico foi ligado.',
  inputs: ['historico'],
  fn: (h) => (h || []).map((r) => Object.assign({dia: r.dia}, r.dados || {})).sort((a, b) => (a.dia < b.dia ? -1 : 1)),
});

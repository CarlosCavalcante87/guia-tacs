/* Ações do Dia: prazos, faixas, aniversários, notificações */
    // =========================================================================
    // AÇÕES DO DIA: prazos que vencem e faixas etárias que mudam nos próximos dias
    // =========================================================================
    let horizonteAlertas = 7;
    try { if (parseInt(localStorage.getItem('guia_horizonte')) === 15) horizonteAlertas = 15; } catch (e) {}

    function iniDia(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
    function escHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
    function isoLocal(d) { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }

    function datasUnicas12m(txt) {
      const janela = somarMeses(new Date(), -12);
      const unicas = [];
      extrairDatas(txt).filter(d => d >= janela).forEach(d => { if (!unicas.some(u => u.getTime() === d.getTime())) unicas.push(d); });
      return unicas;
    }

    function gerarAlertas(limite, comVacina) {
      const hoje = iniDia(new Date());
      const out = [];
      Object.entries(BASE_DADOS.cidadaos).forEach(([chave, c]) => {
        const ind = c.indicadores || {};
        const nasc = c.dt_nascimento ? parseDataJS(c.dt_nascimento) : null;
        const temNasc = !!nasc && !isNaN(nasc.getTime());
        // textoAtraso: quando informado, o alerta que já passou continua na lista como "Atrasado" até o ACS marcar "Feito"
        const add = (data, tipo, indic, texto, textoAtraso) => {
          const dias = diasEntre(hoje, iniDia(data));
          if (dias > limite) return;
          if (dias < 0) {
            if (!textoAtraso) return;
            const afKey = `${indic}|${tipo}|${isoLocal(iniDia(data))}`;
            if (c.alertasFeitos && c.alertasFeitos[afKey]) return;
            out.push({ chave, dias: 0, data: iniDia(data), tipo, ind: indic, texto: textoAtraso, atrasado: true, afKey });
            return;
          }
          out.push({ chave, dias, data: iniDia(data), tipo, ind: indic, texto });
        };
        const pend = (pref, txt) => (c.pendencias || []).some(p => p.startsWith(pref + ':') && p.includes(txt));

        // Retornos agendados pelo ACS (atrasados até 60 dias continuam aparecendo)
        (c.retornos || []).forEach((r, ri) => {
          if (r.feito || !r.d) return;
          const dt = new Date(r.d + 'T12:00:00'); const dias = diasEntre(hoje, iniDia(dt));
          if (dias > limite || dias < -60) return;
          out.push({ chave, dias: Math.max(0, dias), data: iniDia(dt), tipo: 'retorno', ind: 'Retorno', ri, atrasado: dias < 0,
            texto: (dias < 0 ? `Retorno atrasado (era dia ${dataBR(r.d)}).` : `Retorno agendado para ${dataBR(r.d)}.`) + (r.nota ? ' ' + r.nota : '') });
        });

        // Busca ativa de vacinação: vacinas em atraso segundo o relatório do PEC
        if (comVacina && c.vacAtraso && c.vacAtraso.length) {
          const l = c.vacAtraso.map(textoDoseVacina);
          out.push({ chave, dias: 999, data: iniDia(hoje), tipo: 'vacina', ind: 'Vacinas', texto: `${l.length} vacina(s) em atraso: ${l.slice(0, 4).join(', ')}${l.length > 4 ? ' e mais ' + (l.length - 4) : ''}.` });
        }

        // C1: cadastro vale 1 ano
        [['dt_cadastral', 'individual'], ['dt_cad_dom', 'domiciliar']].forEach(([campo, nomeC]) => {
          const d = c[campo] ? parseDataJS(c[campo]) : null;
          if (d && !isNaN(d.getTime())) add(somarMeses(d, 12), 'prazo', 'C1', `Cadastro ${nomeC} (de ${c[campo]}) completa 1 ano: atualizar para não ficar pendente`);
        });

        // C2: crianças (1ª visita até 30 dias de vida, 2ª entre o 31º dia e 6 meses, fim dos 24 meses)
        if (ind.C2 && temNasc) {
          const lim1 = somarDias(nasc, 30), ini2 = somarDias(nasc, 31), lim2 = somarMeses(nasc, 6), fim24 = somarMeses(nasc, 24);
          if (c.c2_ok1 === false && hoje <= lim1) add(lim1, 'prazo', 'C2', `1ª visita (motivo "Recém-nascido") até ${fmtData(lim1)}, quando completa 30 dias de vida`);
          if (c.c2_ok2 === false) {
            if (hoje <= lim2) add(lim2, 'prazo', 'C2', `2ª visita (motivo "Criança") até ${fmtData(lim2)}, quando completa 6 meses de vida`);
            if (hoje < ini2) add(ini2, 'janela', 'C2', `2ª visita já pode ser feita a partir de ${fmtData(ini2)} (31º dia de vida)`);
          }
          if (c.c2Ok !== true && hoje <= fim24) add(fim24, 'faixa', 'C2', `Completa 24 meses em ${fmtData(fim24)}: acaba o prazo das visitas do C2`);
        }

        // C3: gestantes (DPP, pré-natal e puerpério)
        if (ind.C3 && c.c3_dpp) {
          const dpp = extrairDatas(c.c3_dpp)[0];
          if (dpp) {
            const visPn = (c.c3_pn_ef !== undefined ? c.c3_pn_ef : c.c3_vis_pn) || 0, visPu = (c.c3_pu_ef !== undefined ? c.c3_pu_ef : c.c3_vis_puerp) || 0;
            if (visPn < 3) add(dpp, 'prazo', 'C3', `DPP em ${fmtData(dpp)}: faltam ${3 - visPn} visita(s) de pré-natal (motivo "Gestante")`);
            if (visPu < 1) {
              add(somarDias(dpp, 7), 'prazo', 'C3', `Puérpera: visita domiciliar até o 7º dia após o parto (DPP estimada em ${fmtData(dpp)}): avaliar amamentação, cicatrização e sinais de depressão pós-parto; confirmar a data real do parto`);
              add(somarDias(dpp, 42), 'prazo', 'C3', `Puérpera: consulta de puerpério na UBS até 42 dias após o parto (DPP ${fmtData(dpp)}): articular o agendamento com a enfermagem`);
            }
          }
        }

        // C4, C5 e C6: 2 visitas nos últimos 12 meses, com 30+ dias entre elas
        [['C4', 'Diabetes'], ['C5', 'Hipertensão'], ['C6', 'Idoso']].forEach(([k, nomeInd]) => {
          if (!ind[k]) return;
          const unicas = datasUnicas12m(textoVisitas(c, k));
          if (!unicas.length) return;
          const ult = unicas[unicas.length - 1];
          const pen = unicas.length >= 2 ? unicas[0] : null;
          if (pen && diasEntre(pen, ult) >= 30) {
            add(somarMeses(pen, 12), 'prazo', k, `${nomeInd}: a visita de ${fmtData(pen)} sai da janela de 12 meses; fazer nova visita (30+ dias depois de ${fmtData(ult)})`);
          } else {
            add(somarMeses(ult, 12), 'prazo', k, `${nomeInd}: a visita de ${fmtData(ult)} perde a validade (12 meses); falta outra com 30+ dias de intervalo`);
            add(somarDias(ult, 30), 'janela', k, `${nomeInd}: a 2ª visita passa a valer a partir de ${fmtData(somarDias(ult, 30))} (30 dias depois de ${fmtData(ult)})`,
              `${nomeInd}: a 2ª visita já valia desde ${fmtData(somarDias(ult, 30))} (30 dias depois de ${fmtData(ult)}) e ainda não foi registrada`);
          }
        });

        // Mudanças de faixa etária
        if (temNasc) {
          const aniv = (anos) => somarMeses(nasc, anos * 12);
          add(aniv(60), 'faixa', 'C6', `Completa 60 anos em ${fmtData(aniv(60))}: passa a ser acompanhado(a) como pessoa idosa (C6)`);
          if (pend('C7', 'HPV')) add(aniv(15), 'faixa', 'C7', `Completa 15 anos em ${fmtData(aniv(15))}: última chance da vacina HPV (9 a 14 anos)`);
          if (pend('C7', 'Preventivo')) add(aniv(65), 'faixa', 'C7', `Completa 65 anos em ${fmtData(aniv(65))}: sai da faixa do preventivo (25 a 64 anos)`);
          if (pend('C7', 'Mamografia')) add(aniv(70), 'faixa', 'C7', `Completa 70 anos em ${fmtData(aniv(70))}: sai da faixa da mamografia (50 a 69 anos)`);
          if (ind.C7) {
            add(aniv(25), 'faixa', 'C7', `Completa 25 anos em ${fmtData(aniv(25))}: entra na faixa do preventivo (25 a 64 anos)`);
            add(aniv(50), 'faixa', 'C7', `Completa 50 anos em ${fmtData(aniv(50))}: entra na faixa da mamografia (50 a 69 anos)`);
          }
        }
      });
      return out;
    }

    // Aniversariantes: lista à parte, não mistura com os prazos
    function gerarAniversarios(limite) {
      const hoje = iniDia(new Date());
      const out = [];
      Object.entries(BASE_DADOS.cidadaos).forEach(([chave, c]) => {
        const nasc = c.dt_nascimento ? parseDataJS(c.dt_nascimento) : null;
        if (!nasc || isNaN(nasc.getTime())) return;
        let prox = new Date(hoje.getFullYear(), nasc.getMonth(), nasc.getDate());
        if (prox < hoje) prox = new Date(hoje.getFullYear() + 1, nasc.getMonth(), nasc.getDate());
        const dias = diasEntre(hoje, prox);
        if (dias > limite) return;
        const anos = prox.getFullYear() - nasc.getFullYear();
        out.push({ chave, c, dias, data: prox, anos, dd: String(prox.getDate()).padStart(2, '0') + '/' + String(prox.getMonth() + 1).padStart(2, '0') });
      });
      out.sort((a, b) => a.dias - b.dias || (a.c.nome || '').localeCompare(b.c.nome || '', 'pt-BR', { sensitivity: 'base' }));
      return out;
    }

    function agruparAlertas(lista) {
      const mapa = new Map();
      lista.forEach(a => { if (!mapa.has(a.chave)) mapa.set(a.chave, []); mapa.get(a.chave).push(a); });
      const cidadaos = [...mapa.entries()].map(([chave, itens]) => {
        itens.sort((x, y) => x.dias - y.dias);
        return { chave, c: BASE_DADOS.cidadaos[chave], itens, min: itens[0].dias };
      });
      cidadaos.sort((a, b) => a.min - b.min || (a.c.nome || '').localeCompare(b.c.nome || '', 'pt-BR', { sensitivity: 'base' }));
      return cidadaos;
    }

    const TIPO_ALERTA = { prazo: '⏳', faixa: '📅', janela: '🔓', aniv: '🎉', retorno: '🔁', vacina: '💉' };
    function textoQuando(dias) { return dias === 999 ? 'Em atraso' : dias === 0 ? 'Hoje' : dias === 1 ? 'Amanhã' : `em ${dias} dias`; }

    // Marca um alerta atrasado como feito (some da lista; se a data mudar, um novo alerta pode aparecer)
    // Mostra "Desfazer" por alguns segundos
    let __desfazerT = null;
    function toastDesfazer(txt, aoDesfazer) {
      let t = document.getElementById('toastApp');
      if (!t) { t = document.createElement('div'); t.id = 'toastApp'; document.body.appendChild(t); }
      t.textContent = '';
      const sp = document.createElement('span'); sp.textContent = txt + ' ';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-desfazer'; b.textContent = 'Desfazer';
      const fechar = () => { t.className = ''; clearTimeout(__desfazerT); };
      b.addEventListener('click', () => { fechar(); aoDesfazer(); });
      t.append(sp, b); t.className = 'mostrar com-acao';
      clearTimeout(window.__toastT); clearTimeout(__desfazerT);
      __desfazerT = setTimeout(() => { t.className = ''; }, 6000);
    }
    function marcarAlertaFeito(chave, afKey) {
      const c = BASE_DADOS.cidadaos[chave]; if (!c || !afKey) return;
      c.alertasFeitos = c.alertasFeitos || {}; c.alertasFeitos[afKey] = isoLocal(new Date());
      salvarBaseLocal(); atualizarInterface();
      toastDesfazer('Marcado como feito.', () => {
        if (c.alertasFeitos) delete c.alertasFeitos[afKey];
        salvarBaseLocal(); atualizarInterface(); avisoToast('Desfeito.');
      });
    }
    document.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('.btn-al-feito'); if (b) marcarAlertaFeito(b.getAttribute('data-chave'), b.getAttribute('data-k'));
    });

    function definirHorizonteAlertas(n) {
      horizonteAlertas = n;
      try { localStorage.setItem('guia_horizonte', String(n)); } catch (e) {}
      atualizarAlertas();
    }

    let modoAlertas = 'urgencia';
    try { const mSalvo = localStorage.getItem('guia_modo_alertas'); if (['rua', 'aniv', 'prazo', 'semana'].includes(mSalvo)) modoAlertas = mSalvo; } catch (e) {}
    function definirModoAlertas(m) { modoAlertas = m; try { localStorage.setItem('guia_modo_alertas', m); } catch (e) {} atualizarAlertas(); }

    function pilulaAlerta(itens) {
      const min = itens[0].dias, atras = itens.some(a => a.atrasado);
      if (atras) return ['Atrasado', 'p-verm', 'c-verm'];
      if (min === 999) return ['Em atraso', 'p-azul', 'c-azul'];
      if (min === 0) return ['Hoje', 'p-verm', 'c-verm'];
      if (min <= 7) return [textoQuando(min), 'p-amar', 'c-amar'];
      return [textoQuando(min), 'p-verde', 'c-verde'];
    }
    function cardAlerta({ chave, c, itens }) {
      const idade = c.dt_nascimento ? calcularIdade(c.dt_nascimento) : (c.idade_txt || '');
      const urlWa = linkWhatsApp(c.telefone);
      const [pTxt, pCls, cCls] = pilulaAlerta(itens);
      const sub = [idade, `${c.rua || 'Sem rua cadastrada'}, nº ${numeroComComplemento(c) || 'S/N'}`].filter(Boolean).join(' · ');
      const k = escHtml(chave);
      const iconeWa = '<svg viewBox="0 0 24 24" width="28" height="28" fill="#25D366" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>';
      // O "Feito" fica na própria linha do indicador (C1 a C7) que está em atraso
      return `<div class="al-card ${cCls}">
        <div class="al-topo"><div class="al-id"><div class="al-nome">${escHtml(c.nome)}</div><div class="al-sub">${escHtml(sub)}</div></div><span class="al-pilula ${pCls}">${pTxt}</span></div>
        ${itens.map(a => `<div class="al-item al-${a.tipo}"><span class="al-ico" aria-hidden="true">${TIPO_ALERTA[a.tipo]}</span><span class="al-texto"><b>${a.ind}</b> · ${escHtml(a.texto)}</span>${a.afKey ? `<button class="btn-al-feito" data-chave="${k}" data-k="${escHtml(a.afKey)}" aria-label="Marcar ${escHtml(a.ind)} como feito">✓ Feito</button>` : ''}</div>`).join('')}
        ${itens.filter(a => a.tipo === 'retorno').map(a => `<button class="btn-ret-feito grande" data-chave="${k}" data-i="${a.ri}">✓ Retorno feito (${a.data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })})</button>`).join('')}
        <div class="al-acoes">
          <button class="al-prim btn-prontuario" data-chave="${k}">📋 Prontuário</button>
          ${urlWa ? `<a class="al-icone" href="${urlWa}" target="_blank" rel="noopener" aria-label="Chamar ${escHtml((c.nome || '').split(' ')[0])} no WhatsApp">${iconeWa}</a>` : ''}
        </div>
        <div class="al-links"><button class="al-link btn-abrir" data-chave="${k}">Abrir cartão do cidadão</button></div>
      </div>`;
    }

    function atualizarHero(tem, grupos7) {
      const d = new Date(); const dt = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
      document.getElementById('heroData').textContent = dt.charAt(0).toUpperCase() + dt.slice(1);
      const hoje = grupos7.filter(g => g.min === 0).length, sem = grupos7.filter(g => g.min >= 1).length;
      let atras = 0; if (tem) Object.values(BASE_DADOS.cidadaos).forEach(c => (c.retornos || []).forEach(r => { if (!r.feito && r.d && r.d < isoLocal(d)) atras++; }));
      document.getElementById('kpiHoje').textContent = hoje; document.getElementById('kpiSemana').textContent = sem; document.getElementById('kpiRet').textContent = atras;
      document.getElementById('heroTitulo').textContent = !tem ? 'Importe as planilhas para começar' : grupos7.length ? `${grupos7.length} ${grupos7.length === 1 ? 'pessoa para' : 'pessoas para'} acompanhar esta semana` : 'Nenhuma ação urgente esta semana';
      const faixa = document.getElementById('faixaInd');
      if (!tem) { faixa.innerHTML = ''; return; }
      const st = fotoIndicadores().st;
      faixa.innerHTML = IND_LISTA.filter(k => st[k] && st[k].tot).map(k => { const p = pctInd(st[k]); return `<button class="faixa-chip" style="--cor: var(--${k.toLowerCase()})" onclick="abrirIndicador('${k}')" aria-label="${NOMES_IND[k]}: ${p}%"><span>${k}</span><b>${p}%</b></button>`; }).join('');
    }

    function atualizarAlertas() {
      document.getElementById('chipModoUrg').className = 'seg-btn' + (modoAlertas === 'urgencia' ? ' active' : '');
      document.getElementById('chipModoRua').className = 'seg-btn' + (modoAlertas === 'rua' ? ' active' : '');
      document.getElementById('chipModoAniv').className = 'seg-btn' + (modoAlertas === 'aniv' ? ' active' : '');
      document.getElementById('chipModoPrazo').className = 'seg-btn' + (modoAlertas === 'prazo' ? ' active' : '');
      document.getElementById('chipModoSemana').className = 'seg-btn' + (modoAlertas === 'semana' ? ' active' : '');
      document.getElementById('alHoriz').style.display = (modoAlertas === 'prazo' || modoAlertas === 'semana') ? 'none' : '';
      const tem = Object.keys(BASE_DADOS.cidadaos).length > 0;
      document.getElementById('chipAl7').className = 'seg-btn' + (horizonteAlertas === 7 ? ' active' : '');
      document.getElementById('chipAl15').className = 'seg-btn' + (horizonteAlertas === 15 ? ' active' : '');

      const grupos7 = tem ? agruparAlertas(gerarAlertas(7)) : [];
      atualizarHero(tem, grupos7);
      const badge = document.getElementById('badgeAlertas');
      badge.textContent = grupos7.length;
      badge.style.display = grupos7.length ? 'inline-block' : 'none';

      const alvo = document.getElementById('listaAlertas');
      const anivsLista = tem ? gerarAniversarios(horizonteAlertas) : [];
      const gruposCnt = tem ? agruparAlertas(gerarAlertas(horizonteAlertas, true)) : [];
      document.getElementById('cntUrg').textContent = gruposCnt.length ? '(' + gruposCnt.length + ')' : '';
      document.getElementById('cntAniv').textContent = anivsLista.length ? '(' + anivsLista.length + ')' : '';
      if (!tem) { alvo.innerHTML = '<p style="text-align:center; padding: 24px; color: var(--text-muted); font-size: 0.88rem;">Importe as planilhas na aba Configurações para ver as ações do dia.</p>'; return; }
      const grupos = gruposCnt;
      if (modoAlertas === 'aniv') { alvo.innerHTML = ''; }
      else if (modoAlertas === 'prazo') { alvo.innerHTML = htmlAgendaPrazo(); }
      else if (modoAlertas === 'semana') { alvo.innerHTML = htmlAgendaSemana(); }
      else if (!grupos.length) { alvo.innerHTML = `<p style="text-align:center; padding: 24px; color: var(--text-muted); font-size: 0.88rem;">🎉 Nenhuma ação urgente nos próximos ${horizonteAlertas} dias.</p>`; }
      else {
        const temAtraso = g => g.itens.some(a => a.atrasado);
        const secoes = [
          { titulo: 'Atrasados', filtro: temAtraso },
          { titulo: 'Hoje', filtro: g => g.min === 0 && !temAtraso(g) },
          { titulo: 'Próximos 7 dias', filtro: g => g.min >= 1 && g.min <= 7 && !temAtraso(g) },
          { titulo: 'De 8 a 15 dias', filtro: g => g.min >= 8 && g.min < 999 && !temAtraso(g) },
          { titulo: 'Busca ativa de vacinação', filtro: g => g.min === 999 && !temAtraso(g) }
        ];
        let html = '';
        if (modoAlertas === 'rua') {
          const porRua = new Map();
          grupos.forEach(g => { const r = g.c.rua || 'Sem rua cadastrada'; if (!porRua.has(r)) porRua.set(r, []); porRua.get(r).push(g); });
          [...porRua.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })).forEach(rua => {
            const lista = porRua.get(rua).sort((a, b) => {
              const na = parseInt(a.c.numero), nb = parseInt(b.c.numero);
              return ((isNaN(na) ? 1e9 : na) - (isNaN(nb) ? 1e9 : nb)) || (a.c.complemento || '').localeCompare(b.c.complemento || '', 'pt-BR', { sensitivity: 'base' }) || (a.c.nome || '').localeCompare(b.c.nome || '', 'pt-BR', { sensitivity: 'base' });
            });
            const casas = new Set(lista.map(g => (numeroComComplemento(g.c) || 'S/N'))).size;
            html += `<div class="al-grupo">📍 ${escHtml(rua)} · ${lista.length} cidadão(s) em ${casas} casa(s)</div>`;
            lista.forEach(g => { html += cardAlerta(g); });
          });
          alvo.innerHTML = html;
        } else {
        secoes.forEach(s => {
          const g = grupos.filter(s.filtro);
          if (!g.length) return;
          html += `<div class="al-grupo">${s.titulo} · ${g.length} cidadão(s)</div>`;
          g.forEach(gr => { html += cardAlerta(gr); });
        });
        alvo.innerHTML = html;
        }
      }
      const faltaDados = Object.values(BASE_DADOS.cidadaos).some(c => c.indicadores && ((!c.ex && ['C2','C3','C4','C5','C6'].some(k => c.indicadores[k])) || (c.indicadores.C4 && c.c4_vis_txt === undefined) || (c.indicadores.C5 && c.c5_vis_txt === undefined) || (c.indicadores.C6 && c.c6_vis_txt === undefined) || (c.indicadores.C2 && c.c2_ok1 === undefined)));
      if (faltaDados && modoAlertas !== 'aniv') alvo.innerHTML = '<div class="card" style="border-left:5px solid #f59e0b;"><b>⚠️ Reimporte as planilhas</b><p class="al-ajuda">Os dados guardados no app são de uma versão anterior e não têm as datas das visitas. Vá na aba <b>Configurações</b>, importe os 9 relatórios de novo e os lembretes de visita voltam a aparecer aqui.</p></div>' + alvo.innerHTML;
      const anivs = anivsLista;
      if (modoAlertas === 'aniv' && !anivs.length) alvo.innerHTML = `<p style="text-align:center; padding: 24px; color: var(--text-muted); font-size: 0.88rem;">Nenhum aniversariante nos próximos ${horizonteAlertas} dias.</p>`;
      if (modoAlertas === 'aniv' && anivs.length) {
        let ha = `<div class="al-grupo">🎉 Aniversariantes · ${anivs.length}</div>`;
        anivs.forEach(a => {
          const c = a.c, w = linkWhatsApp(c.telefone);
          const msg = 'Parabéns, ' + (c.nome || '').split(' ')[0] + '! 🎉 Desejo muita saúde e felicidades neste dia. Um abraço do seu agente de saúde, ' + ((lerPerfil().nome || '').split(' ')[0] || 'TACS') + '.';
          ha += `<div class="item-cidadao em-dia">
            <div class="topo"><div class="nome">${escHtml(c.nome)}</div></div>
            <div class="al-linha al-aniv"><span class="al-quando">🎉 ${a.dias === 0 ? 'Hoje' : (a.dias === 1 ? 'Amanhã' : a.dd)}</span><span class="al-texto">${a.dias === 0 ? 'Aniversariante do dia: faz' : 'Faz'} ${a.anos} ${a.anos === 1 ? 'ano' : 'anos'}${a.dias === 0 ? '. Mande os parabéns!' : ` em ${a.dd} (em ${a.dias} dias)`}</span></div>
            ${a.dias === 0 && w ? `<a class="btn-parabens" href="${w}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">🎉 Enviar parabéns no WhatsApp</a>` : ''}
          </div>`;
        });
        alvo.innerHTML += ha;
      }
      if (lembretesAtivos()) { salvarSnapshotAlertas().catch(() => {}); avisoResumo(false).catch(() => {}); }
    }

    document.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('.btn-abrir');
      if (!b) return;
      const c = BASE_DADOS.cidadaos[b.getAttribute('data-chave')];
      if (!c) return;
      abrirIndicador('C1');
      document.getElementById('campoBusca').value = c.nome;
      filtrarLista();
      window.scrollTo(0, 0);
    });

    // ---------- Lembretes no celular ----------
    function lembretesSuportados() { return ('Notification' in window) && ('serviceWorker' in navigator) && window.isSecureContext; }
    function lembretesAtivos() {
      try { return lembretesSuportados() && localStorage.getItem('guia_lembretes') === '1' && Notification.permission === 'granted'; } catch (e) { return false; }
    }

    function atualizarStatusLembretes() {
      const btn = document.getElementById('btnLembretes');
      const st = document.getElementById('statusLembretes');
      if (!btn) return;
      btn.style.display = '';
      if (!lembretesSuportados()) {
        btn.style.display = 'none';
        st.textContent = 'Os lembretes no celular só funcionam quando o app é aberto por um endereço seguro (https) ou instalado na tela inicial. Neste endereço eles não estão disponíveis, mas esta lista continua funcionando.';
      } else if (Notification.permission === 'denied') {
        btn.style.display = 'none';
        st.textContent = 'As notificações deste app estão bloqueadas. Libere nas configurações do navegador (permissões do site) para receber lembretes.';
      } else if (lembretesAtivos()) {
        btn.textContent = '🔕 Desativar lembretes';
        st.textContent = '✅ Lembretes ativados: um resumo aparece uma vez por dia quando você abre o app. Em celulares Android com o app instalado, o Chrome também pode avisar sozinho, em horário que ele decide.';
      } else {
        btn.textContent = '🔔 Ativar lembretes no celular';
        st.textContent = '';
      }
    }

    async function ativarLembretes() {
      if (!lembretesSuportados()) { atualizarStatusLembretes(); return; }
      const reg = await navigator.serviceWorker.ready;
      if (lembretesAtivos()) {
        localStorage.removeItem('guia_lembretes');
        try { if (reg.periodicSync) await reg.periodicSync.unregister('alertas-diarios'); } catch (e) {}
        atualizarStatusLembretes();
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { atualizarStatusLembretes(); return; }
      localStorage.setItem('guia_lembretes', '1');
      try { if (reg.periodicSync) await reg.periodicSync.register('alertas-diarios', { minInterval: 12 * 60 * 60 * 1000 }); } catch (e) {}
      await salvarSnapshotAlertas();
      await avisoResumo(true);
      atualizarStatusLembretes();
    }

    async function salvarSnapshotAlertas() {
      if (!('caches' in window)) return;
      const arr = gerarAlertas(30).map(a => ({ d: isoLocal(a.data), n: BASE_DADOS.cidadaos[a.chave].nome, i: a.ind, x: a.texto, a: 0 }))
        .concat(gerarAniversarios(30).map(a => ({ d: isoLocal(a.data), n: a.c.nome, i: '🎉', x: 'aniversário', a: 1 })));
      const cache = await caches.open('guia-alertas');
      await cache.put('./alertas.json', new Response(JSON.stringify(arr), { headers: { 'Content-Type': 'application/json' } }));
    }

    async function avisoResumo(forcar) {
      if (!lembretesAtivos()) return;
      const hojeIso = isoLocal(new Date());
      if (!forcar && localStorage.getItem('guia_ultimo_aviso') === hojeIso) return;
      const grupos = agruparAlertas(gerarAlertas(7));
      let titulo, corpo;
      if (grupos.length) {
        titulo = `🔔 ${grupos.length} cidadão(s) com ação nos próximos 7 dias`;
        corpo = grupos.slice(0, 3).map(g => `${(g.c.nome || '').split(' ')[0]}: ${g.itens[0].texto}`.slice(0, 90)).join('\n');
      } else if (forcar) {
        titulo = '🔔 Lembretes ativados';
        corpo = 'Nenhuma ação urgente nos próximos 7 dias.';
      } else if (!gerarAniversarios(0).length) return;
      const diasBkp = diasDesdeBackup();
      if (Object.keys(BASE_DADOS.cidadaos).length && (diasBkp === null || diasBkp >= 7)) corpo = ((corpo ? corpo + '\n' : '') + '💾 Faça o backup dos dados (aba Configurações).').trim();
      const hojeAn = gerarAniversarios(0);
      if (hojeAn.length) {
        titulo = (titulo ? titulo + ' · ' : '') + `🎉 ${hojeAn.length} aniversariante(s) hoje`;
        corpo = (hojeAn.map(a => `🎉 ${a.c.nome} faz ${a.anos} anos hoje`).join('\n') + (corpo ? '\n' + corpo : '')).trim();
      }
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(titulo, { body: corpo, tag: 'resumo-diario', icon: './icone-192.png', badge: './icone-192.png', data: { url: './index.html#alertas' } });
      localStorage.setItem('guia_ultimo_aviso', hojeIso);
    }

    window.addEventListener('DOMContentLoaded', () => {
      atualizarStatusLembretes();
      atualizarAlertas();
      if (location.hash === '#alertas') alternarAba('alertas', true);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.abrir === 'alertas') alternarAba('alertas'); });
      }
    });

    // ---------- Histórico de navegação para o botão Voltar do Android ----------
    let __pilhaAbas = ['alertas'];
    let __emPopState = false;
    let __baseGestureEmpurrada = false;

    function __abaAtivaAtual() {
      const abas = ['alertas', 'dashboard', 'cidadaos', 'upload'];
      for (let i = 0; i < abas.length; i++) {
        const el = document.getElementById('view-' + abas[i]);
        if (el && el.style.display !== 'none') return abas[i];
      }
      return 'alertas';
    }

    function __garantirBaseHistorico() {
      if (__baseGestureEmpurrada) return;
      __baseGestureEmpurrada = true;
      try {
        const atual = __abaAtivaAtual();
        history.replaceState({ aba: atual, base: true }, '', '#' + atual);
        history.pushState({ aba: atual }, '', '#' + atual);
      } catch (e) {}
    }

    // No primeiro toque real do usuário, registra uma entrada válida com gesto de usuário (exigido pelo Chrome Android)
    ['pointerdown', 'touchstart', 'click'].forEach(ev => {
      document.addEventListener(ev, () => {
        __garantirBaseHistorico();
      }, { once: true, capture: true, passive: true });
    });

    // Quando qualquer modal abre por clique do usuário, adiciona uma entrada no histórico para que o botão Voltar feche o modal
    document.addEventListener('click', () => {
      setTimeout(() => {
        const modalAberto = document.querySelector('.modal-fundo.aberto');
        if (modalAberto && !modalAberto.__histPush) {
          modalAberto.__histPush = true;
          try { history.pushState({ modal: modalAberto.id || 'modal', aba: __abaAtivaAtual() }, '', '#' + __abaAtivaAtual()); } catch (e) {}
        }
      }, 20);
    }, true);

    function alternarAba(aba, semHistorico) {
      const abaAntes = __abaAtivaAtual();
      // ao sair da aba Cidadãos, esquece o nome que ficou na busca (evita listas vazias "misteriosas" nos outros indicadores)
      if (aba !== 'cidadaos') { const cb = document.getElementById('campoBusca'); if (cb && cb.value !== '') { cb.value = ''; if (typeof filtrarLista === 'function') filtrarLista(); } }
      ['dashboard', 'alertas', 'cidadaos', 'upload'].forEach(a => { document.getElementById('view-' + a).style.display = a === aba ? 'block' : 'none'; });
      document.getElementById('btnTabDash').className = aba === 'dashboard' ? 'active' : '';
      document.getElementById('btnTabAl').className = aba === 'alertas' ? 'active' : '';
      document.getElementById('btnTabCid').className = aba === 'cidadaos' ? 'active' : '';
      document.getElementById('btnTabUp').className = aba === 'upload' ? 'active' : '';
      if (aba === 'alertas') atualizarAlertas();
      window.scrollTo({ top: 0, behavior: 'smooth' });

      if (!semHistorico && !__emPopState && aba && aba !== abaAntes) {
        __garantirBaseHistorico();
        __pilhaAbas.push(aba);
        try { history.pushState({ aba: aba }, '', '#' + aba); } catch (e) {}
      }
    }

    window.addEventListener('popstate', () => {
      // 1. Se o prontuário estiver aberto, fecha apenas o prontuário
      const pront = document.getElementById('modalProntuario');
      if (pront && pront.classList.contains('aberto')) {
        pront.__histPush = false;
        if (typeof fecharProntuario === 'function') fecharProntuario();
        else pront.classList.remove('aberto');
        return;
      }

      // 2. Se qualquer outro modal estiver aberto, fecha apenas o modal
      const modalAberto = document.querySelector('.modal-fundo.aberto');
      if (modalAberto) {
        modalAberto.__histPush = false;
        modalAberto.classList.remove('aberto');
        return;
      }

      // 3. Se houver aba anterior na pilha de navegação, volta para a aba anterior
      if (__pilhaAbas.length > 1) {
        __pilhaAbas.pop();
        const destino = __pilhaAbas[__pilhaAbas.length - 1] || 'alertas';
        __emPopState = true;
        alternarAba(destino, true);
        __emPopState = false;
        return;
      }

      // 4. Se estiver em outra aba que não a inicial (alertas), volta para alertas
      const atual = __abaAtivaAtual();
      if (atual !== 'alertas') {
        __pilhaAbas = ['alertas'];
        __emPopState = true;
        alternarAba('alertas', true);
        __emPopState = false;
      }
    });

    const NOMES_IND = { C1: '📋 C1 · Cadastro', C2: '👶 C2 · Criança', C3: '🤰 C3 · Pré-natal', C4: '🩸 C4 · Diabetes', C5: '❤️ C5 · Hipertensão', C6: '👴 C6 · Idosos', C7: '👩 C7 · Mulheres', BF: '💰 Bolsa Família', todos: 'Todos' };
    // Tocar num card de indicador abre a aba Cidadãos já filtrada por ele
    function abrirIndicador(ind) {
      selecionarFiltroIndicador(ind);
      alternarAba('cidadaos');
      window.scrollTo(0, 0);
    }

    function selecionarFiltroIndicador(ind) {

      filtroIndicadorAtual = ind;
      document.querySelectorAll('.chips-indicadores .chip').forEach(c => c.classList.remove('active'));
      document.querySelectorAll('.card-meta').forEach(c => c.classList.remove('active'));

      const chip = document.getElementById(`chip-${ind}`);
      if (chip) {
        chip.classList.add('active');
        const ca = document.getElementById('chipAtivo');
        if (ca) { ca.textContent = chip.textContent; ca.style.setProperty('--accent', getComputedStyle(chip).getPropertyValue('--accent')); }
        const trilho = chip.parentElement; if (trilho) trilho.scrollLeft = 0;
      }

      const cardId = ind === 'BF' ? 'card-bf' : `card-${ind.toLowerCase()}`;
      const card = document.getElementById(cardId);
      if (card) card.classList.add('active');

      const selectPend = document.getElementById('filtroPendencia');
      if (ind === 'C1' || ind === 'todos' || ind === 'BF') {
        selectPend.value = 'todos';
      } else {
        selectPend.value = 'pendentes';
      }
      filtrarLista();
    }

    window.salvarAnotacao = function(chave, texto) {
      if (BASE_DADOS.cidadaos[chave]) {
        BASE_DADOS.cidadaos[chave].anotacao = texto;
        salvarBaseLocal();
      }
    };

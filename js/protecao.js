/* Proteção contra perda de dados: armazenamento persistente + salvamento automático em pasta */
(function () {
  const NOME = 'ACS_AUTOSAVE.json';
  const suportaPasta = 'showDirectoryPicker' in window;
  let pasta = null, timer = null, estadoPasta = '';

  const $ = (id) => document.getElementById(id);
  const toast = (t) => { try { avisoToast(t); } catch (e) { alert(t); } };
  const temDados = () => Object.keys(BASE_DADOS.cidadaos || {}).length > 0;

  async function permissao(h, pedir) {
    const o = { mode: 'readwrite' };
    if ((await h.queryPermission(o)) === 'granted') return true;
    return !!pedir && (await h.requestPermission(o)) === 'granted';
  }

  async function gravar(pedir) {
    if (!pasta || !temDados()) return false;   // nunca sobrescreve o arquivo com base vazia
    try {
      if (!(await permissao(pasta, pedir))) { estadoPasta = 'precisa'; renderizar(); return false; }
      const payload = { cidadaos: BASE_DADOS.cidadaos, ruas: Array.from(BASE_DADOS.ruas).sort(), perfil: lerPerfil(), historico: historicoCache };
      let texto = JSON.stringify(payload);
      if (senhaDefinida() && senhaSessao && cryptoOk()) texto = JSON.stringify(await cifrarTexto(texto, senhaSessao));
      const fh = await pasta.getFileHandle(NOME, { create: true });
      const w = await fh.createWritable(); await w.write(texto); await w.close();
      try { localStorage.setItem('guia_autosave_ts', String(Date.now())); } catch (e) {}
      estadoPasta = 'ok'; renderizar(); return true;
    } catch (e) { console.error('autosave', e); estadoPasta = 'erro'; renderizar(); return false; }
  }
  function agendar() { clearTimeout(timer); timer = setTimeout(() => gravar(false), 3000); }

  // grava depois de toda alteração da base
  const original = window.salvarBaseLocal;
  window.salvarBaseLocal = function () { const p = original.apply(this, arguments); agendar(); return p; };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { clearTimeout(timer); gravar(false); } });

  async function escolherPasta() {
    try {
      const h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'guia-tacs' });
      pasta = h; await BaseIDB.set('pasta_autosave', h);
      if (temDados()) { if (await gravar(true)) toast('✅ Salvamento automático ligado.'); } else { estadoPasta = 'ok'; renderizar(); }
    } catch (e) { if (e && e.name !== 'AbortError') toast('Não foi possível usar essa pasta.'); }
  }
  async function reativar() { if (await gravar(true)) toast('✅ Salvamento automático reativado.'); }
  async function desligar() { pasta = null; estadoPasta = ''; try { await BaseIDB.del('pasta_autosave'); } catch (e) {} renderizar(); }

  async function restaurarDaPasta() {
    try {
      let h = pasta;
      if (h) { if (!(await permissao(h, true))) return; }
      else h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'guia-tacs' });
      let fh; try { fh = await h.getFileHandle(NOME); } catch (e) { toast('Não achei o arquivo ' + NOME + ' nessa pasta.'); return; }
      pasta = h; try { await BaseIDB.set('pasta_autosave', h); } catch (e) {}
      importarBaseJSON(await fh.getFile());   // reaproveita a restauração (inclusive backup com senha)
    } catch (e) { if (e && e.name !== 'AbortError') toast('Não foi possível ler a pasta.'); }
  }
  function escolherArquivo() { const i = $('inputArquivoJSON'); if (i) { i.value = ''; i.click(); } }

  async function renderizar() {
    const box = $('protecaoBox'); if (box) {
      let persistido = null; try { persistido = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch (e) {}
      const ts = (() => { try { return +localStorage.getItem('guia_autosave_ts') || 0; } catch (e) { return 0; } })();
      let h = '<div style="font-size:.78rem;margin:8px 0;line-height:1.5;">';
      h += persistido === true ? '🛡️ Armazenamento protegido pelo navegador: <b>sim</b>' : '⚠️ Armazenamento protegido pelo navegador: <b>não</b> (instale o app na tela inicial para aumentar a proteção).';
      h += '</div>';
      if (suportaPasta) {
        if (!pasta) h += '<button class="btn" id="protEscolher">📁 Salvar automaticamente numa pasta</button><div style="font-size:.74rem;color:var(--text-muted);margin-top:6px;">A cada alteração o app grava ' + NOME + ' na pasta escolhida. Limpar o navegador não apaga esse arquivo.</div>';
        else {
          h += '<div class="al-status">' + (estadoPasta === 'ok' ? '✅ Salvando automaticamente em "' + pasta.name + '"' + (ts ? ' · último: ' + new Date(ts).toLocaleString('pt-BR') : '') : estadoPasta === 'erro' ? '❌ Erro ao gravar na pasta "' + pasta.name + '".' : '⚠️ O navegador pediu permissão de novo para a pasta "' + pasta.name + '".') + '</div>';
          if (estadoPasta !== 'ok') h += '<button class="btn" id="protReativar">🔓 Reativar salvamento automático</button>';
          h += '<button class="btn-nao-mini" id="protDesligar" style="margin-top:6px;">Parar de salvar na pasta</button>';
        }
      } else {
        h += '<div style="font-size:.74rem;color:var(--text-muted);">Este navegador não permite salvar numa pasta automaticamente. Use "Realizar backup" com frequência (o arquivo vai para Downloads e não some ao limpar o navegador).</div>';
      }
      box.innerHTML = h;
      const b = (id, f) => { const e = $(id); if (e) e.onclick = f; };
      b('protEscolher', escolherPasta); b('protReativar', reativar); b('protDesligar', desligar);
    }
    const v = $('restaurarVazio'); if (v) v.style.display = temDados() ? 'none' : '';
    const bp = $('restPasta'); if (bp) bp.style.display = suportaPasta ? '' : 'none';
  }

  async function compartilhar() {
    if (!temDados()) return toast('Nenhum dado para enviar.');
    let texto = JSON.stringify({ cidadaos: BASE_DADOS.cidadaos, ruas: Array.from(BASE_DADOS.ruas).sort(), perfil: lerPerfil(), historico: historicoCache });
    if (senhaDefinida() && senhaSessao && cryptoOk()) texto = JSON.stringify(await cifrarTexto(texto, senhaSessao));
    const nome = 'ACS_BACKUP_' + isoLocal(new Date()).split('-').reverse().join('-') + '.json';
    let arq = new File([texto], nome, { type: 'application/json' });
    if (!(navigator.canShare && navigator.canShare({ files: [arq] }))) arq = new File([texto], nome, { type: 'text/plain' });
    try {
      if (!(navigator.canShare && navigator.canShare({ files: [arq] }))) throw new Error('sem-share');
      await navigator.share({ files: [arq], title: 'Backup Guia TACS' });
      try { localStorage.setItem('guia_ultimo_backup', JSON.stringify({ d: isoLocal(new Date()), cifrado: texto.indexOf('"formato"') > -1 })); } catch (e) {}
      atualizarStatusBackup();
    } catch (e) { if (e && e.name === 'AbortError') return; toast('Este aparelho não permite compartilhar o arquivo. Use "Realizar backup".'); }
  }
  async function receberCompartilhado() {
    if (!/[?&]recebido=1/.test(location.search)) return;
    try {
      const c = await caches.open('guia-recebido'), r = await c.match('./recebido.json');
      history.replaceState(null, '', location.pathname);
      if (!r) return;
      const blob = await r.blob(); await c.delete('./recebido.json');
      importarBaseJSON(new File([blob], 'recebido.json'));
    } catch (e) { console.error(e); }
  }

  window.__protecao = { restaurarDaPasta, escolherArquivo, renderizar, compartilhar };

  window.addEventListener('DOMContentLoaded', async () => {
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
    if (suportaPasta) { try { pasta = await BaseIDB.get('pasta_autosave') || null; } catch (e) {} if (pasta) { try { estadoPasta = (await pasta.queryPermission({ mode: 'readwrite' })) === 'granted' ? 'ok' : 'precisa'; } catch (e) { estadoPasta = 'erro'; } } }
    const bc = $('btnCompartilhar'); if (bc && navigator.canShare && navigator.share) bc.style.display = '';
    renderizar();
    setTimeout(receberCompartilhado, 1200);
    setTimeout(renderizar, 1500); setTimeout(renderizar, 4000);   // depois que a base carregar
  });
  if (typeof atualizarInterface === 'function') { const ai = window.atualizarInterface; window.atualizarInterface = function () { const r = ai.apply(this, arguments); renderizar(); return r; }; }
})();

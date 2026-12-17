'use strict';
/* =========================================================
   Mapeamento de macro-processos — site independente
   Dados: arquivo mapeamento.json guardado no GitHub (ramo "dados" deste repositório).
   Quem abre o link vê a tabela; para editar, o aparelho precisa da chave (token do GitHub).
   ========================================================= */

// 'publico': todos veem, só quem tem a chave edita · 'privado': só quem tem a chave vê e edita · 'local': cada aparelho guarda a sua cópia
const MODO = 'publico';
const DADOS_REPO = ''; // vazio = este mesmo repositório, no ramo RAMO; preenchido = outro repositório (ramo padrão dele)
const RAMO = 'dados';
const ARQ = 'mapeamento.json';

// ---------- utilitários ----------
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hoje = () => iso(new Date());
const fmt = s => s ? s.split('-').reverse().join('/') : '-';
const fmtHoras = min => `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`;
const val = id => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3200); }
function abrirModal(html) { $('#modalCaixa').innerHTML = html; $('#modal').hidden = false; }
function fecharModal() { $('#modal').hidden = true; }
// horas digitadas: "12", "12,5", "12h30", "12:30"
function lerHoras(v) {
  v = String(v || '').trim().toLowerCase(); if (!v) return null;
  const m = v.match(/^(\d+)\s*[h:]\s*(\d{1,2})?\s*(min)?$/); if (m) return +m[1] * 60 + (+m[2] || 0);
  const n = parseFloat(v.replace(',', '.')); return isNaN(n) ? null : Math.round(n * 60);
}
function base64Utf8(txt) {
  const bytes = new TextEncoder().encode(txt); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const deBase64 = s => new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/\s/g, '')), ch => ch.charCodeAt(0)));

// ---------- estado ----------
let M = null;      // { versao, atualizadoEm, data, autor, itens: [{ id, codigo, molde, processo, efetivo, horas (min) }] }
let sha = null;    // versão do arquivo no GitHub
let visto = localStorage.getItem('mapa-visto') || null;        // atualizadoEm da última cópia lida ou gravada na nuvem
let pendente = localStorage.getItem('mapa-pendente') === '1';   // há alteração deste aparelho ainda não enviada
let gravando = null, timerGravar = null;

function chave() { try { return JSON.parse(localStorage.getItem('mapa-chave') || 'null'); } catch { return null; } }
// dono e repositório saem do próprio endereço do site (usuario.github.io/repositorio)
function cfg() {
  const k = chave() || {};
  let dono = k.dono || '', repo = k.repo || '';
  const h = location.hostname;
  if (h.endsWith('.github.io')) {
    dono = dono || h.slice(0, -'.github.io'.length);
    repo = repo || decodeURIComponent(location.pathname.split('/').filter(Boolean)[0] || '');
  }
  return { dono, repo: DADOS_REPO || repo, token: k.token || '' };
}
const podeEditar = () => MODO === 'local' || !!cfg().token;
const lugarNoSite = () => !DADOS_REPO;
const apiArq = c => `https://api.github.com/repos/${c.dono}/${c.repo}/contents/${ARQ}`;
const hdr = c => ({ Accept: 'application/vnd.github+json', ...(c.token ? { Authorization: 'Bearer ' + c.token } : {}) });

function marcar(s) {
  const e = $('#sync'); e.className = 'sync' + (s === 'ok' ? ' ok' : s ? ' off' : '');
  e.title = { ok: 'Salvo na nuvem', off: 'Alteração guardada neste aparelho, aguardando envio', env: 'Enviando…' }[s] || '';
}
function salvarLocal() { try { localStorage.setItem('mapa-db', JSON.stringify(M)); } catch { } }
function setPendente(v) { pendente = v; if (v) localStorage.setItem('mapa-pendente', '1'); else localStorage.removeItem('mapa-pendente'); }
function setVisto(v) { visto = v; if (v) localStorage.setItem('mapa-visto', v); }
async function semente() { const r = await fetch('mapeamento-inicial.json', { cache: 'no-store' }); return r.json(); }

// ---------- nuvem (GitHub) ----------
async function lerNuvem() {
  const c = cfg();
  if (!c.dono || !c.repo) throw new Error('endereço do site não identificado');
  const r = await fetch(apiArq(c) + (lugarNoSite() ? '?ref=' + RAMO : ''), { headers: hdr(c), cache: 'no-store' });
  if (r.ok) { const j = await r.json(); sha = j.sha; return JSON.parse(deBase64(j.content)); }
  if (r.status === 404) { sha = null; if (MODO === 'privado' && !c.token) throw new Error('acesso restrito'); return null; }
  if (r.status === 401) throw new Error('chave inválida ou vencida');
  if (!c.token && lugarNoSite()) { // visitante sem cota na API: lê o arquivo publicado
    const r2 = await fetch(`https://raw.githubusercontent.com/${c.dono}/${c.repo}/${RAMO}/${ARQ}`, { cache: 'no-store' });
    if (r2.ok) return r2.json();
  }
  throw new Error('GitHub ' + r.status);
}
// cria o ramo de dados a partir do ramo principal, se ainda não existir
async function garantirRamo(c) {
  if (!lugarNoSite()) return;
  const b = `https://api.github.com/repos/${c.dono}/${c.repo}`;
  if ((await fetch(`${b}/branches/${RAMO}`, { headers: hdr(c), cache: 'no-store' })).ok) return;
  const info = await (await fetch(b, { headers: hdr(c), cache: 'no-store' })).json();
  const ref = await (await fetch(`${b}/git/ref/heads/${info.default_branch}`, { headers: hdr(c), cache: 'no-store' })).json();
  await fetch(`${b}/git/refs`, { method: 'POST', headers: { ...hdr(c), 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: 'refs/heads/' + RAMO, sha: ref.object.sha }) });
}
async function gravarNuvem(c) {
  const enviado = M.atualizadoEm;
  const put = () => fetch(apiArq(c), { method: 'PUT', keepalive: true, headers: { ...hdr(c), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Mapeamento ' + new Date().toLocaleString('pt-BR'), content: base64Utf8(JSON.stringify(M, null, 1)), ...(lugarNoSite() ? { branch: RAMO } : {}), ...(sha ? { sha } : {}) }) });
  if (!sha) await garantirRamo(c);
  let r = await put();
  if (r.status === 409 || r.status === 422) {
    // a nuvem mudou desde a última leitura: se outro aparelho gravou depois, não sobrescreve
    const n = await lerNuvem();
    if (n && n.atualizadoEm !== visto && n.atualizadoEm !== enviado) return adotarDaNuvem(n, true);
    r = await put();
  }
  if (r.status === 401) throw new Error('chave inválida ou vencida');
  if (r.status === 403 || r.status === 404) throw new Error('a chave não tem permissão de gravar');
  if (!r.ok) throw new Error('GitHub ' + r.status);
  sha = (await r.json()).content.sha;
  setVisto(enviado);
  if (M.atualizadoEm === enviado) { setPendente(false); marcar('ok'); }
  else agendarEnvio(); // mudou de novo enquanto enviava
}
function adotarDaNuvem(n, conflito) {
  if (conflito) try { localStorage.setItem('mapa-conflito', JSON.stringify(M)); } catch { }
  M = n; setVisto(n.atualizadoEm); setPendente(false); salvarLocal(); render(); marcar('ok');
  if (conflito) toast('O mapeamento foi alterado em outro aparelho: carreguei essa versão. A sua última alteração ficou guardada neste aparelho.');
}
function agendarEnvio(ms = 1200) { clearTimeout(timerGravar); timerGravar = setTimeout(enviar, ms); }
async function enviar() {
  if (gravando) return agendarEnvio(800);
  const c = cfg(); if (!c.token || !pendente || MODO === 'local') return;
  marcar('env');
  gravando = gravarNuvem(c).catch(e => { marcar('off'); toast('Não consegui salvar na nuvem (' + e.message + '). A alteração ficou neste aparelho e será enviada depois.'); });
  await gravando; gravando = null;
}
function salvar() {
  M.atualizadoEm = new Date().toISOString();
  salvarLocal();
  if (MODO === 'local') return;
  setPendente(true); marcar('env'); agendarEnvio();
}

async function carregar() {
  let local = null; try { local = JSON.parse(localStorage.getItem('mapa-db') || 'null'); } catch { }
  if (local && local.itens) { M = local; render(); }
  if (MODO === 'local') { if (!M) { M = await semente(); salvarLocal(); } render(); return; }
  try {
    const n = await lerNuvem();
    let mandar = false;
    if (pendente && M && podeEditar()) {
      // alteração feita aqui e ainda não enviada: só envia se ninguém gravou depois
      if (!n || n.atualizadoEm === visto) mandar = true; else return adotarDaNuvem(n, true);
    } else if (n) { M = n; setVisto(n.atualizadoEm); setPendente(false); salvarLocal(); }
    else if (!M) M = await semente();
    marcar(podeEditar() ? (pendente ? 'off' : 'ok') : '');
    if (mandar) enviar();
  } catch (e) {
    if (MODO === 'privado' && !podeEditar()) { M = null; return render(); }
    if (!M) M = await semente();
    marcar('off');
    if (podeEditar()) toast('Sem conexão com a nuvem (' + e.message + '): mostrando a cópia deste aparelho.');
  }
  render();
}
// ao voltar para a aba, busca o que foi salvo em outro aparelho
document.addEventListener('visibilitychange', async () => {
  if (MODO === 'local') return;
  if (document.visibilityState === 'hidden') { if (pendente) { clearTimeout(timerGravar); enviar(); } return; }
  if (pendente || gravando) return;
  try { const n = await lerNuvem(); if (n && (!M || n.atualizadoEm !== M.atualizadoEm)) { M = n; setVisto(n.atualizadoEm); salvarLocal(); render(); } } catch { }
});

// ---------- telas ----------
function render() {
  if (arraste) { renderAdiado = true; return; } // não redesenha no meio de um arraste
  const y = window.scrollY, a = document.activeElement;
  const foco = a && a.dataset ? a.dataset.k : null, sel = foco && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  $('#app').innerHTML = !M ? telaRestrita() : podeEditar() ? telaEdicao() : telaLeitura();
  window.scrollTo(0, y);
  if (foco) { const e = document.querySelector(`[data-k="${foco}"]`); if (e) { e.focus({ preventScroll: true }); if (sel) try { e.setSelectionRange(sel[0], sel[1]); } catch { } } }
}
const agendarRender = () => setTimeout(render, 0); // deixa o foco ir para o próximo campo antes de redesenhar

function telaEdicao() {
  return `<div class="secao"><h2>Mapeamento de macro-processos <span class="acoes"><button class="btn peq prim" onclick="A.macroNovo()">+ Processo</button></span></h2>
      <div class="linha" style="margin-bottom:8px">
        <label class="campo"><span>Data</span><input type="date" data-k="cab:data" value="${esc(M.data || hoje())}" onchange="A.cabecalho('data',this.value)"></label>
        <label class="campo"><span>Autor</span><input type="text" data-k="cab:autor" value="${esc(M.autor || '')}" onchange="A.cabecalho('autor',this.value)"></label>
      </div>
      <p class="muted">Controle para o balanceamento inicial da linha: valores digitados aqui. Homem-hora = efetivo × horas.</p>
      ${tabelaMapeamento()}
    </div>
    ${MODO === 'local' ? '' : `<p class="muted" style="text-align:center">Edição liberada neste aparelho · <a href="#" onclick="A.sairChave();return false">remover a chave</a></p>`}`;
}
// mapeamento geral (balanceamento da linha): valores digitados
function tabelaMapeamento() {
  const itens = M.itens;
  const todos = [...new Set(itens.map(m => m.molde))];
  const fm = window._macroMolde || '';
  const moldes = fm ? todos.filter(x => x === fm) : todos;
  const hh = m => (m.horas || 0) * (+m.efetivo || 0); // homem-hora
  const soma = (l, fn) => l.reduce((s, m) => s + (fn(m) || 0), 0);
  const h = min => min ? fmtHoras(Math.round(min)) : '';
  const inp = (m, k, val, w, alinhar = 'left') => `<input type="text" data-k="${m.id}:${k}" style="width:${w}px;text-align:${alinhar}" value="${esc(val)}" onchange="A.macroCampo('${m.id}','${k}',this.value)">`;
  const vis = itens.filter(m => moldes.includes(m.molde));
  return `<div class="linha" style="margin-bottom:8px"><select class="fixo" style="width:auto" onchange="A.filtro(this.value)"><option value="">Todos os moldes (${todos.length})</option>${todos.map(x => `<option ${x === fm ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
    <span class="muted">Digite o efetivo e as horas de cada processo. Horas aceitam 12 · 12,5 · 12h30. Arraste pela alça ${GRIP} para mudar a ordem: o código é renumerado na nova ordem.</span></div>
    <div class="rolagem"><table class="tab"><tr><th></th><th>Código</th><th>Molde</th><th>Processo</th><th class="num">Efetivo</th><th class="num">Horas</th><th class="num">Homem-hora</th><th></th></tr>
    ${moldes.map(mo => { const ms = itens.filter(m => m.molde === mo); return ms.map(m => `<tr data-id="${m.id}" data-molde="${esc(m.molde)}">
        <td class="alca-td"><button type="button" class="alca" data-k="${m.id}:ordem" title="Arraste para mudar a ordem" aria-label="Mudar a ordem de ${esc(m.codigo || m.processo)}">${GRIP}</button></td>
        <td>${inp(m, 'codigo', m.codigo, 62)}</td><td>${inp(m, 'molde', m.molde, 110)}</td><td>${inp(m, 'processo', m.processo, 190)}</td>
        <td class="num">${inp(m, 'efetivo', m.efetivo ?? '', 54, 'right')}</td>
        <td class="num">${inp(m, 'horas', m.horas ? fmtHoras(m.horas) : '', 72, 'right')}</td>
        <td class="num">${h(hh(m))}</td>
        <td><button class="x" data-k="${m.id}:del" onclick="A.macroDel('${m.id}')">×</button></td></tr>`).join('')
      + `<tr><td></td><td></td><td colspan="3" class="muted">Subtotal ${esc(mo)}</td><td class="num"><b>${h(soma(ms, m => m.horas))}</b></td><td class="num"><b>${h(soma(ms, hh))}</b></td><td></td></tr>`; }).join('')}
    <tr><th colspan="5">Total${fm ? ' · ' + esc(fm) : ' da embarcação'}</th><th class="num">${h(soma(vis, m => m.horas)) || '0h'}</th><th class="num">${h(soma(vis, hh)) || '0h'}</th><th></th></tr></table></div>`;
}
// visitante: a mesma tabela, só para leitura
function telaLeitura() {
  const itens = M.itens, fm = window._macroMolde || '';
  const todos = [...new Set(itens.map(m => m.molde))];
  const moldes = fm ? todos.filter(x => x === fm) : todos;
  const hh = m => (m.horas || 0) * (+m.efetivo || 0);
  const soma = (l, fn) => l.reduce((s, m) => s + (fn(m) || 0), 0);
  const h = min => min ? fmtHoras(Math.round(min)) : '';
  const vis = itens.filter(m => moldes.includes(m.molde));
  return `<div class="secao"><h2>Mapeamento de macro-processos</h2>
    <p class="muted">${M.autor ? 'Autor: ' + esc(M.autor) + ' · ' : ''}${M.data ? 'Data: ' + fmt(M.data) + ' · ' : ''}${M.atualizadoEm ? 'Atualizado em ' + new Date(M.atualizadoEm).toLocaleString('pt-BR') + ' · ' : ''}somente leitura</p>
    <div class="linha" style="margin-bottom:8px"><select class="fixo" style="width:auto" onchange="A.filtro(this.value)"><option value="">Todos os moldes (${todos.length})</option>${todos.map(x => `<option ${x === fm ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
    <div class="rolagem"><table class="tab"><tr><th>Código</th><th>Molde</th><th>Processo</th><th class="num">Efetivo</th><th class="num">Horas</th><th class="num">Homem-hora</th></tr>
    ${moldes.map(mo => { const ms = itens.filter(m => m.molde === mo); return ms.map(m => `<tr><td><b>${esc(m.codigo)}</b></td><td>${esc(m.molde)}</td><td>${esc(m.processo)}</td><td class="num">${m.efetivo ?? ''}</td><td class="num">${h(m.horas)}</td><td class="num">${h(hh(m))}</td></tr>`).join('')
      + `<tr><td></td><td colspan="3" class="muted">Subtotal ${esc(mo)}</td><td class="num"><b>${h(soma(ms, m => m.horas))}</b></td><td class="num"><b>${h(soma(ms, hh))}</b></td></tr>`; }).join('')}
    <tr><th colspan="4">Total${fm ? ' · ' + esc(fm) : ' da embarcação'}</th><th class="num">${h(soma(vis, m => m.horas)) || '0h'}</th><th class="num">${h(soma(vis, hh)) || '0h'}</th></tr></table></div>
  </div>
  ${blocoResponsavel(false)}`;
}
function telaRestrita() {
  return `<div class="secao" style="max-width:520px;margin:30px auto;text-align:center">
    <h2 style="justify-content:center">Acesso restrito</h2>
    <p class="muted">Este mapeamento está liberado só para o responsável.</p>
    ${blocoResponsavel(true)}</div>`;
}
const blocoResponsavel = aberto => `<details class="${aberto ? '' : 'secao'}" ${aberto ? 'open' : ''} style="text-align:left"><summary class="muted">Sou o responsável pelo mapeamento</summary>
    <p class="muted">Informe a chave de acesso (token do GitHub) para editar o mapeamento neste aparelho.</p>
    <button class="btn" onclick="A.configChave()">Liberar edição neste aparelho</button></details>`;

// ---------- ordem e numeração ----------
const GRIP = '<svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true"><g fill="currentColor"><circle cx="2" cy="2" r="1.5"/><circle cx="8" cy="2" r="1.5"/><circle cx="2" cy="8" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="2" cy="14" r="1.5"/><circle cx="8" cy="14" r="1.5"/></g></svg>';
// código segue a ordem dentro de cada molde: prefixo mais usado no molde (C, V, PF…) + 01, 02… (mesma regra da aba Controle do app)
function renumerar(molde) {
  if (molde == null) return;
  const ms = M.itens.filter(m => m.molde === molde); if (!ms.length) return;
  const pref = {}; ms.forEach(m => { const p = (String(m.codigo || '').trim().match(/^[A-Za-zÀ-ú]+/) || [''])[0].toUpperCase(); if (p) pref[p] = (pref[p] || 0) + 1; });
  const p = Object.keys(pref).sort((a, b) => pref[b] - pref[a])[0] || String(molde).normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 1).toUpperCase() || 'M';
  ms.forEach((m, i) => { m.codigo = p + String(i + 1).padStart(2, '0'); });
}
// leva um processo para antes/depois de outro; se o outro é de outro molde, ele passa para esse molde
function moverPara(id, alvoId, depois) {
  const its = M.itens, antes = JSON.stringify(its);
  const i = its.findIndex(m => m.id === id); if (i < 0 || id === alvoId) return false;
  const [m] = its.splice(i, 1); const antigo = m.molde;
  const j = its.findIndex(x => x.id === alvoId); if (j < 0) { its.splice(i, 0, m); return false; }
  m.molde = its[j].molde; its.splice(depois ? j + 1 : j, 0, m);
  renumerar(antigo); if (m.molde !== antigo) renumerar(m.molde);
  return JSON.stringify(its) !== antes;
}
// arrastar pela alça (mouse ou dedo): uma linha azul mostra onde o processo vai entrar
let arraste = null, renderAdiado = false;
const limparAlvo = () => document.querySelectorAll('tr.alvo-antes, tr.alvo-depois').forEach(r => r.classList.remove('alvo-antes', 'alvo-depois'));
function marcarAlvo() {
  const { tr: linha, y } = arraste;
  let tr = null, dmin = Infinity; // linha mais próxima do dedo/mouse (vale também em cima do subtotal)
  linha.closest('table').querySelectorAll('tr[data-id]').forEach(x => { const b = x.getBoundingClientRect(), d = Math.abs(y - (b.top + b.height / 2)); if (d < dmin) { dmin = d; tr = x; } });
  limparAlvo();
  if (!tr || tr === linha) { arraste.alvo = null; return; }
  const r = tr.getBoundingClientRect(); arraste.depois = y > r.top + r.height / 2; arraste.alvo = tr.dataset.id;
  tr.classList.add(arraste.depois ? 'alvo-depois' : 'alvo-antes');
}
function rolarDuranteArraste() { // perto da borda da tela, rola a página
  if (!arraste) return;
  const topo = $('.topo').getBoundingClientRect().bottom, m = 60, y = arraste.y, H = window.innerHeight;
  const v = y < topo + m ? -Math.ceil((topo + m - y) / 4) : y > H - m ? Math.ceil((y - (H - m)) / 4) : 0;
  if (v) { window.scrollBy(0, v); marcarAlvo(); }
  requestAnimationFrame(rolarDuranteArraste);
}
function soltar(e, cancelou) {
  if (!arraste || (e && e.pointerId !== arraste.pid)) return;
  const { tr, id, alvo, depois } = arraste;
  limparAlvo(); tr.classList.remove('arrastando'); document.body.classList.remove('arrastando');
  arraste = null;
  if (!cancelou && alvo && moverPara(id, alvo, depois)) salvar();
  renderAdiado = false; render();
}
$('#app').addEventListener('pointerdown', e => {
  const al = e.target.closest('.alca'); if (!al || e.button > 0 || arraste) return;
  e.preventDefault();
  if (document.activeElement && document.activeElement.matches('input')) document.activeElement.blur(); // grava o campo que estava sendo digitado
  const tr = al.closest('tr');
  arraste = { tr, id: tr.dataset.id, pid: e.pointerId, y: e.clientY, alvo: null, depois: false };
  try { al.setPointerCapture(e.pointerId); } catch { }
  tr.classList.add('arrastando'); document.body.classList.add('arrastando');
  requestAnimationFrame(rolarDuranteArraste);
});
window.addEventListener('pointermove', e => { if (!arraste || e.pointerId !== arraste.pid) return; e.preventDefault(); arraste.y = e.clientY; marcarAlvo(); }, { passive: false });
window.addEventListener('pointerup', e => soltar(e, false));
window.addEventListener('pointercancel', e => soltar(e, true));
// setas ↑ ↓ com a alça selecionada: troca com o vizinho do mesmo molde
$('#app').addEventListener('keydown', e => {
  const al = e.target.closest && e.target.closest('.alca'); if (!al || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  const id = al.closest('tr').dataset.id, m = porId(id); if (!m) return;
  const ids = M.itens.filter(x => x.molde === m.molde).map(x => x.id), i = ids.indexOf(id), d = e.key === 'ArrowUp' ? -1 : 1;
  if (!ids[i + d]) return;
  if (moverPara(id, ids[i + d], d > 0)) { salvar(); render(); }
});

// ---------- ações ----------
const porId = id => M.itens.find(m => m.id === id);
const A = {
  macroCampo(id, k, v) {
    const m = porId(id); if (!m) return; const antes = m.molde;
    m[k] = k === 'efetivo' ? (v === '' ? '' : +String(v).replace(',', '.')) : k === 'horas' ? lerHoras(v) : v;
    if (k === 'molde' && v !== antes) { renumerar(antes); renumerar(v); } // trocou de molde: vai para o fim do outro e os dois grupos se renumeram
    salvar(); agendarRender();
  },
  macroNovo() { const its = M.itens; const ult = its[its.length - 1]; const molde = window._macroMolde || (ult ? ult.molde : ''); its.push({ id: uid(), codigo: '', molde, processo: '', efetivo: '' }); renumerar(molde); salvar(); render(); },
  macroDel(id) { if (!confirm('Remover este macro-processo do mapeamento?')) return; const mo = (porId(id) || {}).molde; M.itens = M.itens.filter(m => m.id !== id); renumerar(mo); salvar(); render(); },
  cabecalho(k, v) { M[k] = v; salvar(); },
  filtro(v) { window._macroMolde = v; render(); },
  configChave() {
    const c = cfg(), noSite = location.hostname.endsWith('.github.io') && !DADOS_REPO;
    abrirModal(`<h3>Liberar edição neste aparelho</h3>
      <p class="muted">Cole o token do GitHub com permissão <b>Contents: Read and write</b> neste repositório. Ele fica guardado só neste aparelho.</p>
      ${noSite ? '' : `<label class="campo"><span>Usuário GitHub</span><input type="text" id="kDono" value="${esc(c.dono)}"></label>
      <label class="campo"><span>Repositório</span><input type="text" id="kRepo" value="${esc(c.repo)}"></label>`}
      <label class="campo"><span>Token</span><input type="password" id="kToken" autocomplete="off" placeholder="github_pat_…"></label>
      <div class="rodape-acoes"><button class="btn" onclick="fecharModal()">Cancelar</button><button class="btn prim" onclick="A.salvarChave()">Testar e salvar</button></div>`);
  },
  async salvarChave() {
    const k = { token: val('kToken') };
    if ($('#kDono')) { k.dono = val('kDono'); k.repo = val('kRepo'); }
    if (!k.token) return toast('Cole o token.');
    const c = { ...cfg(), ...k };
    try {
      const r = await fetch(`https://api.github.com/repos/${c.dono}/${c.repo}`, { headers: hdr(c), cache: 'no-store' });
      if (r.status === 401) throw new Error('token inválido ou vencido');
      if (!r.ok) throw new Error('o token não tem acesso a este repositório');
      localStorage.setItem('mapa-chave', JSON.stringify(k));
      fecharModal(); toast('Edição liberada neste aparelho.');
      await carregar();
    } catch (e) { toast('Não funcionou: ' + e.message); }
  },
  sairChave() {
    if (pendente && !confirm('Há uma alteração ainda não enviada para a nuvem. Remover a chave mesmo assim?')) return;
    localStorage.removeItem('mapa-chave'); setPendente(false); marcar(''); carregar();
  },
};
window.A = A; window.fecharModal = fecharModal;
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') fecharModal(); });

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
carregar();

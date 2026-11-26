/* Shared client library for all MITS Club Portal pages */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = d => d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const pill = s => `<span class="pill ${esc(s)}">${esc(s)}</span>`;
const LOGIN = { student: '/student_login.html', admin: '/admin_login.html', club_admin: '/admin_login.html' };
const HOME = { student: '/student.html', admin: '/admin.html', club_admin: '/clubadmin.html' };

async function logout() { try { await sb.auth.signOut(); } catch {} localStorage.removeItem('token'); location.href = LOGIN[localStorage.getItem('lastRole')] || '/index.html'; }

function toast(msg, type = 'ok') {
  let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = 'toast ' + type; t.textContent = msg; box.appendChild(t); setTimeout(() => t.remove(), 3500);
}
// run an async action, toast result, return true on success
async function act(fn, okMsg) { try { await fn(); if (okMsg) toast(okMsg); return true; } catch (e) { toast(e.message, 'err'); return false; } }

function modal(html) {
  const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.innerHTML = `<div class="modal">${html}</div>`;
  bg.addEventListener('mousedown', e => { if (e.target === bg) bg.remove(); }); document.body.appendChild(bg); return bg;
}
function confirmBox(msg) {
  return new Promise(res => {
    const m = modal(`<h2>Please confirm</h2><p class="muted" style="margin-bottom:18px">${esc(msg)}</p><div class="acts"><button class="btn" id="n">Cancel</button><button class="btn err" id="y">Confirm</button></div>`);
    $('#n', m).onclick = () => { m.remove(); res(false); }; $('#y', m).onclick = () => { m.remove(); res(true); };
  });
}
// fields: [{n,l,t,opts:[[value,label]],req}]; onSubmit receives an object of values
function formModal(title, fields, vals, onSubmit) {
  const m = modal(`<h2>${esc(title)}</h2><form>${fields.map(f => {
    const v = vals?.[f.n] ?? '', id = 'f_' + f.n, r = f.req === false ? '' : 'required';
    let el;
    if (f.t === 'textarea') el = `<textarea id="${id}" rows="4" ${r}>${esc(v)}</textarea>`;
    else if (f.t === 'select') el = `<select id="${id}" ${r}>${f.opts.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    else if (f.t === 'image') el = `<input id="${id}" type="file" accept="image/png,image/jpeg,image/webp"><input type="hidden" id="${id}_u" value="${esc(v)}">${v ? `<small class="muted">Current: ${esc(v)}</small>` : ''}`;
    else el = `<input id="${id}" type="${f.t || 'text'}" value="${esc(v)}" ${r} ${f.t === 'password' ? 'autocomplete="new-password"' : ''}>`;
    return `<label for="${id}">${esc(f.l)}</label>${el}`;
  }).join('')}<p class="muted" id="ferr" style="color:#fca5a5;margin-bottom:10px"></p><div class="acts"><button type="button" class="btn" id="cx">Cancel</button><button class="btn pri" id="ok">Save</button></div></form>`);
  $('#cx', m).onclick = () => m.remove();
  $('form', m).onsubmit = async e => {
    e.preventDefault(); const btn = $('#ok', m); btn.disabled = true; $('#ferr', m).textContent = '';
    try {
      const out = {};
      for (const f of fields) {
        const el = $('#f_' + f.n, m);
        if (f.t === 'image') {
          out[f.n] = $('#f_' + f.n + '_u', m).value;
          if (el.files[0]) {
            const dataUrl = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(el.files[0]); });
            out[f.n] = (await api('/upload', { method: 'POST', body: { dataUrl } })).url;
          }
        } else out[f.n] = el.value;
      }
      await onSubmit(out); m.remove();
    } catch (err) { $('#ferr', m).textContent = err.message; btn.disabled = false; }
  };
  return m;
}

/* Searchable / filterable / sortable / paginated table.
   cfg: {cols:[{k,l,html:(row)=>string}], rows, filter:{k,l}, actions:(row)=>[{l,cls,fn}], empty, per} */
function table(cfg) {
  const root = document.createElement('div'); let query = '', filt = '', sortK = null, dir = 1, page = 0; const per = cfg.per || 8;
  const text = r => cfg.cols.map(c => r[c.k]).join(' ').toLowerCase();
  const draw = () => {
    let rows = cfg.rows.filter(r => (!query || text(r).includes(query)) && (!filt || String(r[cfg.filter.k]) === filt));
    if (sortK) rows = [...rows].sort((a, b) => String(a[sortK] ?? '').localeCompare(String(b[sortK] ?? ''), undefined, { numeric: true }) * dir);
    const pages = Math.max(1, Math.ceil(rows.length / per)); page = Math.min(page, pages - 1);
    const vis = rows.slice(page * per, page * per + per);
    const filterOpts = cfg.filter ? [...new Set(cfg.rows.map(r => r[cfg.filter.k]))].filter(Boolean) : [];
    root.innerHTML = `<div class="tools"><input placeholder="Search..." value="${esc(query)}" id="s">${cfg.filter ? `<select id="f"><option value="">All ${esc(cfg.filter.l)}</option>${filterOpts.map(o => `<option ${o === filt ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` : ''}</div>` +
      (vis.length ? `<div class="tablewrap"><table><thead><tr>${cfg.cols.map(c => `<th data-k="${c.k}">${esc(c.l)}${sortK === c.k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}${cfg.actions ? '<th>Actions</th>' : ''}</tr></thead><tbody>${vis.map((r, i) => `<tr>${cfg.cols.map(c => `<td>${c.html ? c.html(r) : esc(r[c.k])}</td>`).join('')}${cfg.actions ? `<td>${cfg.actions(r).map((a, j) => `<button class="btn ${a.cls || ''}" data-i="${i}" data-j="${j}">${esc(a.l)}</button>`).join('')}</td>` : ''}</tr>`).join('')}</tbody></table></div>
        <div class="pager"><span>${rows.length} record(s)</span><button class="btn" id="pv" ${page ? '' : 'disabled'}>‹</button><span>${page + 1} / ${pages}</span><button class="btn" id="nx" ${page < pages - 1 ? '' : 'disabled'}>›</button></div>`
        : `<div class="empty"><b>🗂️</b>${esc(cfg.empty || 'Nothing to show yet.')}</div>`);
    const s = $('#s', root); s.oninput = () => { query = s.value.toLowerCase(); page = 0; const p = s.selectionStart; draw(); const n = $('#s', root); n.focus(); n.setSelectionRange(p, p); };
    if ($('#f', root)) $('#f', root).onchange = e => { filt = e.target.value; page = 0; draw(); };
    root.querySelectorAll('th[data-k]').forEach(th => th.onclick = () => { dir = sortK === th.dataset.k ? -dir : 1; sortK = th.dataset.k; draw(); });
    if ($('#pv', root)) { $('#pv', root).onclick = () => { page--; draw(); }; $('#nx', root).onclick = () => { page++; draw(); }; }
    root.querySelectorAll('button[data-j]').forEach(b => b.onclick = async () => { const r = vis[+b.dataset.i]; b.disabled = true; await cfg.actions(r)[+b.dataset.j].fn(r); b.disabled = false; });
  };
  draw(); return root;
}

/* Dashboard shell. cfg: {role, nav:[{id,label,render(el),badge?}], who:(user)=>[label,name]} */
async function dashboard(cfg) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return (location.href = LOGIN[cfg.role === 'student' ? 'student' : 'admin']);
  let user; try { user = await api('/me'); } catch { return logout(); }
  if (user.role !== cfg.role) return (location.href = HOME[user.role]);
  localStorage.setItem('lastRole', user.role);
  document.body.innerHTML = `<div class="layout"><aside class="sidebar" id="sb"><div class="brand"><img src="/images/mits-logo.jpeg" alt="MITS"><div>MITS GWALIOR<small>CLUB MANAGEMENT PORTAL</small></div></div>
    <div class="who"><small>${esc(cfg.who(user)[0])}</small><h3>${esc(cfg.who(user)[1])}</h3></div><nav id="nav"></nav><nav class="logout"><button id="lo">Logout</button></nav></aside>
    <main class="main"><header class="topbar"><div style="display:flex;gap:12px;align-items:center"><button class="menu" id="mn">☰</button><div><h1 id="ttl"></h1><p class="muted">${esc(user.name)} · ${esc(user.email)}</p></div></div></header><div id="view"></div></main></div>`;
  $('#lo').onclick = async () => { if (await confirmBox('Log out of the portal?')) logout(); };
  $('#mn').onclick = () => $('#sb').classList.toggle('open');
  const nav = $('#nav'), view = $('#view');
  const go = async (id, btn) => {
    const item = cfg.nav.find(n => n.id === id); nav.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
    $('#ttl').textContent = item.label; $('#sb').classList.remove('open'); history.replaceState(null, '', '#' + id);
    view.innerHTML = '<div class="spin"></div>';
    const el = document.createElement('div');
    try { await item.render(el, user, () => go(id, btn)); view.innerHTML = ''; view.appendChild(el); }
    catch (e) { view.innerHTML = `<div class="panel"><div class="empty"><b>⚠️</b>${esc(e.message)}</div></div>`; }
  };
  cfg.nav.forEach(n => { const b = document.createElement('button'); b.innerHTML = `<span>${esc(n.label)}</span>`; b.onclick = () => go(n.id, b); b.dataset.id = n.id; nav.appendChild(b); });
  const start = nav.querySelector(`button[data-id="${location.hash.slice(1)}"]`) || nav.firstChild; go(start.dataset.id, start);
}
const statCards = items => `<div class="stats">${items.map(([l, v]) => `<div class="card"><small>${esc(l)}</small><h2>${esc(v)}</h2></div>`).join('')}</div>`;
const panel = (title, inner, head = '') => `<div class="panel"><h2>${esc(title)}${head}</h2>${inner}</div>`;

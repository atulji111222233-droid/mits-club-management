/* api(path, {method, body}) - purane REST-style calls ko Supabase queries me badalta hai.
   Permissions yahan nahi, database ki RLS policies (supabase/schema.sql) enforce karti hain. */
const fail = e => {
  if (!e) return;
  if (e.status === 401 || /JWT/.test(e.message || '')) { toast('Session expired. Please log in again.', 'err'); setTimeout(logout, 1200); throw new Error('Session expired'); }
  if (e.code === '23505') throw new Error('This record already exists');
  if (e.code === '42501') throw new Error('You do not have permission to do this');
  if (e.code === '23514') throw new Error('Some value is invalid');
  throw new Error(e.message || 'Request failed');
};
const dupMsg = (e, msg) => { if (e && e.code === '23505') throw new Error(msg); fail(e); };
async function uid() { const { data: { session } } = await sb.auth.getSession(); if (!session) throw new Error('Please log in again'); return session.user.id; }
async function prof() { const { data, error } = await sb.from('profiles').select('*').eq('id', await uid()).single(); fail(error); return data; }
const toUser = p => ({ id: p.id, role: p.role, loginId: p.login_id, name: p.name, email: p.email, branch: p.branch, year: p.year, phone: p.phone, clubId: p.club_id });
const nint = (v, l) => { const n = Number(v === '' || v == null ? 0 : v); if (!Number.isInteger(n) || n < 0 || n > 100000) throw new Error(l + ' is invalid'); return n; };
const txt = (v, l, min, max) => { v = String(v || '').trim(); if (v.length < min || v.length > max) throw new Error(`${l} must be ${min}-${max} characters`); return v; };
const dt = v => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '') || isNaN(Date.parse(v))) throw new Error('Date is invalid'); return v; };
const must = async (q, msg) => { const { data, error } = await q.select(); fail(error); if (!data || !data.length) throw new Error(msg || 'Not found, or you are not allowed to change it'); return data; };
const cnt = async (t, f, sel = '*') => { let q = sb.from(t).select(sel, { count: 'exact', head: true }); if (f) q = f(q); const { count, error } = await q; fail(error); return count || 0; };
const list = async q => { const { data, error } = await q; fail(error); return data || []; };
const flatMem = r => ({ id: r.id, status: r.status, created_at: r.created_at, club_id: r.club_id, name: r.profiles?.name, login_id: r.profiles?.login_id, branch: r.profiles?.branch, year: r.profiles?.year, email: r.profiles?.email, club_name: r.clubs?.name });
const flatReg = r => ({ id: r.id, status: r.status, created_at: r.created_at, event_id: r.event_id, name: r.profiles?.name, login_id: r.profiles?.login_id, branch: r.profiles?.branch, event_title: r.events?.title, event_date: r.events?.date, location: r.events?.location, club_name: r.events?.clubs?.name });
const flatAnn = r => ({ ...r, club_name: r.clubs?.name || null });
const MEM = 'id,status,created_at,club_id,profiles(name,login_id,branch,year,email),clubs(name)';
const REG = 'id,status,created_at,event_id,profiles(name,login_id,branch),events!inner(title,date,location,club_id,clubs(name))';
const setStatus = async (t, id, s) => { if (!['approved', 'rejected'].includes(s)) throw new Error('Invalid status'); await must(sb.from(t).update({ status: s }).eq('id', id), 'Request not found, or it belongs to another club'); return { ok: true }; };
const clubBody = b => ({ name: txt(b.name, 'Club name', 2, 100), category: String(b.category || 'General').slice(0, 50), description: String(b.description || '').trim().slice(0, 2000), fee: nint(b.fee, 'Fee'), image: String(b.image || '').trim() });
const evBody = b => ({ title: txt(b.title, 'Title', 2, 150), date: dt(b.date), location: txt(b.location, 'Location', 2, 150), description: String(b.description || '').trim().slice(0, 2000), fee: nint(b.fee, 'Fee') });
const annBody = b => ({ title: txt(b.title, 'Title', 2, 150), message: txt(b.message, 'Message', 2, 2000) });
const myClub = async () => { const p = await prof(); if (p.role !== 'club_admin' || !p.club_id) throw new Error('No club assigned to this account'); return p.club_id; }; // club hamesha database se

const R = []; const add = (m, p, f) => R.push([m, new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), f]);
async function api(path, { method = 'GET', body } = {}) {
  for (const [m, re, f] of R) { if (m !== method) continue; const x = re.exec(path); if (x) return f(x.groups || {}, body || {}); }
  throw new Error('Unknown request: ' + method + ' ' + path);
}

// ---- profile / upload
add('GET', '/me', async () => toUser(await prof()));
add('PUT', '/me', async (p, b) => {
  const { error } = await sb.from('profiles').update({ name: txt(b.name, 'Name', 2, 100), branch: String(b.branch || '').trim().slice(0, 50), year: String(b.year || '').trim().slice(0, 20), phone: String(b.phone || '').trim().slice(0, 20) }).eq('id', await uid()); fail(error);
  if (b.password) { if (b.password.length < 8 || !/[A-Za-z]/.test(b.password) || !/\d/.test(b.password)) throw new Error('Password needs 8+ characters with a letter and a number'); const { error: e2 } = await sb.auth.updateUser({ password: b.password }); fail(e2); }
  return toUser(await prof());
});
add('POST', '/upload', async (p, b) => {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/.exec(b.dataUrl || ''); if (!m) throw new Error('Only PNG, JPEG or WEBP images are allowed');
  const bin = atob(m[2]); if (bin.length > 2 * 1024 * 1024) throw new Error('Image must be under 2 MB');
  const name = `${await uid()}/${crypto.randomUUID()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  const { error } = await sb.storage.from('club-images').upload(name, Uint8Array.from(bin, c => c.charCodeAt(0)), { contentType: 'image/' + m[1] }); fail(error);
  return { url: sb.storage.from('club-images').getPublicUrl(name).data.publicUrl };
});

// ---- clubs / events (read: everyone)
add('GET', '/clubs', () => list(sb.from('clubs_overview').select('*').order('name')));
add('GET', '/events', () => list(sb.from('events_overview').select('*').order('date')));
add('POST', '/clubs', async (p, b) => { const { data, error } = await sb.from('clubs').insert(clubBody(b)).select('id').single(); dupMsg(error, 'Club name already exists'); return data; });
add('PUT', '/clubs/:id', async (p, b) => { const { error } = await sb.from('clubs').update(clubBody(b)).eq('id', p.id); dupMsg(error, 'Club name already exists'); return { ok: true }; });
add('DELETE', '/clubs/:id', async p => {
  await list(sb.from('profiles').update({ role: 'student', club_id: null }).eq('club_id', p.id).eq('role', 'club_admin').select()); // admins ko student bana do
  await must(sb.from('clubs').delete().eq('id', p.id), 'Club not found'); return { ok: true };
});

// ---- main admin
add('GET', '/admin/stats', async () => {
  const [students, clubs, events, pendingMemberships, pendingRegistrations, clubAdmins, announcements, perClub] = await Promise.all([
    cnt('profiles', q => q.eq('role', 'student')), cnt('clubs'), cnt('events'), cnt('memberships', q => q.eq('status', 'pending')),
    cnt('registrations', q => q.eq('status', 'pending')), cnt('profiles', q => q.eq('role', 'club_admin')), cnt('announcements'),
    list(sb.from('clubs_overview').select('name,members').order('members', { ascending: false }))]);
  return { students, clubs, events, pendingMemberships, pendingRegistrations, clubAdmins, announcements, perClub };
});
add('GET', '/admin/students', () => list(sb.from('profiles').select('id,login_id,name,email,branch,year,phone,created_at').eq('role', 'student').order('name')));
add('DELETE', '/admin/students/:id', async p => { const { error } = await sb.rpc('admin_delete_user', { uid: p.id }); fail(error); return { ok: true }; });
add('GET', '/admin/club-admins', async () => (await list(sb.from('profiles').select('id,login_id,name,email,club_id,clubs(name)').eq('role', 'club_admin').order('name'))).map(r => ({ ...r, club_name: r.clubs?.name })));
add('POST', '/admin/club-admins', async (p, b) => {   // Main Admin seedha club admin account banata hai
  const name = txt(b.name, 'Name', 2, 100), email = txt(b.email, 'Email', 5, 120).toLowerCase(), club = Number(b.clubId);
  if (!club) throw new Error('Please choose a club');
  const { data: has } = await sb.from('profiles').select('id').eq('role', 'club_admin').eq('club_id', club).maybeSingle();
  if (has) throw new Error('This club already has an admin');
  const { data: ex, error } = await sb.from('profiles').select('id,role').eq('email', email).maybeSingle(); fail(error);
  let id;
  if (ex) { if (ex.role === 'admin') throw new Error('This account is a Main Admin'); id = ex.id; }   // pehle se registered account
  else {
    const pw = String(b.password || '');
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw new Error('Password needs 8+ characters with a letter and a number');
    const loginId = txt(b.loginId, 'Login ID', 4, 30);
    if ((await sb.rpc('email_for_login', { p_login_id: loginId })).data) throw new Error('This Login ID is already used');
    // alag temporary client: Main Admin ka apna login session bana rehta hai
    const tmp = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const r = await tmp.auth.signUp({ email, password: pw, options: { data: { name, login_id: loginId } } });
    if (r.error) throw new Error(/already registered/i.test(r.error.message) ? 'This email is already registered' : r.error.message);
    id = r.data.user?.id; if (!id) throw new Error('Could not create the account');
  }
  const { error: e2 } = await sb.from('profiles').update({ role: 'club_admin', club_id: club, name }).eq('id', id); dupMsg(e2, 'This club already has an admin');
  return { ok: true };
});
add('PUT', '/admin/club-admins/:id', async (p, b) => { const { error } = await sb.from('profiles').update({ club_id: Number(b.clubId) }).eq('id', p.id).eq('role', 'club_admin'); dupMsg(error, 'This club already has an admin'); return { ok: true }; });
add('DELETE', '/admin/club-admins/:id', async p => { await must(sb.from('profiles').update({ role: 'student', club_id: null }).eq('id', p.id).eq('role', 'club_admin')); return { ok: true }; });
add('GET', '/admin/memberships', async () => (await list(sb.from('memberships').select(MEM).order('id', { ascending: false }))).map(flatMem));
add('PUT', '/admin/memberships/:id', (p, b) => setStatus('memberships', p.id, b.status));
add('GET', '/admin/registrations', async () => (await list(sb.from('registrations').select(REG).order('id', { ascending: false }))).map(flatReg));
add('PUT', '/admin/registrations/:id', (p, b) => setStatus('registrations', p.id, b.status));
add('POST', '/admin/events', async (p, b) => { const { data, error } = await sb.from('events').insert({ ...evBody(b), club_id: Number(b.clubId) }).select('id').single(); fail(error); return data; });
add('PUT', '/admin/events/:id', async (p, b) => { await must(sb.from('events').update({ ...evBody(b), club_id: Number(b.clubId) }).eq('id', p.id), 'Event not found'); return { ok: true }; });
add('DELETE', '/admin/events/:id', async p => { await must(sb.from('events').delete().eq('id', p.id), 'Event not found'); return { ok: true }; });
add('GET', '/admin/announcements', async () => (await list(sb.from('announcements').select('*,clubs(name)').order('id', { ascending: false }))).map(flatAnn));
add('POST', '/admin/announcements', async (p, b) => { const { error } = await sb.from('announcements').insert({ ...annBody(b), club_id: b.clubId ? Number(b.clubId) : null }); fail(error); return { ok: true }; });
add('PUT', '/admin/announcements/:id', async (p, b) => { await must(sb.from('announcements').update(annBody(b)).eq('id', p.id), 'Announcement not found'); return { ok: true }; });
add('DELETE', '/admin/announcements/:id', async p => { await must(sb.from('announcements').delete().eq('id', p.id), 'Announcement not found'); return { ok: true }; });

// ---- club admin (club id database se aati hai, frontend se kabhi nahi)
add('GET', '/club/overview', async () => {
  const id = await myClub();
  const { data: club, error } = await sb.from('clubs_overview').select('*').eq('id', id).single(); fail(error);
  const [pending, events, pendingRegistrations, announcements] = await Promise.all([
    cnt('memberships', q => q.eq('club_id', id).eq('status', 'pending')), cnt('events', q => q.eq('club_id', id)),
    cnt('registrations', q => q.eq('status', 'pending').eq('events.club_id', id), '*,events!inner(club_id)'), cnt('announcements', q => q.eq('club_id', id))]);
  return { club, pending, events, pendingRegistrations, announcements };
});
add('PUT', '/club/profile', async (p, b) => { const id = await myClub(); await must(sb.from('clubs').update({ description: String(b.description || '').trim().slice(0, 2000), fee: nint(b.fee, 'Fee'), image: String(b.image || '').trim() }).eq('id', id)); return { ok: true }; });
add('GET', '/club/members', async () => (await list(sb.from('memberships').select(MEM).eq('club_id', await myClub()).eq('status', 'approved'))).map(flatMem));
add('GET', '/club/requests', async () => (await list(sb.from('memberships').select(MEM).eq('club_id', await myClub()).order('id', { ascending: false }))).map(flatMem));
add('PUT', '/club/requests/:id', async (p, b) => { await myClub(); return setStatus('memberships', p.id, b.status); });
add('GET', '/club/events', async () => list(sb.from('events_overview').select('*').eq('club_id', await myClub()).order('date')));
add('POST', '/club/events', async (p, b) => { const { data, error } = await sb.from('events').insert({ ...evBody(b), club_id: await myClub() }).select('id').single(); fail(error); return data; });
add('PUT', '/club/events/:id', async (p, b) => { await must(sb.from('events').update(evBody(b)).eq('id', p.id).eq('club_id', await myClub()), 'Event not found'); return { ok: true }; });
add('DELETE', '/club/events/:id', async p => { await must(sb.from('events').delete().eq('id', p.id).eq('club_id', await myClub()), 'Event not found'); return { ok: true }; });
add('GET', '/club/registrations', async () => (await list(sb.from('registrations').select(REG).eq('events.club_id', await myClub()).order('id', { ascending: false }))).map(flatReg));
add('PUT', '/club/registrations/:id', async (p, b) => { await myClub(); return setStatus('registrations', p.id, b.status); });
add('GET', '/club/announcements', async () => (await list(sb.from('announcements').select('*,clubs(name)').eq('club_id', await myClub()).order('id', { ascending: false }))).map(flatAnn));
add('POST', '/club/announcements', async (p, b) => { const { error } = await sb.from('announcements').insert({ ...annBody(b), club_id: await myClub() }); fail(error); return { ok: true }; });
add('PUT', '/club/announcements/:id', async (p, b) => { await must(sb.from('announcements').update(annBody(b)).eq('id', p.id).eq('club_id', await myClub()), 'Announcement not found'); return { ok: true }; });
add('DELETE', '/club/announcements/:id', async p => { await must(sb.from('announcements').delete().eq('id', p.id).eq('club_id', await myClub()), 'Announcement not found'); return { ok: true }; });

// ---- student
add('GET', '/my/memberships', async () => (await list(sb.from('memberships').select('id,status,created_at,club_id,clubs(name,category)').eq('user_id', await uid()).order('id', { ascending: false }))).map(r => ({ ...r, club_name: r.clubs?.name, category: r.clubs?.category })));
add('POST', '/clubs/:id/join', async p => {
  const user = await uid(), club = Number(p.id);
  const { error } = await sb.from('memberships').insert({ user_id: user, club_id: club });
  if (error && error.code === '23505') {
    const { data: ex } = await sb.from('memberships').select('status').eq('user_id', user).eq('club_id', club).single();
    if (ex?.status !== 'rejected') throw new Error(`You already have a ${ex?.status} request for this club`);
    await must(sb.from('memberships').update({ status: 'pending' }).eq('user_id', user).eq('club_id', club)); return { ok: true };
  }
  fail(error); return { ok: true };
});
add('GET', '/my/registrations', async () => (await list(sb.from('registrations').select('id,status,event_id,events(title,date,location,clubs(name))').eq('user_id', await uid()))).map(r => ({ id: r.id, status: r.status, event_id: r.event_id, event_title: r.events?.title, event_date: r.events?.date, location: r.events?.location, club_name: r.events?.clubs?.name })));
add('POST', '/events/:id/register', async p => { const { error } = await sb.from('registrations').insert({ user_id: await uid(), event_id: Number(p.id) }); dupMsg(error, 'You are already registered for this event'); return { ok: true }; });
add('GET', '/announcements', async () => (await list(sb.from('announcements').select('*,clubs(name)').order('id', { ascending: false }))).map(flatAnn));
add('GET', '/notifications', () => list(sb.from('notifications').select('*').order('id', { ascending: false }).limit(50)));

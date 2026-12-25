/* Vidrio Recruiting CRM v1 — static app (GitHub Pages). Talks to Supabase with the publishable key only; every
   permission is enforced in Postgres (RLS + triggers). Role shown here comes from app_metadata (display only). */
(function () {
  'use strict';
  const CFG = window.VIDRIO_RECRUITING_CONFIG || {};
  const MEET = CFG.meetUrl || 'https://meet.google.com/eky-bmtg-hjk';
  const STAGES = ['New / Uncontacted', 'Invited to Opportunity Call', 'Confirmed for Call', 'Attended Call / Follow-Up', 'No-Show / Reschedule',
    'Ready to Onboard', 'Onboarding in Progress', 'Hired / Active Rep', 'Hold / Future Start', 'Not a Fit / Archived'];
  const SOURCES = ['Indeed - luke@', 'Indeed - info@vidriofiber.com', 'Website (vidriosales.com/apply)', 'Referral', 'Direct'];
  const ONB = ['Not Started', 'Packet Sent', 'Credentials Pending', 'Active'];
  const TZ = { PT: 'America/Los_Angeles', MT: 'America/Denver', CT: 'America/Chicago', ET: 'America/New_York' };
  const $ = (sel, el) => (el || document).querySelector(sel);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const opts = (list, cur, blank) => (blank ? '<option value="">' + esc(blank) + '</option>' : '') + list.map((s) => '<option' + (s === cur ? ' selected' : '') + '>' + esc(s) + '</option>').join('');
  const kvOpts = (pairs, cur, blank) => (blank ? '<option value="">' + esc(blank) + '</option>' : '') + pairs.map((p) => '<option value="' + esc(p[0]) + '"' + (p[0] === cur ? ' selected' : '') + '>' + esc(p[1]) + '</option>').join('');
  const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2800); };
  const errMsg = (e) => { const m = (e && (e.message || e.error_description)) || 'Something went wrong'; return /onboarding_status/.test(m) ? 'Only an admin can change onboarding status.' : /row-level security|permission denied/.test(m) ? 'You do not have permission to do that.' : m; };

  // ---------- Monday Opportunity Call (Mon 10:00 AM Pacific) ----------
  function nextMondayCall(now) {
    now = now || new Date();
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', hour12: false }).formatToParts(now);
    const g = (t) => p.find((x) => x.type === t).value;
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday'));
    let add = (1 - wd + 7) % 7; if (add === 0 && Number(g('hour')) >= 11) add = 7;
    const d = new Date(Date.UTC(+g('year'), +g('month') - 1, +g('day') + add, 18, 0)); // 10:00 PST = 18:00 UTC
    const off = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hour12: false }).format(d));
    if (off === 11) d.setUTCHours(17); // PDT: 10:00 = 17:00 UTC
    return d;
  }
  const fmtIn = (d, tz, o) => new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: TZ[tz] || TZ.PT }, o)).format(d);
  const callTime = (tz) => fmtIn(nextMondayCall(), tz, { hour: 'numeric', minute: '2-digit' }) + ' ' + (tz || 'PT');
  const isoDate = (d) => d.toISOString().slice(0, 10);
  const nextMondayDate = () => fmtIn(nextMondayCall(), 'PT', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/(\d+)\/(\d+)\/(\d+)/, '$3-$1-$2');
  const fmtDate = (s) => (s ? new Date(s.length === 10 ? s + 'T12:00:00' : s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
  const fmtDT = (s) => (s ? new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const toLocalInput = (s) => { if (!s) return ''; const d = new Date(s); const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };

  // ---------- data layer ----------
  function supabaseApi() {
    const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'implicit' } });
    const ok = (r) => { if (r.error) throw r.error; return r.data; };
    return {
      demo: false, sb,
      async session() { return ok(await sb.auth.getSession()).session; },
      async signIn(email, password) { return ok(await sb.auth.signInWithPassword({ email, password })); },
      async signOut() { await sb.auth.signOut(); },
      async reset(email) { return ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); },
      async setPassword(password) { return ok(await sb.auth.updateUser({ password })); },
      async candidates() { return ok(await sb.from('candidate_board').select('*').order('created_at', { ascending: false }).limit(1000)); },
      async onboarding() {
        const [s, c, d, v] = await Promise.all([
          sb.from('recruit_onboarding_summary').select('*').limit(5000),
          sb.from('recruit_onboarding_checklist').select('*').limit(5000),
          sb.from('recruit_dsi_onboarding').select('*').limit(5000),
          sb.from('recruit_dsi_providers').select('*').order('provider').limit(20000),
        ]);
        if (s.error) {
          const p = await sb.from('recruit_onboarding_progress').select('*').limit(5000);
          return { summary: p.data || [], checklist: [], dsi: d.data || [], providers: v.data || [] };
        }
        return { summary: s.data || [], checklist: c.data || [], dsi: d.data || [], providers: v.data || [] };
      },
      async saveChecklist(candidateId, patch) {
        const row = Object.assign({ candidate_id: candidateId }, patch);
        return ok(await sb.from('recruit_onboarding_checklist').upsert(row, { onConflict: 'candidate_id' }).select().single());
      },
      async profiles() { return ok(await sb.from('profiles').select('id, full_name, email, role, active').order('full_name')); },
      async update(id, patch) { return ok(await sb.from('candidates').update(patch).eq('id', id).select().single()); },
      async create(row) { return ok(await sb.from('candidates').insert(row).select().single()); },
      async remove(ids) { return ok(await sb.from('candidates').delete().in('id', ids).select('id')); },
      async notes(id) { return ok(await sb.from('candidate_notes').select('*').eq('candidate_id', id).order('created_at', { ascending: false })); },
      async addNote(id, body) { return ok(await sb.from('candidate_notes').insert({ candidate_id: id, body }).select().single()); },
      async handOff(id) { return ok(await sb.rpc('hand_off_to_onboarding', { p_candidate_id: id })); },
      async rephub(body) { const r = await sb.functions.invoke('rephub-invite', { body }); if (r.error) { let m = 'Request failed'; try { m = (await r.error.context.json()).message || m; } catch (_) {} throw new Error(m); } return r.data; },
      async admin(body) { const r = await sb.functions.invoke('admin-users', { body }); if (r.error) { let m = 'Request failed'; try { m = (await r.error.context.json()).message || m; } catch (_) {} throw new Error(m); } return r.data; },
      onAuth(cb) { sb.auth.onAuthStateChange((ev, s) => cb(ev, s)); },
    };
  }
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) || location.protocol === 'file:';
  const DEMO = local && /[?&]demo=1/.test(location.search) && window.VidrioMock;
  const api = DEMO ? window.VidrioMock.api() : (CFG.supabaseUrl && CFG.supabaseKey ? supabaseApi() : null);

  // ---------- state ----------
  const S = { user: null, role: '', name: '', rows: [], profiles: [], onb: { summary: {}, checklist: {}, dsi: {}, providers: {}, synced: null }, view: 'table', scope: 'all', f: { stage: '', market: '', source: '', monday: false, q: '', onb: '', bass: '' }, sel: new Set(), recovery: false };

  const ONB_STATUSES = [
    ['not_started', 'Not Started'],
    ['rephub_invited', 'Rep Hub Invited'],
    ['forms_submitted', 'Forms Submitted'],
    ['bg_drug_pending', 'BG / Drug Check'],
    ['awaiting_bass', 'Awaiting BASS Login'],
    ['bass_received', 'BASS Login Received'],
    ['ready_to_sell', 'Ready to Sell'],
    ['needs_attention', 'Needs Attention'],
  ];
  const BASS_STATUSES = [
    ['received', 'BASS: Received'],
    ['requested', 'BASS: Requested'],
    ['not_started', 'BASS: Not Started'],
  ];
  const BG_OPTS = [['not_started', 'Not Started'], ['pending', 'Pending / In Progress'], ['complete', 'Passed / Complete'], ['needs_attention', 'Needs Attention']];
  const CRED_OPTS = [['not_started', 'Not Requested'], ['requested', 'Requested'], ['received', 'Issued / Received']];
  const BASS_OPTS = [['not_started', 'Not Requested'], ['requested', 'Requested'], ['received', 'Login Received']];
  const BADGE_OPTS = [['not_started', 'Not Started'], ['generated', 'Generated'], ['sent_to_print', 'Sent to Print']];

  const onbLabel = (k) => (ONB_STATUSES.find((x) => x[0] === k) || [k, k])[1];
  const bassLabel = (k) => (BASS_STATUSES.find((x) => x[0] === k) || [k, k])[1];
  const sum = (id) => S.onb.summary[id] || null;
  const chk = (id) => S.onb.checklist[id] || null;
  const overallKey = (id) => { const s = sum(id); return (s && s.overall_status) || 'not_started'; };
  const bassKey = (id) => { const s = sum(id); return (s && s.bass_status) || 'not_started'; };

  function setOnb(o) {
    const idx = { summary: {}, checklist: {}, dsi: {}, providers: {}, synced: null };
    (o.summary || o.progress || []).forEach((x) => { idx.summary[x.candidate_id] = x; if (x.dsi_last_synced_at && (!idx.synced || x.dsi_last_synced_at > idx.synced)) idx.synced = x.dsi_last_synced_at; });
    (o.checklist || []).forEach((x) => { idx.checklist[x.candidate_id] = x; });
    (o.dsi || []).forEach((x) => { idx.dsi[x.candidate_id] = x; });
    (o.providers || []).forEach((x) => { (idx.providers[x.candidate_id] = idx.providers[x.candidate_id] || []).push(x); });
    S.onb = idx;
  }

  function onbBadge(id) {
    const k = overallKey(id);
    const cls = k === 'ready_to_sell' ? ' done'
      : k === 'bass_received' ? ' ok'
      : k === 'needs_attention' ? ' bad'
      : k === 'bg_drug_pending' || k === 'awaiting_bass' ? ' warn'
      : k === 'rephub_invited' || k === 'forms_submitted' ? ' info'
      : ' muted-b';
    return '<span class="badge' + cls + '" title="Onboarding status">' + esc(onbLabel(k)) + '</span>';
  }

  function bassBadge(id, showId) {
    const k = bassKey(id);
    const s = sum(id);
    const cls = k === 'received' ? ' ok' : k === 'requested' ? ' warn' : ' muted-b';
    const sid = s && s.bass_sales_id ? ' <span class="mono muted" title="Brightspeed Sales ID">' + esc(s.bass_sales_id) + '</span>' : '';
    return '<span class="badge' + cls + '" title="BASS (Brightspeed) login status">' + esc(bassLabel(k)) + '</span>' + (showId ? sid : '');
  }

  function onbBar(id) {
    const s = sum(id);
    const done = s && typeof s.overall_steps_done === 'number' ? s.overall_steps_done : 0;
    const total = (s && s.overall_steps_total) || 7;
    if (!done && overallKey(id) === 'not_started') return '';
    const pct = Math.round(100 * done / total);
    return '<div class="obar" title="' + esc(done + ' of ' + total + ' onboarding milestones complete') + '"><span style="width:' + pct + '%"></span></div><span class="muted obar-t">' + esc(done + '/' + total) + '</span>';
  }

  const stCls = (v) => { v = String(v || '').toLowerCase(); return /pass|approv|registered|received|waived|complete/.test(v) ? ' ok' : /fail|invalid|reject|terminat|attention/.test(v) ? ' bad' : v && v !== 'not_started' ? ' warn' : ''; };
  const yn = (b) => (b === true ? '<span class="badge ok">Yes</span>' : b === false ? '<span class="badge">No</span>' : '<span class="muted">—</span>');

  function checklistHtml(r) {
    const id = r.id;
    const s = sum(id) || {};
    const c = chk(id) || {};
    const d = S.onb.dsi[id];
    const rhDone = !!(s.rephub_invited_done || r.rephub_user_id || c.rephub_invited);
    const formsDone = !!(s.forms_submitted_done || c.rephub_forms_submitted);
    const bgVal = c.bg_drug_status && c.bg_drug_status !== 'not_started' ? c.bg_drug_status : (s.bg_drug_effective || 'not_started');
    const attVal = c.att_uid_status && c.att_uid_status !== 'not_started' ? c.att_uid_status : (s.att_uid_effective || 'not_started');
    const bassVal = c.bass_login_status && c.bass_login_status !== 'not_started' ? c.bass_login_status : (s.bass_status || 'not_started');
    const badgeVal = c.badges_status || s.badges_effective || 'not_started';
    const clearedDone = !!(c.cleared_to_sell || s.cleared_to_sell_done);

    return '<h4>Onboarding Progress</h4>' +
      '<div class="onb-head">' + onbBadge(id) + bassBadge(id, true) + onbBar(id) + '</div>' +
      '<div class="onb-list">' +
        '<div class="onb-step' + (rhDone ? ' is-done' : '') + '"><div class="onb-step-top"><label class="check"><input type="checkbox" id="chk_rephub_invited"' + (rhDone ? ' checked' : '') + '><span class="onb-num">1</span> Rep Hub invite sent</label>' +
          (r.rephub_username ? '<span class="badge ok">' + esc(r.rephub_username) + '</span>' : '') + '</div></div>' +

        '<div class="onb-step' + (formsDone ? ' is-done' : '') + '"><div class="onb-step-top"><label class="check"><input type="checkbox" id="chk_rephub_forms_submitted"' + (formsDone ? ' checked' : '') + '><span class="onb-num">2</span> Rep Hub onboarding forms submitted</label></div></div>' +

        '<div class="onb-step' + (bgVal === 'complete' ? ' is-done' : '') + '"><div class="onb-step-top"><span class="onb-step-title"><span class="onb-num">3</span> Background check &amp; drug test</span>' +
          '<select id="chk_bg_drug_status" aria-label="Background check and drug test status">' + kvOpts(BG_OPTS, bgVal) + '</select></div>' +
          (d ? '<div class="onb-step-sub">DSI Gem: BG ' + esc(d.bg_status || '—') + ' · Drug ' + esc(d.drug_status || '—') + '</div>' : '<div class="onb-step-sub">Protection Plus background check &amp; drug screen</div>') + '</div>' +

        '<div class="onb-step' + (attVal === 'received' ? ' is-done' : '') + '"><div class="onb-step-top"><span class="onb-step-title"><span class="onb-num">4</span> AT&amp;T UID</span></div>' +
          '<div class="onb-step-controls"><select id="chk_att_uid_status" aria-label="AT&T UID status">' + kvOpts(CRED_OPTS, attVal) + '</select>' +
          '<input type="text" id="chk_att_uid" placeholder="AT&amp;T UID (optional)" maxlength="60" value="' + esc(c.att_uid || s.att_uid || '') + '"></div></div>' +

        '<div class="onb-step bass-row' + (bassVal === 'received' ? ' is-done' : '') + '"><div class="onb-step-top"><span class="onb-step-title"><span class="onb-num">5</span> BASS / Brightspeed Login</span>' + bassBadge(id, false) + '</div>' +
          '<div class="onb-step-controls"><select id="chk_bass_login_status" aria-label="BASS login status">' + kvOpts(BASS_OPTS, bassVal) + '</select>' +
          '<input type="text" id="chk_bass_sales_id" placeholder="Brightspeed Sales ID (optional)" maxlength="60" value="' + esc(c.bass_sales_id || s.bass_sales_id || '') + '"></div>' +
          '<div class="onb-step-sub">Track whether they have received their BASS login credentials.</div></div>' +

        '<div class="onb-step' + (badgeVal === 'sent_to_print' ? ' is-done' : '') + '"><div class="onb-step-top"><span class="onb-step-title"><span class="onb-num">6</span> Sales Badges</span>' +
          '<select id="chk_badges_status" aria-label="Badges status">' + kvOpts(BADGE_OPTS, badgeVal) + '</select></div></div>' +

        '<div class="onb-step' + (clearedDone ? ' is-done' : '') + '"><div class="onb-step-top"><label class="check"><input type="checkbox" id="chk_cleared_to_sell"' + (clearedDone ? ' checked' : '') + '><span class="onb-num">7</span> Cleared to Sell</label></div></div>' +
      '</div>' +
      '<button type="button" class="btn sm" id="savechk">Save onboarding progress</button>' +
      (s.checklist_updated_at ? ' <span class="muted" style="font-size:12px">Updated ' + esc(fmtDT(s.checklist_updated_at)) + '</span>' : '');
  }

  function wireChecklist(o, r) {
    const box = $('#onbchk', o); if (!box) return;
    const btn = $('#savechk', o);
    btn && btn.addEventListener('click', async () => {
      btn.disabled = true; btn.textContent = 'Saving…';
      try {
        const patch = {
          rephub_invited: $('#chk_rephub_invited', o).checked,
          rephub_forms_submitted: $('#chk_rephub_forms_submitted', o).checked,
          bg_drug_status: $('#chk_bg_drug_status', o).value,
          att_uid_status: $('#chk_att_uid_status', o).value,
          att_uid: $('#chk_att_uid', o).value.trim() || null,
          bass_login_status: $('#chk_bass_login_status', o).value,
          bass_sales_id: $('#chk_bass_sales_id', o).value.trim() || null,
          badges_status: $('#chk_badges_status', o).value,
          cleared_to_sell: $('#chk_cleared_to_sell', o).checked,
        };
        await api.saveChecklist(r.id, patch);
        setOnb(await api.onboarding());
        box.innerHTML = checklistHtml(r);
        wireChecklist(o, r);
        render();
        toast('Onboarding progress saved');
      } catch (e) {
        toast(errMsg(e));
        btn.disabled = false; btn.textContent = 'Save onboarding progress';
      }
    });
  }

  function dsiHtml(id) {
    const d = S.onb.dsi[id];
    if (!d) return '<h4>DSI Gem sync</h4><p class="muted">No DSI Gem record matched yet.' + (S.onb.synced ? ' Last DSI Gem sync: ' + esc(fmtDT(S.onb.synced)) + '.' : '') + '</p>';
    const pv = S.onb.providers[id] || [];
    return '<h4>DSI Gem sync</h4>' +
      '<div class="grid2 dsi-bg"><div><label>Background check</label><div><span class="badge' + stCls(d.bg_status) + '">' + esc(d.bg_status || 'Not started') + '</span></div></div>' +
      '<div><label>Drug screen</label><div><span class="badge' + stCls(d.drug_status) + '">' + esc(d.drug_status || 'Not started') + '</span></div></div>' +
      '<div><label>Date sent</label><div>' + esc(d.bg_date_sent || '—') + '</div></div><div><label>Date completed</label><div>' + esc(d.bg_date_completed || '—') + '</div></div></div>' +
      (pv.length ? '<div class="tablewrap dsi-prov"><table><thead><tr><th>Provider</th><th>Stage</th><th>UID received</th><th>Compliance</th><th>UID requested</th></tr></thead><tbody>' +
        pv.map((x) => '<tr><td>' + esc(x.provider) + '</td><td><span class="badge' + stCls(x.stage) + '">' + esc(x.stage || '—') + '</span></td><td>' + yn(x.uid_received) + '</td><td>' + (x.compliance ? '<span class="badge' + stCls(x.compliance) + '">' + esc(x.compliance) + '</span>' : '<span class="muted">—</span>') + '</td><td>' + esc(x.uid_requested_date || '—') + '</td></tr>').join('') +
        '</tbody></table></div>' : '<p class="muted">No provider onboarding rows in DSI Gem yet.</p>') +
      '<p class="muted">DSI last synced ' + esc(fmtDT(d.last_synced_at)) + (d.dsi_modified ? ' · DSI record modified ' + esc(d.dsi_modified) : '') + (d.dsi_records_merged > 1 ? ' · ' + esc(d.dsi_records_merged) + ' DSI records merged' : '') + '</p>';
  }
  const isAdmin = () => S.role === 'admin';
  const profName = (id) => (S.profiles.find((p) => p.id === id) || {}).full_name || '';

  function render() {
    const root = $('#app');
    if (!api) { root.innerHTML = '<div class="login"><div class="card"><h1 class="brand">VIDRIO<small>RECRUITING</small></h1><p class="note">This site is not configured yet.</p></div></div>'; return; }
    if (!S.user || S.recovery) return renderLogin(root);
    renderApp(root);
  }

  function renderLogin(root, mode) {
    mode = S.recovery ? 'set' : mode || 'in';
    root.innerHTML = (DEMO ? '<div class="demo-banner">DEMO MODE — SYNTHETIC SAMPLE DATA</div>' : '') +
      '<div class="login"><form class="card" id="lf" autocomplete="on"><h1 class="brand">VIDRIO<small>RECRUITING CRM</small></h1>' +
      (mode === 'set' ? '<label for="pw1">New password</label><input id="pw1" type="password" minlength="10" required autocomplete="new-password"><label for="pw2">Confirm password</label><input id="pw2" type="password" minlength="10" required autocomplete="new-password"><button class="btn" type="submit">Save password</button>'
        : '<label for="em">Email</label><input id="em" type="email" required autocomplete="username" placeholder="you@vidriosales.com">' +
          (mode === 'in' ? '<label for="pw">Password</label><input id="pw" type="password" required autocomplete="current-password"><button class="btn" type="submit">Sign in</button><button class="linkbtn" type="button" id="forgot">Forgot your password?</button>'
            : '<button class="btn" type="submit">Email me a reset link</button><button class="linkbtn" type="button" id="back">Back to sign in</button>')) +
      '<p class="note">Invite-only. Logins are created by a Vidrio admin; there is no public sign-up.</p></form></div>';
    $('#forgot') && $('#forgot').addEventListener('click', () => renderLogin(root, 'reset'));
    $('#back') && $('#back').addEventListener('click', () => renderLogin(root, 'in'));
    $('#lf').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        if (mode === 'set') {
          if ($('#pw1').value !== $('#pw2').value) return toast('Passwords do not match');
          await api.setPassword($('#pw1').value); S.recovery = false; history.replaceState(null, '', location.pathname); toast('Password saved'); await boot();
        } else if (mode === 'reset') { await api.reset($('#em').value.trim()); toast('If that email has a login, a reset link is on its way.'); renderLogin(root, 'in'); }
        else { await api.signIn($('#em').value.trim(), $('#pw').value); await boot(); }
      } catch (err) { toast(mode === 'in' ? 'Email or password is incorrect' : errMsg(err)); }
    });
  }

  function filtered() {
    const f = S.f; const q = f.q.toLowerCase(); const mon = nextMondayDate();
    return S.rows.filter((r) => (S.scope === 'mine' ? r.assigned_recruiter === S.user.id : true)
      && (!f.stage || r.stage === f.stage) && (!f.market || r.target_market === f.market) && (!f.source || r.lead_source === f.source)
      && (!f.onb || overallKey(r.id) === f.onb) && (!f.bass || bassKey(r.id) === f.bass)
      && (!f.monday || r.next_call_date === mon || ((r.stage === 'Invited to Opportunity Call' || r.stage === 'Confirmed for Call') && (!r.next_call_date || r.next_call_date >= isoDate(new Date()))))
      && (!q || [r.full_name, r.phone, r.email, r.indeed_relay_email, r.location, r.target_market].some((v) => v && String(v).toLowerCase().includes(q))));
  }

  const contact = (r) => (r.phone ? '<a href="tel:' + esc(String(r.phone).replace(/[^\d+]/g, '')) + '">📞 ' + esc(r.phone) + '</a>' : '') +
    (r.email ? '<a href="mailto:' + esc(r.email) + '">✉️ ' + esc(r.email) + '</a>' : '') +
    (r.indeed_relay_email ? '<a href="mailto:' + esc(r.indeed_relay_email) + '" title="Indeed relay">↪ ' + esc(r.indeed_relay_email) + '</a>' : '');
  const stageSel = (r) => '<select class="stage" data-stage="' + esc(r.id) + '" aria-label="Move stage">' + opts(STAGES, r.stage) + '</select>';
  const callBadge = (r) => (r.call_attended ? '<span class="badge ok">attended</span>' : r.call_confirmed ? '<span class="badge ok">confirmed</span>' : r.stage === 'Invited to Opportunity Call' ? '<span class="badge warn">invited</span>' : '');

  function renderApp(root) {
    const rows = filtered();
    const markets = [...new Set(S.rows.map((r) => r.target_market).filter(Boolean))].sort();
    const call = nextMondayCall();
    root.innerHTML = (DEMO ? '<div class="demo-banner">DEMO MODE — SYNTHETIC SAMPLE DATA (not real candidates)</div>' : '') +
      '<header class="top"><h1 class="brand">VIDRIO<small>RECRUITING</small></h1><div class="who"><span>' + esc(S.name) + '</span><span class="email">' + esc(S.user.email) + '</span><span class="pill ' + (isAdmin() ? 'admin' : '') + '">' + esc(S.role || 'no role') + '</span><button class="btn ghost sm" id="out">Sign out</button></div></header><main>' +
      '<section class="callbar"><b>MONDAY OPPORTUNITY CALL</b><span>' + esc(fmtIn(call, 'PT', { weekday: 'short', month: 'short', day: 'numeric' })) + ' · 10:00 AM PT</span><span class="tzs">' +
      ['PT', 'MT', 'CT', 'ET'].map((t) => '<span>' + t + ' ' + esc(fmtIn(call, t, { hour: 'numeric', minute: '2-digit' })) + '</span>').join('') +
      '</span><a class="mono" href="' + esc(MEET) + '" target="_blank" rel="noopener">' + esc(MEET.replace('https://', '')) + '</a><button class="btn sm" id="copymeet">Copy link</button></section>' +
      (isAdmin() ? '<section class="admin-bar" id="adminbar"><span class="label">Admin</span><button class="btn sm danger" id="bulkdel"' + (S.sel.size ? '' : ' disabled') + '>Delete selected (' + S.sel.size + ')</button><button class="btn sm ghost" id="csv">Export full CSV</button><button class="btn sm ghost" id="invite">Invite user</button><button class="btn sm ghost" id="users">Team logins</button></section>' : '') +
      '<section class="toolbar"><div class="seg" role="tablist"><button data-view="table" class="' + (S.view === 'table' ? 'on' : '') + '">Table</button><button data-view="board" class="' + (S.view === 'board' ? 'on' : '') + '">Board</button></div>' +
      '<div class="seg"><button data-scope="mine" class="' + (S.scope === 'mine' ? 'on' : '') + '">My Recruits</button><button data-scope="all" class="' + (S.scope === 'all' ? 'on' : '') + '">All Recruits</button></div>' +
      '<input type="search" id="q" placeholder="Search name, phone, email, location" value="' + esc(S.f.q) + '">' +
      '<select id="fstage">' + opts(STAGES, S.f.stage, 'All stages') + '</select><select id="fmarket">' + opts(markets, S.f.market, 'All markets') + '</select><select id="fsource">' + opts(SOURCES, S.f.source, 'All sources') + '</select>' +
      '<select id="fonb" aria-label="Onboarding status">' + kvOpts(ONB_STATUSES, S.f.onb, 'All onboarding') + '</select>' +
      '<select id="fbass" aria-label="BASS login status">' + kvOpts(BASS_STATUSES, S.f.bass, 'All BASS') + '</select>' +
      '<label class="check"><input type="checkbox" id="fmon"' + (S.f.monday ? ' checked' : '') + '> Upcoming Monday call</label><button class="btn sm" id="add">+ Add candidate</button><span class="muted">' + rows.length + ' shown</span></section>' +
      (S.view === 'table' ? tableHtml(rows) : boardHtml(rows)) + '</main>';
    wire(root);
  }

  function tableHtml(rows) {
    if (!rows.length) return '<div class="tablewrap"><div class="empty">No candidates match these filters.</div></div>';
    return '<div class="tablewrap"><table><thead><tr>' + (isAdmin() ? '<th><input type="checkbox" id="selall" aria-label="Select all"></th>' : '') +
      '<th>Candidate</th><th>Contact</th><th>Stage</th><th>Onboarding</th><th>BASS Login</th><th>Monday call (their time)</th><th>Market</th><th>Source</th><th>Recruiter</th><th>Follow-up</th></tr></thead><tbody>' +
      rows.map((r) => '<tr>' + (isAdmin() ? '<td><input type="checkbox" data-sel="' + esc(r.id) + '"' + (S.sel.has(r.id) ? ' checked' : '') + '></td>' : '') +
        '<td><span class="name" data-open="' + esc(r.id) + '">' + esc(r.full_name) + '</span><div class="muted">' + esc(r.location || '') + (r.work_preference ? ' · ' + esc(r.work_preference) : '') + '</div></td>' +
        '<td class="contact">' + contact(r) + '</td><td>' + stageSel(r) + '</td>' +
        '<td>' + onbBadge(r.id) + '<div class="orow">' + onbBar(r.id) + '</div></td>' +
        '<td>' + bassBadge(r.id, true) + '</td>' +
        '<td><span class="mono">' + esc(callTime(r.timezone)) + '</span> ' + callBadge(r) + (r.next_call_date ? '<div class="muted">' + esc(fmtDate(r.next_call_date)) + '</div>' : '') + '</td>' +
        '<td>' + esc(r.target_market || '') + (r.target_start_date ? '<div class="muted">start ' + esc(fmtDate(r.target_start_date)) + '</div>' : '') + '</td><td>' + esc(r.lead_source || '') + '</td>' +
        '<td>' + esc(r.assigned_recruiter_name || profName(r.assigned_recruiter)) + '</td><td>' + esc(fmtDT(r.next_follow_up_at)) + '</td></tr>').join('') +
      '</tbody></table></div>';
  }

  function boardHtml(rows) {
    return '<div class="board">' + STAGES.map((s) => { const list = rows.filter((r) => r.stage === s);
      return '<div class="col"><h3><span>' + esc(s) + '</span><span class="mono muted">' + list.length + '</span></h3>' + list.map((r) =>
        '<div class="kcard"><div class="name" data-open="' + esc(r.id) + '">' + esc(r.full_name) + '</div><div class="meta">' + esc([r.location, r.target_market && '→ ' + r.target_market].filter(Boolean).join(' ')) + '</div>' +
        '<div class="meta mono">Mon call ' + esc(callTime(r.timezone)) + ' ' + callBadge(r) + '</div><div class="contact">' + contact(r) + '</div>' +
        '<div class="orow">' + onbBadge(r.id) + bassBadge(r.id, false) + '</div><div class="orow">' + onbBar(r.id) + '</div><div class="row">' + stageSel(r) + '<span class="muted">' + esc((r.assigned_recruiter_name || profName(r.assigned_recruiter) || '').split(' ')[0]) + '</span></div></div>').join('') + '</div>'; }).join('') + '</div>';
  }

  function wire(root) {
    $('#out').addEventListener('click', async () => { await api.signOut(); S.user = null; render(); });
    $('#copymeet').addEventListener('click', () => { navigator.clipboard && navigator.clipboard.writeText(MEET); toast('Meet link copied'); });
    root.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { S.view = b.dataset.view; render(); }));
    root.querySelectorAll('[data-scope]').forEach((b) => b.addEventListener('click', () => { S.scope = b.dataset.scope; render(); }));
    const q = $('#q'); q.addEventListener('input', () => { S.f.q = q.value; clearTimeout(wire._t); wire._t = setTimeout(() => { render(); const n = $('#q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); });
    $('#fstage').addEventListener('change', (e) => { S.f.stage = e.target.value; render(); });
    $('#fmarket').addEventListener('change', (e) => { S.f.market = e.target.value; render(); });
    $('#fsource').addEventListener('change', (e) => { S.f.source = e.target.value; render(); });
    $('#fmon').addEventListener('change', (e) => { S.f.monday = e.target.checked; render(); });
    $('#fonb') && $('#fonb').addEventListener('change', (e) => { S.f.onb = e.target.value; render(); });
    $('#fbass') && $('#fbass').addEventListener('change', (e) => { S.f.bass = e.target.value; render(); });
    $('#add').addEventListener('click', () => openDrawer(null));
    root.querySelectorAll('[data-open]').forEach((el) => el.addEventListener('click', () => openDrawer(el.dataset.open)));
    root.querySelectorAll('select[data-stage]').forEach((sel) => sel.addEventListener('change', () => moveStage(sel.dataset.stage, sel.value)));
    if (isAdmin()) {
      root.querySelectorAll('[data-sel]').forEach((c) => c.addEventListener('change', () => { c.checked ? S.sel.add(c.dataset.sel) : S.sel.delete(c.dataset.sel); render(); }));
      const all = $('#selall'); all && all.addEventListener('change', () => { filtered().forEach((r) => (all.checked ? S.sel.add(r.id) : S.sel.delete(r.id))); render(); });
      $('#bulkdel').addEventListener('click', bulkDelete); $('#csv').addEventListener('click', exportCsv);
      $('#invite').addEventListener('click', inviteModal); $('#users').addEventListener('click', usersModal);
    }
  }

  async function moveStage(id, stage) {
    const r = S.rows.find((x) => x.id === id);
    if (stage === 'Ready to Onboard') { if (!r.target_market || !r.target_start_date) { toast('Add a target market and start date first'); openDrawer(id, true); render(); return; } return handOff(id); }
    try { const u = await api.update(id, { stage, last_contact_at: new Date().toISOString() }); Object.assign(r, u); toast('Moved to ' + stage); } catch (e) { toast(errMsg(e)); }
    render();
  }

  async function handOff(id) {
    const r = S.rows.find((x) => x.id === id);
    if (!r.target_market || !r.target_start_date) { toast('Hand Off needs a target market and a target start date'); return false; }
    try { const u = await api.handOff(id); Object.assign(r, u, { notes_count: (r.notes_count || 0) + 1 }); toast('Handed off to onboarding'); render(); return true; } catch (e) { toast(errMsg(e)); return false; }
  }

  async function bulkDelete() {
    const ids = [...S.sel]; if (!ids.length) return;
    if (!confirm('Permanently delete ' + ids.length + ' candidate(s) and their notes?')) return;
    try { await api.remove(ids); S.rows = S.rows.filter((r) => !S.sel.has(r.id)); S.sel.clear(); toast('Deleted'); } catch (e) { toast(errMsg(e)); }
    render();
  }

  function exportCsv() {
    const cols = ['id', 'full_name', 'phone', 'email', 'indeed_relay_email', 'location', 'timezone', 'lead_source', 'job_posting', 'work_preference', 'target_market', 'how_heard', 'applied_date', 'stage', 'assigned_recruiter_name', 'next_call_date', 'call_confirmed', 'call_attended', 'last_contact_at', 'next_follow_up_at', 'target_start_date', 'ready_for_onboarding_at', 'onboarding_status', 'onboarding_progress', 'bass_login_status', 'bass_sales_id', 'att_uid', 'created_at', 'updated_at'];
    const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n]|^[=+\-@]/.test(s) ? '"' + s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"' : s; };
    const val = (r, c) => {
      const s = sum(r.id);
      if (c === 'onboarding_progress') return onbLabel(overallKey(r.id));
      if (c === 'bass_login_status') return bassLabel(bassKey(r.id));
      if (c === 'bass_sales_id') return (s && s.bass_sales_id) || '';
      if (c === 'att_uid') return (s && s.att_uid) || '';
      return r[c];
    };
    const csv = [cols.join(',')].concat(S.rows.map((r) => cols.map((c) => cell(val(r, c))).join(','))).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'vidrio-recruits-' + isoDate(new Date()) + '.csv'; a.click();
  }

  function modal(html) { const o = document.createElement('div'); o.className = 'overlay'; o.innerHTML = '<div class="modal">' + html + '</div>'; o.addEventListener('click', (e) => { if (e.target === o) o.remove(); }); document.body.appendChild(o); return o; }

  function inviteModal() {
    const o = modal('<h2 class="brand">Invite user</h2><form id="inv"><label>Full name</label><input name="full_name" required><label>Email</label><input name="email" type="email" required><label>Role</label><select name="role"><option value="recruiter">recruiter</option><option value="admin">admin</option></select>' +
      '<p class="note">Creates the login and gives you a one-time invite link to send them. They set their own password.</p><div class="actions"><button class="btn" type="submit">Create login</button><button class="btn ghost" type="button" id="x">Cancel</button></div><div id="invout"></div></form>');
    $('#x', o).addEventListener('click', () => o.remove());
    $('#inv', o).addEventListener('submit', async (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      try { const r = await api.admin({ action: 'invite', mode: 'link', email: fd.get('email'), full_name: fd.get('full_name'), role: fd.get('role') });
        $('#invout', o).innerHTML = '<p class="note">Login created for ' + esc(r.user.email) + '.' + (r.invite_link ? ' <button class="btn sm" type="button" id="cpy">Copy invite link</button>' : '') + '</p>';
        r.invite_link && $('#cpy', o).addEventListener('click', () => { navigator.clipboard.writeText(r.invite_link); toast('Invite link copied'); });
        S.profiles = await api.profiles();
      } catch (err) { toast(errMsg(err)); }
    });
  }

  async function usersModal() {
    const o = modal('<h2 class="brand">Team logins</h2><div id="ul" class="muted">Loading…</div><div class="actions"><button class="btn ghost" id="x">Close</button></div>');
    $('#x', o).addEventListener('click', () => o.remove());
    try { const r = await api.admin({ action: 'list' });
      $('#ul', o).innerHTML = '<ul class="notes">' + r.users.map((u) => '<li><b>' + esc(profName(u.id) || u.full_name || u.email) + '</b> <span class="pill">' + esc(u.role || 'no role') + '</span>' + (u.disabled ? ' <span class="badge warn">disabled</span>' : '') + '<div class="when">' + esc(u.email) + ' · last sign-in ' + esc(fmtDT(u.last_sign_in_at) || 'never') + '</div></li>').join('') + '</ul>';
    } catch (e) { $('#ul', o).textContent = errMsg(e); }
  }

  // ---------- Rep Hub invite (rephub-invite Edge Function; server checks admin or assigned recruiter) ----------
  const canInvite = (r) => isAdmin() || (r.assigned_recruiter && r.assigned_recruiter === S.user.id);
  function rephubHtml(r) {
    const allowed = canInvite(r);
    const who = allowed ? '' : '<p class="note">Only the assigned recruiter or an admin can send this invite.</p>';
    if (!r.rephub_user_id) {
      return '<h4>Rep Hub</h4><p class="muted">Creates their Rep Hub login (username first.last, temporary password) and emails them their sign-in details and the next step: finishing onboarding.</p>' +
        (r.email ? '' : '<p class="note">Add an email address and save before sending the invite.</p>') + who +
        '<button type="button" class="btn" id="rhinvite"' + (allowed && r.email ? '' : ' disabled') + '>Send Rep Hub invite</button>';
    }
    const sent = r.rephub_invite_sent_at || r.rephub_invited_at;
    return '<h4>Rep Hub</h4><p><span class="badge ok">Invite sent ' + esc(fmtDate(sent)) + '</span> ' +
      '<button type="button" class="btn sm ghost" id="rhresend"' + (allowed ? '' : ' disabled') + '>Resend email</button></p>' +
      '<div class="grid2"><div><label>Username</label><div class="mono">' + esc(r.rephub_username || '') + '</div></div><div><label>Rep Hub user ID</label><div class="mono">' + esc(r.rephub_user_id) + '</div></div></div>' +
      (r.rephub_onboarding_url ? '<p><a href="' + esc(r.rephub_onboarding_url) + '" target="_blank" rel="noopener">Open onboarding (admin) ↗</a></p>' : '') +
      '<p class="muted">First invited ' + esc(fmtDT(r.rephub_invited_at)) + (r.rephub_invite_sent_at && r.rephub_invite_sent_at !== r.rephub_invited_at ? ' · last email ' + esc(fmtDT(r.rephub_invite_sent_at)) : '') + '. Resend only re-sends the welcome email.</p>' + who;
  }
  function wireRephub(o, r) {
    const box = $('#rephub', o); if (!box) return;
    const go = async (action, btn) => {
      if (action === 'invite' && !confirm('Create a Rep Hub login for ' + r.full_name + ' and email their sign-in details to ' + r.email + '?')) return;
      if (action === 'resend' && !confirm('Re-send the Rep Hub welcome email to ' + r.email + '?')) return;
      btn.disabled = true; btn.textContent = action === 'invite' ? 'Sending…' : 'Re-sending…';
      try {
        const res = await api.rephub({ candidate_id: r.id, action });
        if (res.candidate) Object.assign(r, res.candidate);
        try { setOnb(await api.onboarding()); } catch (_) {}
        toast(res.test ? 'Test invite done (test address, nothing emailed)' : res.created ? 'Rep Hub account created and invite emailed' : res.email_sent ? 'Welcome email sent' : 'Linked to Rep Hub');
        box.innerHTML = rephubHtml(r); wireRephub(o, r);
        const cbox = $('#onbchk', o); if (cbox) { cbox.innerHTML = checklistHtml(r); wireChecklist(o, r); }
        render();
      } catch (e) { toast(errMsg(e)); box.innerHTML = rephubHtml(r); wireRephub(o, r); }
    };
    const i = $('#rhinvite', o); i && i.addEventListener('click', () => go('invite', i));
    const s = $('#rhresend', o); s && s.addEventListener('click', () => go('resend', s));
  }

  async function openDrawer(id, focusHandoff) {
    const r = id ? S.rows.find((x) => x.id === id) : { full_name: '', timezone: 'PT', stage: 'New / Uncontacted', onboarding_status: 'Not Started', call_confirmed: false, call_attended: false, assigned_recruiter: S.user.id, applied_date: isoDate(new Date()) };
    const recruiters = S.profiles.filter((p) => p.active !== false);
    const o = document.createElement('div'); o.className = 'overlay';
    const field = (k, label, type, extra) => '<div><label for="d_' + k + '">' + label + '</label><input id="d_' + k + '" name="' + k + '" type="' + (type || 'text') + '" value="' + esc(type === 'datetime-local' ? toLocalInput(r[k]) : r[k] || '') + '"' + (extra || '') + '></div>';
    o.innerHTML = '<aside class="drawer" role="dialog" aria-label="Candidate"><form id="df"><h2>' + esc(r.full_name || 'New candidate') + '</h2>' +
      (id ? '<div class="contact">' + contact(r) + '</div><p class="mono muted">Monday call for them: ' + esc(callTime(r.timezone)) + '</p>' : '') +
      (id ? '<div class="section" id="onbchk">' + checklistHtml(r) + '</div>' : '') +
      '<div class="section"><h4>Contact</h4><div class="grid2">' + field('full_name', 'Full name', 'text', ' required') + field('phone', 'Phone', 'tel') + field('email', 'Email', 'email') + field('indeed_relay_email', 'Indeed relay email', 'email') + field('location', 'Location (city, state)') +
      '<div><label for="d_tz">Time zone</label><select id="d_tz" name="timezone">' + opts(['PT', 'MT', 'CT', 'ET'], r.timezone) + '</select></div></div></div>' +
      '<div class="section"><h4>Application</h4><div class="grid2"><div><label>Lead source</label><select name="lead_source">' + opts(SOURCES, r.lead_source, '—') + '</select></div>' + field('job_posting', 'Job posting') +
      '<div><label>Work preference</label><select name="work_preference">' + opts(['Local', 'Travel'], r.work_preference, '—') + '</select></div>' + field('target_market', 'Target market') + field('how_heard', 'How they heard') + field('applied_date', 'Applied date', 'date') + '</div></div>' +
      '<div class="section"><h4>Pipeline</h4><div class="grid2"><div><label>Stage</label><select name="stage">' + opts(STAGES.filter((s) => s !== 'Ready to Onboard' || r.stage === s), r.stage) + '</select></div>' +
      '<div><label>Assigned recruiter</label><select name="assigned_recruiter"><option value="">—</option>' + recruiters.map((p) => '<option value="' + esc(p.id) + '"' + (p.id === r.assigned_recruiter ? ' selected' : '') + '>' + esc(p.full_name) + '</option>').join('') + '</select></div>' +
      field('next_call_date', 'Next call date', 'date') + field('target_start_date', 'Target start date', 'date') + field('last_contact_at', 'Last contact', 'datetime-local') + field('next_follow_up_at', 'Next follow-up', 'datetime-local') +
      '<label class="check"><input type="checkbox" name="call_confirmed"' + (r.call_confirmed ? ' checked' : '') + '> Call confirmed</label><label class="check"><input type="checkbox" name="call_attended"' + (r.call_attended ? ' checked' : '') + '> Call attended</label></div></div>' +
      '<div class="section"><h4>Onboarding handoff</h4><p>Admin status: ' + (isAdmin() ? '<select name="onboarding_status" class="inline">' + opts(ONB, r.onboarding_status) + '</select>' : '<span class="badge" title="Only an admin can change this">' + esc(r.onboarding_status) + ' 🔒</span>') +
      (r.ready_for_onboarding_at ? ' · ready since ' + esc(fmtDT(r.ready_for_onboarding_at)) : '') + '</p>' + (id ? '<button type="button" class="btn" id="handoff">Hand Off to Onboarding</button>' : '') + '</div>' +
      (id ? '<div class="section" id="rephub">' + rephubHtml(r) + '</div>' : '') +
      (id ? '<div class="section" id="dsionb">' + dsiHtml(id) + '</div>' : '') +
      '<div class="actions"><button class="btn" type="submit">' + (id ? 'Save changes' : 'Add candidate') + '</button><button class="btn ghost" type="button" id="close">Close</button></div></form>' +
      (id ? '<div class="section"><h4>Notes</h4><form id="nf"><textarea name="body" placeholder="Add a timestamped note…" required maxlength="5000"></textarea><button class="btn sm" type="submit">Add note</button></form><ul class="notes" id="notes"><li class="muted">Loading…</li></ul></div>' : '') + '</aside>';
    o.addEventListener('click', (e) => { if (e.target === o) o.remove(); });
    document.body.appendChild(o);
    $('#close', o).addEventListener('click', () => o.remove());
    const collect = () => { const fd = new FormData($('#df', o)); const p = {};
      ['full_name', 'phone', 'email', 'indeed_relay_email', 'location', 'timezone', 'lead_source', 'job_posting', 'work_preference', 'target_market', 'how_heard', 'applied_date', 'stage', 'assigned_recruiter', 'next_call_date', 'target_start_date'].forEach((k) => { const v = String(fd.get(k) || '').trim(); p[k] = v === '' ? null : v; });
      ['last_contact_at', 'next_follow_up_at'].forEach((k) => { const v = fd.get(k); p[k] = v ? new Date(v).toISOString() : null; });
      p.call_confirmed = fd.get('call_confirmed') === 'on'; p.call_attended = fd.get('call_attended') === 'on';
      if (isAdmin() && fd.get('onboarding_status')) p.onboarding_status = fd.get('onboarding_status');
      if (!p.timezone) p.timezone = 'PT'; if (!p.stage) p.stage = 'New / Uncontacted'; return p; };
    $('#df', o).addEventListener('submit', async (e) => { e.preventDefault();
      try { const p = collect();
        if (id) { const u = await api.update(id, p); Object.assign(r, u, { assigned_recruiter_name: profName(u.assigned_recruiter) }); toast('Saved'); }
        else { const c = await api.create(p); S.rows.unshift(Object.assign(c, { assigned_recruiter_name: profName(c.assigned_recruiter), notes_count: 0 })); toast('Candidate added'); }
        o.remove(); render(); } catch (err) { toast(errMsg(err)); } });
    if (!id) return;
    const ho = $('#handoff', o);
    ho.addEventListener('click', async () => { const p = collect();
      if (!p.target_market || !p.target_start_date) { toast('Fill in Target market and Target start date first'); ($('#d_target_market', o).value ? $('#d_target_start_date', o) : $('#d_target_market', o)).focus(); return; }
      // Save everything typed in the drawer (assigned recruiter, stage-independent fields), not just market + start date.
      const patch = Object.assign({}, p); if (!patch.assigned_recruiter && !isAdmin()) patch.assigned_recruiter = S.user.id; // recruiter handing off an unassigned recruit takes it
      if (!isAdmin()) delete patch.onboarding_status;
      try { const u = await api.update(id, patch); Object.assign(r, u, { assigned_recruiter_name: profName(u.assigned_recruiter) }); } catch (err) { return toast(errMsg(err)); }
      if (await handOff(id)) { o.remove(); try { S.rows = await api.candidates(); } catch (e) {} render(); openDrawer(id); } });
    wireChecklist(o, r);
    wireRephub(o, r);
    if (focusHandoff) ($('#d_target_market', o).value ? $('#d_target_start_date', o) : $('#d_target_market', o)).focus();
    const loadNotes = async () => { try { const n = await api.notes(id);
      $('#notes', o).innerHTML = n.length ? n.map((x) => '<li class="' + esc(x.kind) + '"><div class="when">' + esc(fmtDT(x.created_at)) + ' · ' + esc(x.author_name || '') + '</div>' + esc(x.body) + '</li>').join('') : '<li class="muted">No notes yet.</li>'; } catch (e) { $('#notes', o).textContent = errMsg(e); } };
    loadNotes();
    $('#nf', o).addEventListener('submit', async (e) => { e.preventDefault(); const t = e.target.body.value.trim(); if (!t) return;
      try { await api.addNote(id, t); e.target.reset(); r.notes_count = (r.notes_count || 0) + 1; r.last_contact_at = r.last_contact_at; loadNotes(); toast('Note added'); } catch (err) { toast(errMsg(err)); } });
  }

  async function boot() {
    const s = await api.session();
    S.user = s ? s.user : null;
    if (!S.user) return render();
    S.role = (S.user.app_metadata && S.user.app_metadata.role) || '';
    try { [S.rows, S.profiles] = await Promise.all([api.candidates(), api.profiles()]);
    try { setOnb(api.onboarding ? await api.onboarding() : {}); } catch (e) { setOnb({}); } } catch (e) { toast(errMsg(e)); }
    S.name = profName(S.user.id) || S.user.email;
    const p = new URLSearchParams(location.search); if (p.get('view') === 'board') S.view = 'board';
    render();
    if (DEMO && p.get('open')) { const mine = S.rows.filter((x) => isAdmin() || x.assigned_recruiter === S.user.id); const row = (p.get('open') === 'other' ? S.rows.find((x) => x.assigned_recruiter !== S.user.id) : mine[Number(p.get('open')) || 0]); if (row) { if (p.get('rh') === '1') await api.rephub({ candidate_id: row.id, action: 'invite' }).then((x) => Object.assign(row, x.candidate)).catch(() => {}); openDrawer(row.id); const d = document.querySelector('.drawer'); const s = document.querySelector('#rephub'); if (d && s) d.scrollTop = s.offsetTop - 80; } }
  }

  if (api && api.onAuth) api.onAuth((ev) => { if (ev === 'PASSWORD_RECOVERY') { S.recovery = true; render(); } });
  if (/type=(invite|recovery)/.test(location.hash)) S.recovery = true;
  window.VidrioCRM = { nextMondayCall, callTime, STAGES, ONB_STATUSES, BASS_STATUSES };
  // Re-load the list when the page comes back (phone browsers restore a stale page from memory, and new website applicants
  // or changes made elsewhere would otherwise be missing until a manual reload).
  async function refreshRows() {
    if (!api || DEMO || !S.user || S.recovery) return;
    try { const rows = await api.candidates(); S.rows = rows; try { setOnb(api.onboarding ? await api.onboarding() : {}); } catch (e) {} if (!document.querySelector('.overlay')) render(); } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshRows(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) refreshRows(); });
  window.addEventListener('focus', () => refreshRows());

  if (api) boot().catch(() => render()); else render();
})();

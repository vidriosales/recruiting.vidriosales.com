/* Demo data layer for local previews only (loaded on localhost/file with ?demo=1). Everything here is SYNTHETIC. */
(function () {
  'use strict';
  const NICK = 'demo-nick'; const LUKE = 'demo-luke';
  const profiles = [{ id: LUKE, full_name: 'Luke Day', email: 'luke@vidriosales.com', role: 'admin', active: true }, { id: NICK, full_name: 'Nick Secules', email: 'nick@vidriosales.com', role: 'recruiter', active: true }];
  const d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  const mon = (() => { const x = new Date(); x.setDate(x.getDate() + ((8 - x.getDay()) % 7 || 7)); return x.toISOString().slice(0, 10); })();
  let i = 0;
  const C = (full_name, stage, o) => Object.assign({ id: 'demo-' + (++i), full_name, stage, timezone: 'PT', onboarding_status: 'Not Started', call_confirmed: false, call_attended: false, assigned_recruiter: NICK, created_at: new Date(Date.now() - i * 36e5).toISOString(), notes_count: 1 }, o);
  const rows = [
    C('Avery Sample', 'New / Uncontacted', { phone: '(702) 555-0101', email: 'avery@recruit.sample', location: 'Henderson, NV', lead_source: 'Website (vidriosales.com/apply)', work_preference: 'Travel', applied_date: d(-1) }),
    C('Blake Sample', 'New / Uncontacted', { phone: '(414) 555-0102', email: 'blake@recruit.sample', indeed_relay_email: 'blake-relay@indeedemail.sample', location: 'Milwaukee, WI', timezone: 'CT', lead_source: 'Indeed - info@vidriofiber.com', assigned_recruiter: LUKE }),
    C('Casey Sample', 'Invited to Opportunity Call', { phone: '(303) 555-0103', email: 'casey@recruit.sample', location: 'Denver, CO', timezone: 'MT', lead_source: 'Indeed - luke@', next_call_date: mon, target_market: 'Berlin, WI' }),
    C('Drew Sample', 'Confirmed for Call', { phone: '(617) 555-0104', email: 'drew@recruit.sample', location: 'Boston, MA', timezone: 'ET', lead_source: 'Referral', next_call_date: mon, call_confirmed: true }),
    C('Emerson Sample', 'Attended Call / Follow-Up', { phone: '(602) 555-0105', email: 'emerson@recruit.sample', location: 'Phoenix, AZ', timezone: 'MT', lead_source: 'Direct', call_confirmed: true, call_attended: true, next_follow_up_at: new Date(Date.now() + 864e5).toISOString(), target_market: 'Hiawatha, KS' }),
    C('Finley Sample', 'No-Show / Reschedule', { phone: '(312) 555-0106', email: 'finley@recruit.sample', location: 'Chicago, IL', timezone: 'CT', lead_source: 'Indeed - luke@' }),
    C('Gray Sample', 'Ready to Onboard', { phone: '(775) 555-0107', email: 'gray@recruit.sample', location: 'Reno, NV', lead_source: 'Referral', target_market: 'Berlin, WI', target_start_date: d(10), ready_for_onboarding_at: new Date().toISOString(), call_confirmed: true, call_attended: true }),
    C('Harper Sample', 'Onboarding in Progress', { phone: '(214) 555-0108', email: 'harper@recruit.sample', location: 'Dallas, TX', timezone: 'CT', lead_source: 'Indeed - info@vidriofiber.com', target_market: 'Ripon, WI', target_start_date: d(4), onboarding_status: 'Packet Sent', rephub_user_id: 21, rephub_username: 'harper.sample' }),
    C('Indy Sample', 'Hired / Active Rep', { phone: '(509) 555-0109', email: 'indy@recruit.sample', location: 'Spokane, WA', lead_source: 'Website (vidriosales.com/apply)', target_market: 'Green Lake, WI', onboarding_status: 'Active', rephub_user_id: 22, rephub_username: 'indy.sample' }),
    C('Jordan Sample', 'Hold / Future Start', { phone: '(919) 555-0110', email: 'jordan@recruit.sample', location: 'Raleigh, NC', timezone: 'ET', lead_source: 'Direct', target_start_date: d(40) }),
    C('Kai Sample', 'Not a Fit / Archived', { phone: '(801) 555-0111', email: 'kai@recruit.sample', location: 'Provo, UT', timezone: 'MT', lead_source: 'Indeed - luke@' }),
  ];
  rows.forEach((r) => { r.assigned_recruiter_name = profiles.find((p) => p.id === r.assigned_recruiter).full_name; });
  const checklists = {
    'demo-8': { candidate_id: 'demo-8', rephub_invited: true, rephub_forms_submitted: true, bg_drug_status: 'complete', att_uid_status: 'requested', bass_login_status: 'requested', badges_status: 'generated', cleared_to_sell: false, updated_at: new Date().toISOString() },
    'demo-9': { candidate_id: 'demo-9', rephub_invited: true, rephub_forms_submitted: true, bg_drug_status: 'complete', att_uid_status: 'received', att_uid: 'ATT999', bass_login_status: 'received', bass_sales_id: 'BS-100', badges_status: 'sent_to_print', cleared_to_sell: true, updated_at: new Date().toISOString() },
  };
  function buildSummary(r) {
    const c = checklists[r.id] || {};
    const rh = !!(r.rephub_user_id || c.rephub_invited);
    const forms = !!c.rephub_forms_submitted;
    const bg = c.bg_drug_status || 'not_started';
    const att = c.att_uid_status || 'not_started';
    const bass = c.bass_login_status || 'not_started';
    const badges = c.badges_status || 'not_started';
    const cleared = !!(c.cleared_to_sell || r.stage === 'Hired / Active Rep' || r.onboarding_status === 'Active');
    const done = (rh ? 1 : 0) + (forms ? 1 : 0) + (bg === 'complete' ? 1 : 0) + (att === 'received' ? 1 : 0) + (bass === 'received' ? 1 : 0) + (badges === 'sent_to_print' ? 1 : 0) + (cleared ? 1 : 0);
    const status = cleared ? 'ready_to_sell' : bg === 'needs_attention' ? 'needs_attention' : bass === 'received' ? 'bass_received' : bass === 'requested' && bg === 'complete' ? 'awaiting_bass' : bg === 'pending' ? 'bg_drug_pending' : bass === 'requested' ? 'awaiting_bass' : forms ? 'forms_submitted' : rh ? 'rephub_invited' : 'not_started';
    return { candidate_id: r.id, has_dsi: false, rephub_invited_done: rh, forms_submitted_done: forms, bg_drug_effective: bg, att_uid_effective: att, att_uid: c.att_uid || null, bass_status: bass, bass_sales_id: c.bass_sales_id || null, badges_effective: badges, cleared_to_sell_done: cleared, overall_steps_done: done, overall_steps_total: 7, overall_status: status, checklist_updated_at: c.updated_at || null };
  }
  const notes = {};
  window.VidrioMock = { api() {
    const role = /[?&]as=admin/.test(location.search) ? 'admin' : 'recruiter';
    const me = role === 'admin' ? profiles[0] : profiles[1];
    let session = /[?&]login=1/.test(location.search) ? null : { user: { id: me.id, email: me.email, app_metadata: { role } } };
    const clone = (x) => JSON.parse(JSON.stringify(x));
    return { demo: true,
      async session() { return session; }, async signIn() { session = { user: { id: me.id, email: me.email, app_metadata: { role } } }; }, async signOut() { session = null; },
      async reset() {}, async setPassword() {},
      async candidates() { return clone(rows); }, async profiles() { return clone(profiles); },
      async onboarding() { return { summary: rows.map(buildSummary), checklist: Object.values(checklists), dsi: [], providers: [] }; },
      async saveChecklist(id, patch) { checklists[id] = Object.assign({ candidate_id: id }, checklists[id] || {}, patch, { updated_at: new Date().toISOString() }); return clone(checklists[id]); },
      async update(id, p) { const r = rows.find((x) => x.id === id); if (p.onboarding_status && p.onboarding_status !== r.onboarding_status && role !== 'admin') throw new Error('onboarding_status can only be changed by an admin'); Object.assign(r, p); return clone(r); },
      async create(p) { const r = C(p.full_name, p.stage, p); rows.unshift(r); return clone(r); },
      async remove(ids) { if (role !== 'admin') throw new Error('permission denied'); ids.forEach((id) => rows.splice(rows.findIndex((r) => r.id === id), 1)); return ids; },
      async notes(id) { return (notes[id] || []).concat([{ kind: 'system', author_name: 'Website', body: 'Applied through vidriosales.com/apply (demo).', created_at: new Date(Date.now() - 864e5).toISOString() }]); },
      async addNote(id, body) { (notes[id] = notes[id] || []).unshift({ kind: 'note', author_name: me.full_name, body, created_at: new Date().toISOString() }); },
      async handOff(id) { const r = rows.find((x) => x.id === id); Object.assign(r, { stage: 'Ready to Onboard', ready_for_onboarding_at: new Date().toISOString() }); (notes[id] = notes[id] || []).unshift({ kind: 'system', author_name: me.full_name, body: 'Handed off to onboarding by ' + me.full_name + '.', created_at: new Date().toISOString() }); return clone(r); },
      async rephub(b) { const r = rows.find((x) => x.id === b.candidate_id); if (role !== 'admin' && r.assigned_recruiter !== me.id) throw new Error('You can send a Rep Hub invite only to candidates assigned to you.'); const now = new Date().toISOString(); if (!r.rephub_user_id) Object.assign(r, { rephub_user_id: 99, rephub_username: r.full_name.toLowerCase().split(/\s+/).filter((x, i, a) => i === 0 || i === a.length - 1).join('.'), rephub_onboarding_url: 'https://vidriosales.com/wp-admin/tools.php?page=vrh-onboarding&rep=99', rephub_invited_at: now }); r.rephub_invite_sent_at = now; return { ok: true, created: b.action !== 'resend', email_sent: true, candidate: clone(r) }; },
      async admin(b) { if (b.action === 'list') return { users: profiles.map((p) => ({ id: p.id, email: p.email, role: p.role })) }; return { user: { email: b.email }, invite_link: 'https://example.test/demo-invite' }; },
    };
  } };
})();

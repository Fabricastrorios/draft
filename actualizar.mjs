// Actualiza las estadísticas de Mi Draft LAS con los datos públicos de OP.GG (servidor MCP oficial).
// Uso: node actualizar.mjs            -> renueva el Mi-Draft-LAS*.html que esté en esta carpeta
//      node actualizar.mjs datos.json -> guarda solo los datos
import { readFileSync, writeFileSync, readdirSync, renameSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const API = 'https://mcp-api.op.gg/mcp';
const POS = { top: 'Top', jungle: 'Jungla', mid: 'Mid', adc: 'ADC', support: 'Support' };
const TIERS = ['silver', 'gold', 'platinum', 'emerald'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => s.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toLowerCase();

// La respuesta llega como "Clase(valor,[Otra(...)])" con una cabecera que nombra los campos.
export function parse(text) {
  const fields = {}, at = text.indexOf('\n\n');
  for (const l of text.slice(0, at).split('\n')) { const m = l.match(/^class (\w+): (.*)$/); if (m) fields[m[1]] = m[2].split(','); }
  const s = text.slice(at + 2);
  let i = 0;
  const list = end => { const out = []; while (s[i] !== end) { out.push(value()); if (s[i] === ',') i++; else if (s[i] !== end) throw Error('Formato inesperado en ' + s.slice(i, i + 40)); } i++; return out; };
  function value() {
    if (s[i] === '[') { i++; return list(']'); }
    if (s[i] === '"') { let j = i + 1; while (s[j] !== '"') j += s[j] === '\\' ? 2 : 1; const v = JSON.parse(s.slice(i, j + 1)); i = j + 1; return v; }
    const m = /^[-\w.+]+/.exec(s.slice(i, i + 80));
    if (!m) throw Error('Formato inesperado en ' + s.slice(i, i + 40));
    i += m[0].length;
    if (s[i] === '(') { i++; const args = list(')'), names = fields[m[0]] || []; return Object.fromEntries(args.map((v, k) => [names[k] ?? k, v])); }
    return { None: null, null: null, True: true, true: true, False: false, false: false }[m[0]] ?? (Number.isNaN(Number(m[0])) ? null : Number(m[0]));
  }
  return value();
}
async function ask(name, args) {
  for (let t = 0; ; t++) {
    try {
      const r = await fetch(API, { method: 'POST', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { ...args, client_app: 'personal-draft-helper' } } }) });
      if (!r.ok) throw Error('HTTP ' + r.status);
      const j = await r.json();
      if (j.error || j.result?.isError) throw Error(JSON.stringify(j.error || j.result.content).slice(0, 200));
      const text = j.result.content[0].text;
      return text[0] === '{' ? JSON.parse(text) : parse(text);
    } catch (e) { if (t === 3) throw e; await sleep(1500 * 2 ** t); }
  }
}
const param = name => name.toUpperCase().replace(/['.’]/g, '').replace(/[^A-Z0-9]+/g, '_');
const best = x => (Array.isArray(x) ? x[0] : x) || null;

export async function download(log = () => {}) {
  const dd = async u => (await fetch('https://ddragon.leagueoflegends.com' + u)).json();
  const version = (await dd('/api/versions.json'))[0];
  const champs = Object.values((await dd(`/cdn/${version}/data/en_US/champion.json`)).data), ids = {};
  for (const c of champs) { ids[norm(c.name)] = c.id; ids[norm(c.id)] = c.id; }
  const id = n => ids[norm(n)] || ids[norm(n.split('&')[0])];
  const out = { v: 2, patch: '', updated: new Date().toISOString().slice(0, 10), source: 'OP.GG · Clasificatorias, todos los servidores y rangos', lanes: {}, vs: {}, sy: {}, dmg: {}, builds: {} };

  const meta = (await ask('lol_list_lane_meta_champions', { position: 'all', desired_output_fields: Object.keys(POS).map(p => `data.positions.${p}[].{champion,play,win,pick_rate,ban_rate,role_rate,tier}`) })).data.positions;
  const jobs = [];
  for (const [p, role] of Object.entries(POS)) {
    out.lanes[role] = {}; out.vs[role] = {};
    for (const c of meta[p]) {
      const k = id(c.champion);
      if (!k) { log('Campeón sin identificar: ' + c.champion); continue; }
      out.lanes[role][k] = [c.play, c.win, c.pick_rate, c.ban_rate, c.role_rate, c.tier];
      jobs.push({ k, role, p, param: param(c.champion) });
    }
  }
  const extra = { };
  const addPair = (store, a, b, n, w) => { if (!b || a === b || !(n > 0) || w > n) return; const key = a < b ? `${a}|${b}` : `${b}|${a}`; store[key] = [n, a < b ? w : n - w]; };
  // "play/win": en strong_counters ganan los míos; en weak_counters "win" también son victorias mías (my_win_rate = win/play).
  const counters = (store, j, d) => { for (const c of [...d.strong_counters || [], ...d.weak_counters || []]) addPair(store, j.k, id(c.champion_name), c.play, c.win); };
  const cf = ['strong', 'weak'].map(x => `data.${x}_counters[].{champion_name,play,win}`);
  const full = [...cf, 'data.damage_type', 'data.trends.win.version', 'data.core_items.{ids[],play,win}', 'data.boots.{ids[],play,win}', 'data.starter_items.{ids[],play,win}', 'data.runes.{primary_rune_ids[],secondary_rune_ids[],stat_mod_ids[],play,win}', 'data.skills.{order[],play,win}', 'data.skill_masteries.{ids[],play,win}', 'data.summoner_spells.{ids[],play,win}', ...['top', 'jungle', 'mid', 'adc', 'support'].map(p => `data.synergies.${p}[].{synergy_champion_name,play,win}`)];
  const versions = {}, tasks = [];
  for (const j of jobs) {
    tasks.push(async () => {
      const own = Object.keys(POS).filter(p => p !== j.p);
      const d = (await ask('lol_get_champion_analysis', { champion: j.param, position: j.p, game_mode: 'ranked', desired_output_fields: full.filter(f => !f.startsWith(`data.synergies.${j.p}[`)) })).data;
      const ver = best(d.trends?.win)?.version; if (ver) versions[ver] = (versions[ver] || 0) + 1;
      if (d.damage_type) out.dmg[j.k] = d.damage_type;
      counters(out.vs[j.role], j, d);
      for (const p of own) for (const s of d.synergies?.[p] || []) { const o = id(s.synergy_champion_name); if (o && s.play > 0) { const a = `${j.k}.${j.role}`, b = `${o}.${POS[p]}`; out.sy[a < b ? `${a}|${b}` : `${b}|${a}`] = [s.play, s.win]; } }
      const core = best(d.core_items), boots = best(d.boots), start = best(d.starter_items), r = best(d.runes), sk = best(d.skills), sm = best(d.skill_masteries), sp = best(d.summoner_spells);
      if (core?.ids?.length && r?.primary_rune_ids?.length) out.builds[`${j.k}|${j.role}`] = { core: [core.ids, core.play, core.win], boots: boots?.ids?.[0] || 0, start: start?.ids || [], main: r.primary_rune_ids, second: r.secondary_rune_ids, shards: r.stat_mod_ids, runes: [r.play, r.win], order: (sk?.order || []).slice(0, 3).join(' '), max: (sm?.ids || []).join(' > '), spells: sp?.ids || [] };
    });
    for (const tier of TIERS) tasks.push(async () => {
      const d = (await ask('lol_get_champion_analysis', { champion: j.param, position: j.p, game_mode: 'ranked', tier, desired_output_fields: cf })).data;
      counters((extra[tier] ??= {})[j.role] ??= {}, j, d || {});
    });
  }
  let n = 0, failed = 0;
  const total = tasks.length;
  await Promise.all(Array.from({ length: 8 }, async () => { while (tasks.length) { const t = tasks.shift(); try { await t(); } catch (e) { failed++; log('Aviso: ' + e.message.slice(0, 120)); } if (++n % 100 === 0) log(`${Math.round(n / total * 100)}%`); } }));
  if (failed > total * .05) throw Error(`Fallaron ${failed} de ${total} consultas; no se cambia nada.`);
  // Los pares que no salen en el total se completan sumando rangos.
  for (const role of Object.values(POS)) {
    const sum = {};
    for (const t of TIERS) for (const [k, [a, b]] of Object.entries(extra[t]?.[role] || {})) { const s = sum[k] ??= [0, 0]; s[0] += a; s[1] += b; }
    for (const k in sum) out.vs[role][k] ??= sum[k];
  }
  out.patch = Object.entries(versions).sort((a, b) => b[1] - a[1])[0]?.[0] || version.split('.').slice(0, 2).join('.');
  return out;
}
// Mejoras finales del objeto de support (Recompensa Mundial).
const QUEST = new Set([3869, 3870, 3871, 3876, 3877]);
// Runas, core, botas y objetos finales de cada campeón contra cada rival de línea frecuente.
// Son miles de consultas: se piden solo los enfrentamientos con muestra útil y no a diario.
export async function downloadGuides(D, log = () => {}, only = null) {
  const dd = async u => (await fetch('https://ddragon.leagueoflegends.com' + u)).json();
  const version = (await dd('/api/versions.json'))[0];
  const [champs, items] = (await Promise.all(['champion', 'item'].map(x => dd(`/cdn/${version}/data/en_US/${x}.json`)))).map(x => x.data);
  const meta = (await ask('lol_list_lane_meta_champions', { position: 'all', desired_output_fields: Object.keys(POS).map(p => `data.positions.${p}[].{champion,play}`) })).data.positions;
  const ids = {}, names = {};
  for (const c of Object.values(champs)) { ids[norm(c.name)] = c.id; ids[norm(c.id)] = c.id; }
  for (const p in POS) for (const c of meta[p]) { const k = ids[norm(c.champion)] || ids[norm(c.champion.split('&')[0])]; if (k) names[k] = param(c.champion); }
  const out = { v: 1, patch: D.patch, updated: new Date().toISOString().slice(0, 10), pages: [], cores: [], g: {}, items: {} };
  const index = (list, map, key) => map[key] ??= list.push(key) - 1, pageMap = {}, coreMap = {}, jobs = [], used = new Set();
  for (const [p, role] of Object.entries(POS)) {
    if (only && !only.includes(role)) continue;
    const lane = Object.entries(D.lanes[role]).filter(([k]) => names[k]).sort((a, b) => b[1][0] - a[1][0]), total = lane.reduce((t, x) => t + x[1][0], 0);
    out.g[role] = {};
    for (const [a, ra] of lane) lane.filter(([b]) => b !== a).forEach(([b, rb], i) => { if (i < 6 || ra[0] * rb[0] / total * 2 >= 2000) jobs.push({ p, role, a, b }); });
  }
  const total = jobs.length; let n = 0, failed = 0;
  const top = (list, k) => (list || []).filter(x => x.play > 0 && x.ids?.length).sort((x, y) => y.play - x.play).slice(0, k);
  log(`Enfrentamientos por consultar: ${total}`);
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (jobs.length) {
      const j = jobs.shift();
      try {
        const d = (await ask('lol_get_lane_matchup_guide', { position: j.p, my_champion: names[j.a], opponent_champion: names[j.b] })).data;
        // Misma página con distintos fragmentos: se suma y se guardan los fragmentos más usados.
        const pages = {};
        for (const x of d.rune_pages.flatMap(x => x.builds)) { if (x.primary_rune_ids.length !== 4 || x.secondary_rune_ids.length !== 2) continue; const k = x.primary_rune_ids + '/' + x.secondary_rune_ids, e = pages[k] ??= { play: 0, win: 0, most: 0 }; e.play += x.play; e.win += x.win; if (x.play > e.most) { e.most = x.play; e.shards = x.stat_mod_ids; } }
        const late = {};
        for (const x of (d.single_items || []).filter(x => x.depth === 4 || x.depth === 5).flatMap(x => x.items)) { const e = late[x.ids[0]] ??= { ids: x.ids, play: 0, win: 0 }; e.play += x.play; e.win += x.win; }
        const row = {
          r: Object.entries(pages).sort((x, y) => y[1].play - x[1].play).slice(0, 6).map(([k, x]) => [index(out.pages, pageMap, k + '/' + x.shards), x.play, x.win]),
          c: top(d.core_items, 8).filter(x => x.ids.length === 3).map(x => [index(out.cores, coreMap, String(x.ids)), x.play, x.win]),
          b: top(d.boots, 4).map(x => [x.ids[0], x.play, x.win]),
          l: top(Object.values(late), 10).map(x => [x.ids[0], x.play, x.win]),
        };
        if (j.role === 'Support') { const q = top((d.last_items || []).filter(x => QUEST.has(x.ids?.[0])), 5).map(x => [x.ids[0], x.play, x.win]); if (q.length) row.q = q; }
        if (row.r.length) (out.g[j.role][j.a] ??= {})[j.b] = row;
        for (const x of [...row.b, ...row.l]) used.add(x[0]);
      } catch (e) { failed++; if (failed < 6) log('Aviso: ' + e.message.slice(0, 120)); }
      if (++n % 500 === 0) log(`${Math.round(n / total * 100)}%`);
      if (failed > 200 && failed > n * .2) throw Error('Demasiados fallos al consultar enfrentamientos.');
    }
  }));
  if (failed > total * .05) throw Error(`Fallaron ${failed} de ${total} enfrentamientos.`);
  // Para qué sirve cada objeto, según la ficha oficial de Riot.
  for (const c of out.cores) for (const i of c.split(',')) used.add(Number(i));
  for (const i of used) {
    const x = items[i]; if (!x) continue;
    const text = x.description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), st = x.stats, f = [];
    if (st.FlatArmorMod >= 20) f.push('armor');
    if (st.FlatSpellBlockMod >= 20) f.push('mr');
    if (/% Wounds/.test(text)) f.push('heal');
    if (/\d+% Armor Penetration/.test(text)) f.push('apen');
    if (/\d+% Magic Penetration/.test(text)) f.push('mpen');
    if (/Tenacity/.test(text) || /Removes all crowd control/.test(text)) f.push('cc');
    if (/Shield Reaver/.test(text)) f.push('shield');
    if (/Stasis/.test(text)) f.push('stasis');
    if (x.tags.includes('Boots')) f.push('boots');
    out.items[i] = f;
  }
  return out;
}
export const validGuides = x => x?.v === 1 && x.pages.length > 100 && Object.values(POS).every(r => Object.keys(x.g[r] || {}).length > 20);
export const valid = x => x?.v === 2 && typeof x.patch === 'string' && Object.values(POS).every(r => Object.keys(x.lanes?.[r] || {}).length > 20 && Object.keys(x.vs?.[r] || {}).length > 20) && Object.keys(x.builds || {}).length > 100;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const dir = new URL('.', import.meta.url), arg = process.argv[2];
    const html = arg ? null : readdirSync(dir).filter(f => /^Mi-Draft-LAS.*\.html$/i.test(f)).sort((a, b) => b.localeCompare(a, 'es', { numeric: true }))[0];
    if (!arg && !html) throw Error('No encuentro el archivo Mi-Draft-LAS en esta carpeta.');
    console.log('Descargando el meta actual. Tarda un par de minutos…');
    const d = await download(x => console.log('  ' + x));
    if (!valid(d)) throw Error('Los datos llegaron incompletos; no se cambia nada.');
    const json = JSON.stringify(d).replace(/</g, '\\u003c');
    if (arg) writeFileSync(new URL(arg, dir), json);
    else {
      const s = readFileSync(new URL(html, dir), 'utf8'), re = /(<script id="datos" type="application\/json">)[\s\S]*?(<\/script>)/;
      if (!re.test(s)) throw Error('Este archivo es de una versión anterior a la 4.0.');
      writeFileSync(new URL(html + '.tmp', dir), s.replace(re, (_, a, b) => a + json + b)); renameSync(new URL(html + '.tmp', dir), new URL(html, dir));
    }
    console.log(`Listo. Parche ${d.patch}, datos del ${d.updated}. Enfrentamientos: ${Object.values(d.vs).reduce((n, x) => n + Object.keys(x).length, 0)}.` + (html ? `\nActualizado: ${html}. Envíalo a tu iPhone.` : ''));
  } catch (e) { console.error('No se pudo actualizar: ' + e.message); process.exitCode = 1; }
}

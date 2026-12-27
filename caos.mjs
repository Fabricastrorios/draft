// Descarga los datos de ARAM Caos y los deja cifrados en sitio/caos/datos.bin. Solo la app puede abrirlos.
// Uso: node caos.mjs              -> publica
//      node caos.mjs datos.json   -> guarda los datos sin cifrar (pruebas en el PC)
import { writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { publicEncrypt, createCipheriv, createPublicKey, randomBytes, constants } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parse } from './actualizar.mjs';

const PUBLICA = 'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAuXt1TfEivTwJeWalvYh1KVOyfewTsB1MnURKW2zc0rsrf/BJEyi0pWgS5W68b5zwFXHANoAF08cdRTzkf53Gc0NkyzPPOVVMHyDaID6xAqkxLDz8J5ag/tkK9xDuP/dZkb/AS3b9w4HzCGsKgGBC+XxSOe6UhSR2e9yD+lcY7wF7Kjl056PcwDq8/tLUSaTK4SikMfN36ojLQhuJu3ZfVxTjVLulb8VXxDOAgbpY6pJXhYllkmjMVlWfU3gTs6UuAfV6lvAuZ6/GsMPAZqpM4Z8K+tjjcUd8hIy3azPcPXYVaMW85HoFmPLUCxdUwtOpXrXR4JAx9rZeQPM2ou/WBdkrPNqI245Na0kiH7yavQNY2vLPqHfPEcWSIMwsmqSu98iesbNIWaCgjhozFkqdNGJ7+kpAbAftNcHgVosznQ/n8vJ0TNYM03/5+lEyYEXXaUguFhxLE/WMctanc9U37AeV2KwKnMxSC7r5NzYYOcQQdV1LaPvBxyfpvjz0jQznAgMBAAE=';
const API = 'https://mcp-api.op.gg/mcp', DD = 'https://ddragon.leagueoflegends.com', CD = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/es_mx/v1/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function json(url) {
  for (let t = 0; ; t++) try { const r = await fetch(url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw Error('HTTP ' + r.status); return await r.json(); } catch (e) { if (t === 3) throw e; await sleep(1500 * 2 ** t); }
}
async function ask(name, args) {
  for (let t = 0; ; t++) try {
    const r = await fetch(API, { method: 'POST', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { ...args, client_app: 'personal-draft-helper' } } }) });
    if (!r.ok) throw Error('HTTP ' + r.status);
    const j = await r.json();
    if (j.error || j.result?.isError) throw Error(JSON.stringify(j.error || j.result.content).slice(0, 200));
    const text = j.result.content[0].text;
    return (text[0] === '{' ? JSON.parse(text) : parse(text)).data;
  } catch (e) { if (t === 3) throw e; await sleep(1500 * 2 ** t); }
}
// Los números que cambian durante la partida llegan como "?": se muestran como "X".
export const clean = s => (s || '').replace(/<br\s*\/?>|<\/li>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/(^|[\s(+/-])\?(?=$|[\s%).,:;/-])/g, '$1X').replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim();
const list = x => (Array.isArray(x) ? x : [x]).filter(y => y?.ids?.length && y.play > 0);
const row = x => [x.ids[0], x.play, x.win];

export async function downloadCaos(log = () => {}) {
  const dd = (await json(DD + '/api/versions.json'))[0];
  const [champs, items, icons, sets] = await Promise.all([json(`${DD}/cdn/${dd}/data/es_MX/champion.json`), json(`${DD}/cdn/${dd}/data/es_MX/item.json`), json(CD + 'cherry-augments.json'), json(CD + 'augment-lists.json')]);
  const itemsEn = (await json(`${DD}/cdn/${dd}/data/en_US/item.json`)).data;
  const out = { v: 1, patch: '', updated: new Date().toISOString().slice(0, 10), dd, champs: {}, builds: {}, aug: {}, rated: {}, items: {} };
  const jobs = Object.values(champs.data), total = jobs.length, versions = {}, desc = {};
  let failed = 0;
  const one = async c => {
    const [a, x] = await Promise.all([
      ask('lol_list_aram_augments', { champion_id: +c.key, lang: 'es_MX', desired_output_fields: ['data.augments[].{id,desc,performance,popular,tier}'] }),
      ask('lol_get_champion_analysis', { champion: c.id === 'MonkeyKing' ? 'WUKONG' : c.id === 'Nunu' ? 'NUNU' : c.id === 'Renata' ? 'RENATA_GLASC' : names[c.key] , position: 'mid', game_mode: 'aram', desired_output_fields: ['data.damage_type', 'data.summary.average_stats.{play,win_rate,tier,rank}', 'data.trends.win.version', 'data.core_items.{ids[],play,win}', 'data.boots.{ids[],play,win}', 'data.starter_items.{ids[],play,win}', 'data.last_items[].{ids[],play,win}', 'data.fourth_items[].{ids[],play,win}', 'data.fifth_items[].{ids[],play,win}', 'data.skill_masteries.{ids[],play,win}', 'data.summoner_spells.{ids[],play,win}'] }),
    ]);
    const s = x.summary?.average_stats || {}, ver = [x.trends?.win].flat()[0]?.version;
    if (ver) versions[ver] = (versions[ver] || 0) + 1;
    if (!a.augments?.length || !(s.play > 0)) throw Error('sin datos de ' + c.id);
    out.champs[c.id] = { n: c.name, t: c.tags, dmg: x.damage_type || '', play: s.play, wr: s.win_rate, tier: s.tier, rank: s.rank };
    out.rated[c.id] = Object.fromEntries(a.augments.map(q => [q.id, [q.tier, q.performance, q.popular]]));
    for (const q of a.augments) if (q.desc) desc[q.id] ??= q.desc;
    out.builds[c.id] = { boots: list(x.boots).slice(0, 2).map(row), start: list(x.starter_items)[0]?.ids || [], core: list(x.last_items).map(row), exact: list(x.core_items)[0]?.ids || [], l4: list(x.fourth_items).map(row), l5: list(x.fifth_items).map(row), max: list(x.skill_masteries)[0]?.ids || [], spells: list(x.summoner_spells)[0]?.ids || [] };
  };
  // OP.GG nombra a los campeones por su nombre en inglés.
  const en = (await json(`${DD}/cdn/${dd}/data/en_US/champion.json`)).data, names = {};
  for (const c of Object.values(en)) names[c.key] = c.name.toUpperCase().replace(/['.’]/g, '').replace(/[^A-Z0-9]+/g, '_');
  await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) { const c = jobs.shift(); try { await one(c); } catch (e) { failed++; log(`Aviso (${c.id}): ${e.message.slice(0, 140)}`); } } }));
  if (failed > total * .05) throw Error(`Fallaron ${failed} de ${total} campeones.`);

  const active = new Set(sets.flatMap(l => l.augmentList.map(s => s.split('/').pop()))), seen = new Set(Object.values(out.rated).flatMap(x => Object.keys(x)).map(Number));
  for (const x of icons) if ((seen.has(x.id) || active.has(x.augmentNameId)) && x.nameTRA?.trim()) out.aug[x.id] = { n: x.nameTRA.trim(), d: clean(desc[x.id]), r: { kSilver: 1, kGold: 2, kPrismatic: 3 }[x.rarity] || 0, i: (x.augmentSmallIconPath || '').replace(/^\/lol-game-data\/assets\//i, '').toLowerCase() };
  // Arena y Caos comparten algunos aumentos con el mismo nombre: queda solo el de Caos.
  for (const i in out.aug) if (+i < 1000) { const o = Object.keys(out.aug).find(k => +k >= 1000 && out.aug[k].n === out.aug[i].n); if (o) { delete out.aug[i]; for (const r of Object.values(out.rated)) { if (r[i]) r[o] ??= r[i]; delete r[i]; } } }
  // Los objetos que se transforman (Manamune -> Muramana) se muestran como el que se compra.
  const base = i => items.data[i]?.specialRecipe || i, used = new Set();
  for (const b of Object.values(out.builds)) { for (const k of ['boots', 'core', 'l4', 'l5']) for (const x of b[k]) used.add(x[0] = base(x[0])); for (const k of ['start', 'exact']) b[k] = b[k].map(base); b.start.forEach(i => used.add(i)); }
  for (const [i, x] of Object.entries(items.data)) {
    if (!used.has(+i) && (!x.maps?.['12'] || !x.gold?.purchasable)) continue;
    const text = itemsEn[i].description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), st = x.stats, f = [];
    if (st.FlatArmorMod >= 20) f.push('armor');
    if (st.FlatSpellBlockMod >= 20) f.push('mr');
    if (/% Wounds/.test(text)) f.push('heal');
    if (/\d+% Armor Penetration/.test(text)) f.push('apen');
    if (/\d+% Magic Penetration/.test(text)) f.push('mpen');
    if (/Tenacity/.test(text) || /Removes all crowd control/.test(text)) f.push('cc');
    if (/Shield Reaver/.test(text)) f.push('shield');
    if (/Stasis/.test(text)) f.push('stasis');
    if (x.tags.includes('Boots')) f.push('boots');
    out.items[i] = { n: x.name.replace(/<[^>]*>/g, ''), f };
  }
  out.patch = Object.entries(versions).sort((a, b) => b[1] - a[1])[0]?.[0] || dd.split('.').slice(0, 2).join('.');
  return out;
}
export const validCaos = x => x?.v === 1 && typeof x.patch === 'string' && /^\d{4}-\d\d-\d\d$/.test(x.updated) && Object.keys(x.champs || {}).length > 150 && Object.keys(x.champs).every(c => x.rated[c] && x.builds[c]) && Object.keys(x.aug || {}).length > 150 && Object.keys(x.items || {}).length > 100;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const d = await downloadCaos(x => console.log(x));
  if (!validCaos(d)) throw Error('Los datos de Caos llegaron incompletos.');
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(d));
  else {
    const key = randomBytes(32), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
    const wrapped = publicEncrypt({ key: createPublicKey({ key: Buffer.from(PUBLICA, 'base64'), format: 'der', type: 'spki' }), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, key);
    mkdirSync(new URL('sitio/caos/', import.meta.url), { recursive: true });
    writeFileSync(new URL('sitio/caos/datos.bin', import.meta.url), Buffer.concat([wrapped, iv, c.update(gzipSync(JSON.stringify(d))), c.final(), c.getAuthTag()]));
  }
  console.log(`Caos listo: parche ${d.patch}, ${Object.keys(d.champs).length} campeones, ${Object.keys(d.aug).length} aumentos.`);
}

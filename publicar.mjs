// Descarga el meta y lo deja cifrado en sitio/datos.bin. Solo la app puede abrirlo.
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { publicEncrypt, createCipheriv, createPublicKey, randomBytes, constants } from 'node:crypto';
import { download, valid, downloadGuides, validGuides } from './actualizar.mjs';

const PUBLICA = 'MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAuXt1TfEivTwJeWalvYh1KVOyfewTsB1MnURKW2zc0rsrf/BJEyi0pWgS5W68b5zwFXHANoAF08cdRTzkf53Gc0NkyzPPOVVMHyDaID6xAqkxLDz8J5ag/tkK9xDuP/dZkb/AS3b9w4HzCGsKgGBC+XxSOe6UhSR2e9yD+lcY7wF7Kjl056PcwDq8/tLUSaTK4SikMfN36ojLQhuJu3ZfVxTjVLulb8VXxDOAgbpY6pJXhYllkmjMVlWfU3gTs6UuAfV6lvAuZ6/GsMPAZqpM4Z8K+tjjcUd8hIy3azPcPXYVaMW85HoFmPLUCxdUwtOpXrXR4JAx9rZeQPM2ou/WBdkrPNqI245Na0kiH7yavQNY2vLPqHfPEcWSIMwsmqSu98iesbNIWaCgjhozFkqdNGJ7+kpAbAftNcHgVosznQ/n8vJ0TNYM03/5+lEyYEXXaUguFhxLE/WMctanc9U37AeV2KwKnMxSC7r5NzYYOcQQdV1LaPvBxyfpvjz0jQznAgMBAAE=';
const here = f => new URL(f, import.meta.url);
const d = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : await download(x => console.log(x));
if (!valid(d)) throw Error('Los datos llegaron incompletos; se conserva la publicación anterior.');
function seal(file, data) {
  const key = randomBytes(32), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
  const wrapped = publicEncrypt({ key: createPublicKey({ key: Buffer.from(PUBLICA, 'base64'), format: 'der', type: 'spki' }), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, key);
  writeFileSync(here(file), Buffer.concat([wrapped, iv, c.update(gzipSync(JSON.stringify(data))), c.final(), c.getAuthTag()]));
}
seal('sitio/datos.bin', d);
writeFileSync(here('ultima-actualizacion.txt'), `Parche ${d.patch} - ${d.updated}\n`);
console.log(`Listo: parche ${d.patch}, datos del ${d.updated}`);

// Runas y objetos por enfrentamiento: con cada parche nuevo o cada 3 dias. Si falla, queda la version anterior.
const info = 'matchups-info.txt', [patch, date] = existsSync(here(info)) ? readFileSync(here(info), 'utf8').trim().split(' ') : [];
const old = !existsSync(here('sitio/matchups.bin')) || patch !== d.patch || Date.now() - Date.parse(date) > 2.5 * 864e5;
if (!old) console.log('Las builds por rival siguen vigentes.');
else try {
  const g = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : await downloadGuides(d, x => console.log(x));
  if (!validGuides(g)) throw Error('datos incompletos');
  seal('sitio/matchups.bin', g);
  writeFileSync(here(info), `${g.patch} ${g.updated}\n`);
  console.log(`Builds por rival renovadas: ${g.patch}`);
} catch (e) { console.log('::warning::No se renovaron las builds por rival: ' + e.message); }

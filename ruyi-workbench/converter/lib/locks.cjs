'use strict';
// Model keys and robot keys are locked to the Windows account that stored them, apart from the data's own key. On a new
// computer they do not open. The recovery package carries what is needed: then they are locked again to this account.
// Otherwise the model keys are set aside, because the program refuses to start with a key store that it cannot open. The
// robots are gone since 3.3 and nothing opens their file: it stays where it is.
const VAULT = 'credential-vault-v1.json', BOTS = 'external-bot-credentials.json', FOLDER = 'locked-from-backup';
const parse = text => { try { return JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { return null; } };
const vaultDomain = id => Buffer.from('ruyi.credential-vault.v1:' + id), botDomain = binding => Buffer.from('ruyi.external-bot-credentials.v1:' + JSON.stringify(binding));
// Only a definite "this account cannot open it" counts. A helper that does not run says nothing about the key.
const refused = error => error?.code === 'converter.key_locked';
async function opens(unprotect, cipher, domain) { try { (await unprotect(Buffer.from(cipher, 'base64'), domain)).fill(0); return true; } catch (error) { if (refused(error)) return false; return null; } }

// Returns { vault, bots }: null = nothing to do, a text = the file as it has to be written, false (only the vault) = set it aside.
async function look({ vault, bots, keys = [], extras = [], unprotect, protect }) {
  const out = { vault: null, bots: null }, box = parse(vault), robots = parse(bots);
  if (box?.instanceId && typeof box.protectedKey === 'string' && await opens(unprotect, box.protectedKey, vaultDomain(box.instanceId)) === false) {
    const known = keys.find(row => row.purpose === 'credential' && row.instanceId === box.instanceId); out.vault = false;
    if (known) try { out.vault = JSON.stringify({ ...box, protectedKey: (await protect(known.master, vaultDomain(box.instanceId))).toString('base64') }, null, 2); } catch { /* set aside */ }
  }
  const first = Array.isArray(robots?.records) ? robots.records.find(row => row?.present?.length && typeof row.cipher === 'string') : null;
  if (first && await opens(unprotect, first.cipher, botDomain(first.binding)) === false) {
    const spare = parse(extras.find(row => row.type === 'external-bot-credentials')?.data?.toString('utf8') || '');
    if (Array.isArray(spare?.records) && spare.records.length === robots.records.length) try {
      const records = []; for (const [n, row] of robots.records.entries()) {
        const mine = spare.records[n]; if (JSON.stringify(mine.binding) !== JSON.stringify(row.binding) || mine.revision !== row.revision || JSON.stringify(mine.present) !== JSON.stringify(row.present)) throw Error('other robots');
        const values = {}; for (const slot of Object.keys(mine.values)) values[slot] = mine.values[slot]; records.push({ ...row, cipher: row.present.length ? (await protect(Buffer.from(JSON.stringify(values)), botDomain(row.binding))).toString('base64') : '' });
      }
      out.bots = JSON.stringify({ ...robots, records });
    } catch { /* stays as it is */ }
  }
  return out;
}
// The files that go aside together with the key store: they are of no use without it.
const belongsToVault = rel => /^(?:credential-vault-v1\.json|credential-import-v1\.json|privacy-scopes\/.*|config\.json\..*)$/i.test(rel);
const forgetVault = bytes => { const value = parse(bytes.toString('utf8')); if (!value || typeof value !== 'object') return bytes; for (const key of ['credentialRefsV1', 'credentialWithheldRefsV1']) delete value[key]; return Buffer.from(JSON.stringify(value, null, 2)); };
module.exports = { look, belongsToVault, forgetVault, VAULT, BOTS, FOLDER };

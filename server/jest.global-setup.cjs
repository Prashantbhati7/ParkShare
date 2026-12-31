const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

module.exports = async () => {
  const keysDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parkshare-test-keys-'));
  const privateKeyPath = path.join(keysDir, 'jwt.pem');
  const publicKeyPath = path.join(keysDir, 'jwt.pub');

  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  fs.writeFileSync(privateKeyPath, privateKey, { mode: 0o600 });
  fs.writeFileSync(publicKeyPath, publicKey, { mode: 0o644 });

  process.env.PARKSHARE_TEST_KEYS_DIR = keysDir;
  process.env.PARKSHARE_TEST_JWT_PRIVATE_KEY_PATH = privateKeyPath;
  process.env.PARKSHARE_TEST_JWT_PUBLIC_KEY_PATH = publicKeyPath;
};

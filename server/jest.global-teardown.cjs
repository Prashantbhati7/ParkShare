const fs = require('node:fs');

module.exports = async () => {
  const keysDir = process.env.PARKSHARE_TEST_KEYS_DIR;
  if (keysDir) {
    fs.rmSync(keysDir, { recursive: true, force: true });
  }
};

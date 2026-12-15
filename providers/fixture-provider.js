// Replays recorded model outputs instead of calling a model.
// Lets the checks run in CI with no API key, and lets us keep known-bad
// outputs around to prove each check still catches what it should.
//
// Which file is replayed:
//   vars.fixture  -> fixtures/<fixture>.json or .txt
//   otherwise     -> fixtures/good/<story_id>.json

const fs = require('fs');
const path = require('path');

class FixtureProvider {
  constructor(options = {}) {
    this.providerId = options.id || 'recorded-outputs';
    this.dir = (options.config && options.config.dir) || 'fixtures';
  }

  id() {
    return this.providerId;
  }

  async callApi(_prompt, context) {
    const vars = (context && context.vars) || {};
    const name = vars.fixture || (vars.story_id ? `good/${vars.story_id}` : null);
    if (!name) return { error: 'Test has neither "fixture" nor "story_id" set' };

    for (const ext of ['.json', '.txt']) {
      const file = path.resolve(process.cwd(), this.dir, `${name}${ext}`);
      if (fs.existsSync(file)) return { output: fs.readFileSync(file, 'utf8') };
    }
    return { error: `No recorded output for "${name}" in ${this.dir}/` };
  }
}

module.exports = FixtureProvider;

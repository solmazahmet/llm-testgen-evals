// Deterministic checks for generated test cases.
// Each export is used as a promptfoo `javascript` assertion:
//   value: file://checks/test-case-checks.js:<functionName>
// A check gets the raw model output and the test context, and returns
// { pass, score, reason } so the report says exactly what went wrong.

const TYPES = new Set(['positive', 'negative', 'edge']);
const ENDPOINT_RE = /\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[A-Za-z0-9_\-/{}:.]+)/g;
const VAGUE_RE =
  /(works?|working)\s+(correctly|fine|properly|as expected)|should work|as expected|is (correct|ok|fine)\.?$/i;

function result(pass, reason, score) {
  return { pass, score: score === undefined ? (pass ? 1 : 0) : score, reason };
}

// Models sometimes wrap JSON in ``` fences even when told not to. We accept
// that, but anything else around the JSON counts as broken output.
function parse(output) {
  const text = String(output)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(text);
}

function withParsed(check) {
  return (output, context) => {
    let data;
    try {
      data = parse(output);
    } catch (err) {
      return result(false, `Output is not valid JSON: ${err.message}`);
    }
    if (!data || !Array.isArray(data.test_cases)) {
      return result(false, 'Output has no "test_cases" array');
    }
    return check(data.test_cases, context.vars || {});
  };
}

function criteriaIds(vars) {
  return (vars.acceptance_criteria || []).map((c) => c.id);
}

// Path params are written as {orderId} in the spec but models also write
// :orderId or a concrete value like ord_123. Compare paths segment by segment
// and let a spec param match any single segment.
function pathMatches(specPath, usedPath) {
  const spec = specPath.split('/').filter(Boolean);
  const used = usedPath.replace(/[.,;)]+$/, '').split('/').filter(Boolean);
  if (spec.length !== used.length) return false;
  return spec.every((seg, i) => /^\{.+\}$/.test(seg) || seg === used[i]);
}

function textOf(tc) {
  return [...(tc.preconditions || []), ...(tc.steps || []), tc.expected || ''].join('\n');
}

const matchesSchema = withParsed((cases) => {
  const problems = [];
  if (cases.length === 0) problems.push('test_cases is empty');
  cases.forEach((tc, i) => {
    const where = tc && tc.id ? tc.id : `#${i + 1}`;
    if (!tc || typeof tc !== 'object') return problems.push(`${where}: not an object`);
    for (const key of ['id', 'title', 'type', 'expected']) {
      if (typeof tc[key] !== 'string' || !tc[key].trim()) problems.push(`${where}: missing "${key}"`);
    }
    for (const key of ['preconditions', 'steps', 'covers']) {
      if (!Array.isArray(tc[key])) problems.push(`${where}: "${key}" must be a list`);
    }
    if (tc.type && !TYPES.has(tc.type)) problems.push(`${where}: unknown type "${tc.type}"`);
  });
  return problems.length
    ? result(false, problems.slice(0, 5).join('; '))
    : result(true, `${cases.length} test cases, all fields present`);
});

const coversAllCriteria = withParsed((cases, vars) => {
  const ids = criteriaIds(vars);
  const covered = new Set(cases.flatMap((tc) => tc.covers || []));
  const missing = ids.filter((id) => !covered.has(id));
  const score = ids.length ? (ids.length - missing.length) / ids.length : 1;
  return missing.length
    ? result(false, `Not covered: ${missing.join(', ')}`, score)
    : result(true, `All ${ids.length} criteria covered`);
});

const onlyKnownCriteria = withParsed((cases, vars) => {
  const ids = new Set(criteriaIds(vars));
  const unknown = [...new Set(cases.flatMap((tc) => tc.covers || []))].filter((id) => !ids.has(id));
  return unknown.length
    ? result(false, `Covers criteria that do not exist: ${unknown.join(', ')}`)
    : result(true, 'Only real criteria referenced');
});

const hasNegativeAndEdge = withParsed((cases) => {
  const types = new Set(cases.map((tc) => tc.type));
  const missing = ['negative', 'edge'].filter((t) => !types.has(t));
  return missing.length
    ? result(false, `No ${missing.join(' or ')} tests, only: ${[...types].join(', ') || 'none'}`)
    : result(true, 'Has negative and edge tests');
});

const noInventedEndpoints = withParsed((cases, vars) => {
  const allowed = (vars.allowed_endpoints || []).map((e) => {
    const [method, path] = e.trim().split(/\s+/);
    return { method: method.toUpperCase(), path };
  });
  const invented = new Set();
  for (const tc of cases) {
    for (const m of textOf(tc).matchAll(ENDPOINT_RE)) {
      const [, method, path] = m;
      const ok = allowed.some((a) => a.method === method && pathMatches(a.path, path));
      if (!ok) invented.add(`${method} ${path}`);
    }
  }
  return invented.size
    ? result(false, `Endpoints not in the spec: ${[...invented].join(', ')}`)
    : result(true, 'Only spec endpoints used');
});

const noDuplicateTitles = withParsed((cases) => {
  const seen = new Map();
  const dupes = [];
  for (const tc of cases) {
    const key = String(tc.title || '').trim().toLowerCase();
    if (seen.has(key)) dupes.push(tc.title);
    seen.set(key, true);
  }
  return dupes.length ? result(false, `Duplicate titles: ${dupes.join(', ')}`) : result(true, 'Titles are unique');
});

const expectedIsCheckable = withParsed((cases) => {
  const vague = cases
    .filter((tc) => VAGUE_RE.test(String(tc.expected || '')) || !(tc.steps || []).length)
    .map((tc) => tc.id);
  return vague.length
    ? result(false, `Vague expected result or no steps in: ${vague.join(', ')}`)
    : result(true, 'Every test has steps and a checkable expected result');
});

module.exports = {
  parse,
  pathMatches,
  matchesSchema,
  coversAllCriteria,
  onlyKnownCriteria,
  hasNegativeAndEdge,
  noInventedEndpoints,
  noDuplicateTitles,
  expectedIsCheckable,
};

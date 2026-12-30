// B7-d: the deploy job of .github/workflows/ci.yml may run only for release tags. No dependencies: node --test.
// A line-based reader is enough for this file shape (2-space jobs, 4-space keys). Variants that weaken the gate must fail.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CI_PATH = join(dirname(fileURLToPath(import.meta.url)), '../../.github/workflows/ci.yml');
const source = readFileSync(CI_PATH, 'utf8');

// The single deploy target (B9 design, admin notice A-18). Change it only together with the platform admin.
const DEPLOY_USES = 'cheolho37773/infra/.github/workflows/deploy-mono.yml@ce65ecf3f1536e7e346e8484febb9d646369cf7d';
const DEPLOY_WITH = {
  service: 'space-hub-demo',
  'image-name': 'space-hub',
  'backend-dockerfile': 'backend/Dockerfile',
  'frontend-dockerfile': 'frontend/Dockerfile'
};

const stripComment = line => line.replace(/(^|\s)#.*$/, '');
const indentOf = line => line.length - line.trimStart().length;

export function readWorkflow(text) {
  const lines = text.split('\n').map(stripComment);
  const start = lines.findIndex(line => /^jobs:\s*$/.test(line));
  assert.ok(start >= 0, 'jobs: block missing');
  const header = lines.slice(0, start);
  const jobs = {};
  let current = null;
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) continue;
    if (indentOf(line) === 0) break;
    const match = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (match) { current = match[1]; jobs[current] = []; continue; }
    if (current) jobs[current].push(line);
  }
  return { header, jobs };
}

function jobKey(lines, key) {
  const line = lines.find(item => new RegExp(`^ {4}${key}:`).test(item));
  return line ? line.replace(new RegExp(`^ {4}${key}:\\s*`), '').trim() : undefined;
}

function jobNeeds(lines) {
  const inline = jobKey(lines, 'needs');
  if (inline === undefined) return [];
  if (inline.startsWith('[')) return inline.slice(1, inline.lastIndexOf(']')).split(',').map(item => item.trim()).filter(Boolean);
  if (inline) return [inline.replace(/['"]/g, '')];
  const at = lines.findIndex(item => /^ {4}needs:\s*$/.test(item));
  const out = [];
  for (const line of lines.slice(at + 1)) {
    const item = /^ {6}- (\S+)/.exec(line);
    if (!item) break;
    out.push(item[1]);
  }
  return out;
}

function jobPermissions(lines) {
  const at = lines.findIndex(item => /^ {4}permissions:/.test(item));
  if (at < 0) return {};
  const inline = lines[at].replace(/^ {4}permissions:\s*/, '').trim();
  if (inline) return { '*': inline };
  const out = {};
  for (const line of lines.slice(at + 1)) {
    const item = /^ {6}([a-z-]+):\s*(\S+)/.exec(line);
    if (!item) break;
    out[item[1]] = item[2];
  }
  return out;
}

function jobInputs(lines) {
  const at = lines.findIndex(item => /^ {4}with:\s*$/.test(item));
  if (at < 0) return {};

  const out = {};
  for (const line of lines.slice(at + 1)) {
    const item = /^ {6}([a-z-]+):\s*(.*?)\s*$/.exec(line);
    if (!item) break;
    out[item[1]] = item[2];
  }
  return out;
}

// Tiny evaluator for the expression subset used by `if:` (==, !=, &&, ||, !, parentheses, startsWith, string literals, github.*).
export function evaluate(expression, context) {
  const tokens = [];
  const pattern = /\s*(==|!=|&&|\|\||!|\(|\)|,|'(?:[^']|'')*'|[A-Za-z_][A-Za-z0-9_.]*)/y;
  let index = 0;
  const text = expression.replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  while (index < text.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(text);
    if (!match) { if (!text.slice(index).trim()) break; throw new Error(`UNSUPPORTED_EXPRESSION ${text.slice(index)}`); }
    tokens.push(match[1]);
    index = pattern.lastIndex;
  }
  let position = 0;
  const peek = () => tokens[position];
  const take = () => tokens[position++];
  const truthy = value => !(value === '' || value === false || value == null || value === 0);
  const primary = () => {
    const token = take();
    if (token === '(') { const value = or(); assert.equal(take(), ')'); return value; }
    if (token === '!') return !truthy(primary());
    if (token?.startsWith("'")) return token.slice(1, -1).replace(/''/g, "'");
    if (token === 'startsWith') {
      assert.equal(take(), '(');
      const subject = or(); assert.equal(take(), ',');
      const prefix = or(); assert.equal(take(), ')');
      return String(subject).toLowerCase().startsWith(String(prefix).toLowerCase());
    }
    if (token === 'true') return true;
    if (token === 'false') return false;
    if (token?.startsWith('github.')) return context[token.slice(7)] ?? '';
    throw new Error(`UNSUPPORTED_TOKEN ${token}`);
  };
  const equality = () => {
    let value = primary();
    while (peek() === '==' || peek() === '!=') {
      const operator = take(); const right = primary();
      const same = String(value).toLowerCase() === String(right).toLowerCase();
      value = operator === '==' ? same : !same;
    }
    return value;
  };
  const and = () => { let value = equality(); while (peek() === '&&') { take(); const right = equality(); value = truthy(value) ? right : value; } return value; };
  const or = () => { let value = and(); while (peek() === '||') { take(); const right = and(); value = truthy(value) ? value : right; } return value; };
  const result = or();
  assert.equal(position, tokens.length, 'TRAILING_TOKENS');
  return truthy(result);
}

const EVENTS = [
  ['pull request into dev', { event_name: 'pull_request', ref: 'refs/pull/125/merge' }, false],
  ['pull request into main', { event_name: 'pull_request', ref: 'refs/pull/126/merge' }, false],
  ['push to dev', { event_name: 'push', ref: 'refs/heads/dev' }, false],
  ['push to main', { event_name: 'push', ref: 'refs/heads/main' }, false],
  ['branch named like a tag (v1.0.0)', { event_name: 'push', ref: 'refs/heads/v1.0.0' }, false],
  ['push of a non-release tag', { event_name: 'push', ref: 'refs/tags/release-1' }, false],
  ['manual dispatch on a tag ref', { event_name: 'workflow_dispatch', ref: 'refs/tags/v1.2.3' }, false],
  ['release tag push v0.1.0', { event_name: 'push', ref: 'refs/tags/v0.1.0' }, true],
  ['release tag push v12.3.45', { event_name: 'push', ref: 'refs/tags/v12.3.45' }, true]
];

export function inspect(text) {
  const problems = [];
  const { header, jobs } = readWorkflow(text);
  const names = Object.keys(jobs);
  const deploy = jobs.deploy;
  if (!deploy) return ['DEPLOY_JOB_MISSING'];

  const condition = jobKey(deploy, 'if');
  if (!condition) problems.push('DEPLOY_IF_MISSING');
  else {
    for (const [label, context, expected] of EVENTS) {
      let actual;
      try { actual = evaluate(condition, context); } catch (error) { problems.push(`DEPLOY_IF_UNREADABLE ${error.message}`); break; }
      if (actual !== expected) problems.push(`DEPLOY_IF_${expected ? 'BLOCKS_RELEASE' : 'RUNS'}: ${label}`);
    }
  }

  const needs = jobNeeds(deploy);
  const required = names.filter(name => name !== 'deploy');
  if (required.length < 2) problems.push('NEEDS_TOO_FEW_JOBS_TO_CHECK');
  for (const name of required) if (!needs.includes(name)) problems.push(`NEEDS_MISSING: ${name}`);

  const uses = jobKey(deploy, 'uses') ?? '';
  if (!/@[0-9a-f]{40}$/.test(uses)) problems.push('DEPLOY_USES_NOT_SHA_PINNED');
  if (uses !== DEPLOY_USES) problems.push(`DEPLOY_USES_UNEXPECTED: ${uses}`);

  const inputs = jobInputs(deploy);
  for (const key of new Set([...Object.keys(DEPLOY_WITH), ...Object.keys(inputs)])) {
    if (inputs[key] !== DEPLOY_WITH[key]) problems.push(`DEPLOY_INPUT_UNEXPECTED: ${key}=${inputs[key]}`);
  }

  // A job that calls a reusable workflow could deploy somewhere else, whatever its name is.
  for (const name of required) {
    if (jobKey(jobs[name], 'uses') !== undefined) problems.push(`SECOND_WORKFLOW_CALL: ${name}`);
  }

  for (const name of names) {
    for (const line of jobs[name]) {
      const used = /^\s*(?:- )?uses:\s*(\S+)/.exec(line);
      if (used && name !== 'verify' && !/@[0-9a-f]{40}$/.test(used[1]) && !used[1].startsWith('./')) problems.push(`UNPINNED_ACTION in ${name}: ${used[1]}`);
    }
  }

  for (const name of required) {
    const body = jobs[name].join('\n');
    if (/\bsecrets\./.test(body) || /secrets:\s*inherit/.test(body)) problems.push(`SECRET_IN_CHECK_JOB: ${name}`);
    if (/DEPLOY_BOT|deploy-bot/i.test(body)) problems.push(`DEPLOY_KEY_IN_CHECK_JOB: ${name}`);
    const permissions = jobPermissions(jobs[name]);
    for (const [scope, level] of Object.entries(permissions)) if (level !== 'read' && level !== 'none') problems.push(`WRITE_PERMISSION_IN_CHECK_JOB: ${name}.${scope}=${level}`);
  }
  const topPermissions = [];
  const topAt = header.findIndex(line => /^permissions:/.test(line));
  if (topAt < 0) problems.push('TOP_LEVEL_PERMISSIONS_MISSING');
  else for (const line of header.slice(topAt + 1)) { const item = /^ {2}([a-z-]+):\s*(\S+)/.exec(line); if (!item) break; topPermissions.push([item[1], item[2]]); }
  for (const [scope, level] of topPermissions) if (level !== 'read') problems.push(`TOP_LEVEL_WRITE: ${scope}=${level}`);
  const topText = header.join('\n');
  if (/\bsecrets\./.test(topText)) problems.push('SECRET_IN_TOP_LEVEL');

  // The only trigger that may carry a tag filter is a release pattern.
  if (!/tags:\s*\['v\*\.\*\.\*'\]/.test(topText)) problems.push('TAG_TRIGGER_NOT_RELEASE_PATTERN');
  if (/pull_request_target|workflow_run/.test(topText)) problems.push('RISKY_TRIGGER');
  return problems;
}

test('the committed workflow passes every gate rule', () => {
  assert.deepEqual(inspect(source), []);
});

test('deploy runs only for a release tag push (event table)', () => {
  const { jobs } = readWorkflow(source);
  const condition = jobKey(jobs.deploy, 'if');
  assert.ok(condition, 'deploy needs an if');
  for (const [label, context, expected] of EVENTS) assert.equal(evaluate(condition, context), expected, label);
});

test('deploy waits for every other job', () => {
  const { jobs } = readWorkflow(source);
  const needs = jobNeeds(jobs.deploy);
  for (const name of Object.keys(jobs).filter(item => item !== 'deploy')) assert.ok(needs.includes(name), name);
  assert.ok(Object.keys(jobs).length >= 3);
});

test('only the deploy job holds the deploy key and write permission', () => {
  const { jobs } = readWorkflow(source);
  assert.match(jobs.deploy.join('\n'), /secrets\.DEPLOY_BOT_PRIVATE_KEY/);
  assert.equal(jobPermissions(jobs.deploy).packages, 'write');
  for (const name of Object.keys(jobs).filter(item => item !== 'deploy')) {
    assert.doesNotMatch(jobs[name].join('\n'), /secrets\./, name);
    assert.deepEqual(jobPermissions(jobs[name]), {}, name);
  }
});

test('the only deploy job targets the demo with the shared images', () => {
  const { jobs } = readWorkflow(source);
  const callers = Object.keys(jobs).filter(name => jobKey(jobs[name], 'uses') !== undefined);

  assert.deepEqual(callers, ['deploy']);
  assert.equal(jobKey(jobs.deploy, 'uses'), DEPLOY_USES);
  assert.deepEqual(jobInputs(jobs.deploy), DEPLOY_WITH);
});

const secondDeployJob = text => {
  const job = text.slice(text.indexOf('  deploy:\n'));
  return `${text.trimEnd()}\n${job.replace('  deploy:', '  deploy-live:').replace('space-hub-demo', 'space-hub')}`;
};

const replaceOnce = (text, from, to) => { assert.ok(text.includes(from), `fixture missing: ${from}`); return text.replace(from, to); };
const variants = {
  'if line removed': text => text.replace(/^ {4}if: .*\n/m, ''),
  'push check dropped': text => replaceOnce(text, "github.event_name == 'push' && startsWith", 'startsWith'),
  'event check dropped': text => replaceOnce(text, " && startsWith(github.ref, 'refs/tags/v')", ''),
  '&& turned into ||': text => replaceOnce(text, "== 'push' && startsWith", "== 'push' || startsWith"),
  'tag prefix widened to refs/': text => replaceOnce(text, "'refs/tags/v'", "'refs/'"),
  'branch ref instead of tag': text => replaceOnce(text, "'refs/tags/v'", "'refs/heads/'"),
  'negated condition': text => replaceOnce(text, 'if: github.event_name', 'if: !(github.event_name').replace("'refs/tags/v')", "'refs/tags/v'))"),
  'condition always true': text => text.replace(/^ {4}if: .*$/m, '    if: true'),
  'if replaced by always()': text => text.replace(/^ {4}if: .*$/m, '    if: ${{ always() }}'),
  'needs: images removed': text => replaceOnce(text, 'needs: [verify, images]', 'needs: [verify]'),
  'needs: verify removed': text => replaceOnce(text, 'needs: [verify, images]', 'needs: [images]'),
  'needs removed': text => text.replace(/^ {4}needs: .*\n/m, ''),
  'uses pinned to a tag': text => text.replace(/(deploy-mono\.yml)@[0-9a-f]{40}/, '$1@main'),
  'uses pinned to a short SHA': text => text.replace(/(deploy-mono\.yml)@[0-9a-f]{40}/, '$1@ce65ecf'),
  'uses pinned to another SHA': text => text.replace(/(deploy-mono\.yml)@[0-9a-f]{40}/, `$1@${'0'.repeat(40)}`),
  'deploy target is the real service': text => replaceOnce(text, 'service: space-hub-demo', 'service: space-hub'),
  'image name removed': text => replaceOnce(text, '      image-name: space-hub\n', ''),
  'image name changed to the demo': text => replaceOnce(text, 'image-name: space-hub\n', 'image-name: space-hub-demo\n'),
  'second deploy job for the real service': secondDeployJob,
  'second deploy job that deploy waits for': text => replaceOnce(secondDeployJob(text), 'needs: [verify, images]', 'needs: [verify, images, deploy-live]'),
  'secret in the images job': text => replaceOnce(text, 'name: Check images under platform conditions', 'name: Check images under platform conditions\n        env:\n          K: ${{ secrets.DEPLOY_BOT_PRIVATE_KEY }}'),
  'write permission in the images job': text => replaceOnce(text, '    name: images\n', '    name: images\n    permissions:\n      packages: write\n'),
  'write permission at the top': text => replaceOnce(text, 'permissions:\n  contents: read\n\nconcurrency', 'permissions:\n  contents: write\n\nconcurrency'),
  'tag trigger widened': text => replaceOnce(text, "tags: ['v*.*.*']", "tags: ['*']"),
  'unpinned action in the images job': text => text.replace(/(actions\/setup-node)@[0-9a-f]{40}[^\n]*/, '$1@v4')
};
for (const [label, mutate] of Object.entries(variants)) {
  test(`weakened variant is rejected: ${label}`, () => {
    const mutated = mutate(source);
    assert.notEqual(mutated, source, 'the variant must change the file');
    assert.notDeepEqual(inspect(mutated), [], 'the gate must report a problem');
  });
}

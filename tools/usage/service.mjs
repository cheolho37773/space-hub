import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { difference, counters, canonicalTime, fail, featureId, threadId, ROLES, FIELDS, REASONS } from './core.mjs';
import { featureDirectory, under, ignored, makeDirectory, writeNew, readJson, locked } from './paths.mjs';
import { snapshot } from './source.mjs';

const SCHEMA = 1;
function record(project, path, feature) {
  const data = readJson(project, path);
  if (data.schema !== SCHEMA || data.feature !== feature || data.project !== project)
    fail('INVALID_RECORD');
  return data;
}

function registration(project, directory, feature, id) {
  const value = record(project, join(directory, 'registrations', `${threadId(id)}.json`), feature);
  if (value.threadId !== id || !ROLES.includes(value.role))
    fail('INVALID_RECORD');
  return value;
}

function assertUnassigned(project, id) {
  const usageRoot = under(project, join(project, '.cache', 'usage'));
  for (const entry of readdirSync(usageRoot, { withFileTypes: true })) {
    if (!/^(?:F|OPS)\d{2,6}$/.test(entry.name))
      continue;
    const directory = featureDirectory(project, entry.name);
    const start = under(project, join(directory, 'start.json'));
    if (!existsSync(start) || existsSync(under(project, join(directory, 'finish.json'))))
      continue;
    const active = record(project, start, entry.name);
    const registered = under(project, join(directory, 'registrations', `${id}.json`));
    if (active.rootThreadId === id || existsSync(registered))
      fail('THREAD_ALREADY_ASSIGNED');
  }
}

export async function execute(options, context) {
  featureId(options.feature);
  if (!['start', 'register', 'finish', 'report'].includes(options.command))
    fail('INVALID_ARGUMENTS');
  if (options.command === 'report')
    return executeUnlocked(options, context);
  const usageRoot = under(context.project, join(context.project, '.cache', 'usage'));
  ignored(context.project, join(usageRoot, '.lock'));
  makeDirectory(context.project, usageRoot);
  // Ownership checks and all mutations share one exclusive project lock.
  return locked(context.project, usageRoot, () => executeUnlocked(options, context));
}

async function executeUnlocked(options, { project, source }) {
  const feature = featureId(options.feature);
  const directory = featureDirectory(project, feature);
  if (options.command === 'report') {
    const value = record(project, join(directory, 'report.json'), feature);
    return publicReport(value);
  }
  if (options.command === 'start') {
    const root = source.row(threadId(options['root-thread-id']));
    if (root.agentPath !== null && root.agentPath !== '/root')
      fail('ROOT_REJECTED');
    if (existsSync(directory))
      fail('RECORD_EXISTS');
    const usageRoot = under(project, join(project, '.cache', 'usage'));
    if (existsSync(usageRoot))
      for (const entry of readdirSync(usageRoot, { withFileTypes: true })) {
        if (!/^(?:F|OPS)\d{2,6}$/.test(entry.name))
          continue;
        const previous = featureDirectory(project, entry.name);
        const path = under(project, join(previous, 'start.json'));
        if (existsSync(path) && !existsSync(under(project, join(previous, 'finish.json')))) {
          const active = record(project, path, entry.name);
          if (active.rootThreadId === root.id)
            fail('FEATURE_ALREADY_ACTIVE');
        }
      }
    assertUnassigned(project, root.id);
    const start = await snapshot(root, project);
    makeDirectory(project, directory);
    makeDirectory(project, join(directory, 'registrations'));
    const common = {
      schema: SCHEMA,
      feature,
      project
    };
    writeNew(project, join(directory, 'start.json'), {
      ...common,
      rootThreadId: root.id,
      startedAt: start.at
    });
    writeNew(
      project,
      join(directory, 'registrations', `${root.id}.json`),
      {
        ...common,
        threadId: root.id,
        role: 'orchestrator',
        model: root.model,
        reasoning: root.reasoning,
        start,
        registeredAt: start.at,
        boundary: 'registered_snapshot'
      }
    );
    return {
      feature,
      status: 'started',
      baseline: start.counters ? 'available' : 'unavailable'
    };
  }
  if (!existsSync(directory))
    fail('FEATURE_NOT_STARTED');
  return locked(
    project,
    directory,
    async () => {
      const startRecord = record(project, join(directory, 'start.json'), feature);
      const rootId = threadId(startRecord.rootThreadId);
      source.row(rootId);
      if (existsSync(under(project, join(directory, 'finish.json'))))
        fail('FEATURE_FINISHED');
      if (options.command === 'register') {
        const id = threadId(options['thread-id']);
        if (!ROLES.includes(options.role) || options.role === 'orchestrator' || id === rootId)
          fail('INVALID_ROLE');
        if (!source.related(rootId, id))
          fail('THREAD_NOT_DESCENDANT');
        const thread = source.row(id);
        const target = under(project, join(directory, 'registrations', `${id}.json`));
        if (existsSync(target))
          fail('ALREADY_REGISTERED');
        assertUnassigned(project, id);
        const start = await snapshot(thread, project);
        writeNew(
          project,
          target,
          {
            schema: SCHEMA,
            feature,
            project,
            threadId: id,
            role: options.role,
            model: thread.model,
            reasoning: thread.reasoning,
            start,
            registeredAt: start.at,
            boundary: 'registered_snapshot',
            warning: 'pre_registration_usage_excluded_or_unknown'
          }
        );
        return {
          feature,
          role: options.role,
          status: 'registered',
          baseline: start.counters ? 'available' : 'unavailable'
        };
      }
      const entries = [];
      const registrationRoot = under(project, join(directory, 'registrations'));
      for (const file of readdirSync(registrationRoot)) {
        if (!/^[0-9a-f-]{36}\.json$/i.test(file))
          fail('INVALID_RECORD');
        const id = threadId(file.slice(0, -5));
        const registered = registration(project, directory, feature, id);
        if (!source.related(rootId, id))
          fail('THREAD_NOT_DESCENDANT');
        let end;
        try {
          end = await snapshot(source.row(id), project);
        }
        catch {
          end = {
            at: new Date().toISOString(),
            counters: null,
            complete: false,
            warnings: ['end_source_unavailable']
          };
        }
        entries.push({
          threadId: id,
          role: registered.role,
          model: registered.model,
          reasoning: registered.reasoning,
          from: registered.start.at,
          to: end.at,
          baselineLastEventAt: registered.start.lastEventAt,
          endLastEventAt: end.lastEventAt,
          delta: difference(registered.start, end),
          end,
          boundary: registered.boundary,
          registrationWarning: registered.warning ?? null
        });
      }
      if (!entries.length)
        fail('INVALID_RECORD');
      const finishedAt = new Date().toISOString();
      const report = {
        schema: SCHEMA,
        feature,
        project,
        startedAt: startRecord.startedAt,
        finishedAt,
        scope: 'registration_to_finish',
        overallTotal: null,
        totalReason: 'parent_child_inclusion_unverified',
        entries
      };
      // All output guards are checked before the first final write; no overwrite or partial success.
      for (const name of ['finish.json', 'report.json', 'analysis.md']) {
        const path = under(project, join(directory, name));
        ignored(project, path);
        if (existsSync(path))
          fail('RECORD_EXISTS');
      }
      writeNew(
        project,
        join(directory, 'finish.json'),
        {
          schema: SCHEMA,
          feature,
          project,
          finishedAt,
          entries: entries.map(({ threadId, end }) => ({
            threadId,
            end
          }))
        }
      );
      writeNew(project, join(directory, 'report.json'), report);
      writeNew(
        project,
        join(directory, 'analysis.md'),
        `# ${feature} 사용량 분석\n\n상태: 분석 대기. 수치는 report.json의 등록 이후 이벤트 스냅샷 차이이며 청구 금액/구독 소모율이 아니다.\n\n- 측정 범위·누락: 시작/종료 및 역할 등록 경계와 잠정 사유를 확인한다.\n- 원인·근거: 실제 중복 조회/인계/검증 기록을 확인한 후 작성한다.\n- 최소 개선: 증거가 없으면 개선 근거 없음으로 표시한다.\n- 다음 기능 확인 방법: 비교 가능한 범위와 확인 기준을 적는다.\n`,
        false
      );
      return publicReport(report);
    }
  );
}

export function publicReport(value) {
  if (!Array.isArray(value.entries) || value.entries.some(entry => !ROLES.includes(entry.role)))
    fail('INVALID_RECORD');
  const time = value => {
    try {
      return canonicalTime(value);
    } catch {
      fail('INVALID_RECORD');
    }
  };
  return {
    feature: featureId(value.feature),
    scope: 'registration_to_finish',
    startedAt: time(value.startedAt),
    finishedAt: time(value.finishedAt),
    overallTotal: null,
    totalReason: 'parent_child_inclusion_unverified',
    entries: value.entries.map(entry => {
      if (!/^[a-zA-Z0-9._:-]{1,100}$/.test(entry.model ?? '') ||
        !['measured', 'provisional', 'unavailable'].includes(entry.delta?.status) ||
        !Array.isArray(entry.delta.reasons) ||
        entry.delta.reasons.some(reason => !REASONS.includes(reason)))
        fail('INVALID_RECORD');
      return {
        role: entry.role,
        model: entry.model,
        reasoning: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'].includes(entry.reasoning)
          ? entry.reasoning
          : null,
        from: time(entry.from),
        to: time(entry.to),
        status: entry.delta.status,
        counters: counters(entry.delta.counters) ?? Object.fromEntries(FIELDS.map(key => [key, null])),
        reasons: entry.delta.reasons,
        registrationWarning: entry.registrationWarning === 'pre_registration_usage_excluded_or_unknown' ? entry.registrationWarning : null
      };
    })
  };
}

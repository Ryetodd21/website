/* eslint-disable @typescript-eslint/no-require-imports -- Standalone check, no test framework. */
// Run from website/: node scripts/dashboard-ui-check.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
function hooks() {
  const slots = [], effects = [];
  let cursor = 0;
  const api = {
    ...React,
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
    },
    useRef(initial) {
      const i = cursor++;
      return slots[i] ?? (slots[i] = { current: initial });
    },
    useCallback(callback) { return callback; },
    useEffectEvent(callback) {
      const ref = api.useRef(callback);
      ref.current = callback;
      return (...args) => ref.current(...args);
    },
    useEffect(effect, deps) {
      const i = cursor++;
      const prior = slots[i];
      if (!prior || deps.some((value, index) => value !== prior.deps[index])) {
        effects.push(() => { prior?.cleanup?.(); slots[i] = { deps, cleanup: effect() }; });
      }
    },
  };
  return { api, render(fn) { cursor = 0; const tree = fn(); effects.splice(0).forEach(effect => effect()); return tree; }, unmount() { slots.forEach(slot => slot?.cleanup?.()); } };
}
const components = new Proxy({}, { get: (_, key) => key === '__esModule' ? true : String(key) });
function load(file, overrides = {}, globals = {}) {
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const sandbox = { exports: {}, console, Error, AbortController, setTimeout, clearTimeout, ...globals, require(name) {
    if (name in overrides) return overrides[name];
    if (name === 'next/dynamic') return { __esModule: true, default: () => 'Chart' };
    if (name === 'next/link') return { __esModule: true, default: 'a' };
    if (name === 'remark-gfm') return { __esModule: true, default: () => {} };
    if (name === 'sonner') return { toast: { success() {}, error() {} } };
    if (name.startsWith('@/components/') || name === 'recharts') return components;
    if (name === '@/lib/palette') return { palette: {}, clusterPalette: [] };
    return require(name);
  } };
  vm.runInNewContext(output, sandbox, { filename: file });
  return sandbox.exports;
}
function nodes(tree, predicate) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(child => nodes(child, predicate));
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props?.children, predicate), ...nodes(tree.props?.right, predicate)];
}
const find = (tree, predicate) => { const result = nodes(tree, predicate)[0]; assert.ok(result, 'Expected UI element'); return result; };
const text = tree => typeof tree === 'string' || typeof tree === 'number' ? String(tree) : Array.isArray(tree) ? tree.map(text).join(' ') : tree?.props ? text(tree.props.children) : '';

async function checkLogFeed() {
  const h = hooks(), history = [], directories = [], window = new EventTarget();
  const limits = { LOGS_BUFFER_SIZE: 5, LOG_HISTORY_FETCH_SIZE: 4, LOG_STUDENT_LIMIT: 10 };
  let push, subscriptions = 0, prodi = 'a';
  const api = load('src/lib/api.ts', {}, { process: { env: {} }, fetch: (path, options) => {
    const request = { ...deferred(), ...options };
    const queue = path.startsWith('/api/logs/history?') ? history : directories;
    assert.ok(queue === history || path.startsWith('/api/students?'));
    assert.equal(request.headers['x-program-studi-id'], prodi);
    queue.push(request);
    return request.promise.then(items => ({ ok: true, status: 200, json: async () => ({ items }) }));
  } });
  api.setAcademicScopeHeaders('all', prodi);
  api.subscribeLogsStreamWebSocket = fn => { push = fn; subscriptions++; return () => subscriptions--; };
  const academic = load('src/lib/academic-filter.tsx', { '@/lib/api': api, '@/lib/user-profile': {} });
  academic.useAcademicFilter = () => ({ selectedJurusanId: 'all', selectedProdiId: prodi, prodiList: [] });
  const base = 'src/app/(dashboard)/logs/';
  const hook = load(base + 'use-log-feed.ts', { react: h.api, '@/lib/api': api, '@/lib/academic-filter': academic,
    '@/lib/limits': limits, './log-feed': load(base + 'log-feed.ts', { '@/lib/limits': limits }) }, { window });
  const Page = load(base + 'page.tsx', { react: h.api, './use-log-feed': hook,
    '@/components/ui/sortable-header': { SortableHeader: 'SortableHeader', useSort: () => ({ sorted: items => items }) } }).default;
  const page = () => h.render(Page);
  function snapshot(count) {
    const tree = page();
    const header = find(tree, node => node.type === 'PageHeader');
    const csv = find(header.props.rightActions, node => node.type === 'DownloadButton').props.data;
    assert.equal(csv.length, count, 'Export must reflect current scope');
    assert.equal(nodes(tree, node => node.type === 'TableRow' && node.key != null).length, count);
    for (const label of ['Total Log', 'Diproses']) {
      assert.equal(find(tree, node => node.type === 'MetricCard' && node.props.label === label).props.value, String(count));
    }
    return csv;
  }
  function select(id) {
    prodi = id; api.setAcademicScopeHeaders('all', id);
    window.dispatchEvent(new Event('academic-filter-changed'));
  }
  const app = { type: 'app_log', student_id: 's', log_date: '2026-11-18', program_studi_id: 'a', total_screen_time_minutes: 21 };
  const loc = { type: 'location_log', student_id: 's', recorded_at: '2026-11-18T08:00:00.000001+08:00', latitude: 0, longitude: 1, program_studi_id: 'a' };
  snapshot(0);
  push({ ...app, log_id: '1' });
  push({ ...loc, log_id: '1' }); // Same ID in different tables.
  history[0].resolve([
    { ...app, type: 'app_usage', schedule_id: 'slot1', log_id: '1', total_screen_time_minutes: 1, student_name: 'Nama uji' },
    { ...app, type: 'app_usage', schedule_id: 'slot2', log_id: '2' },
    { ...loc, type: 'location', log_id: '1' },
  ]); await flush();
  assert.equal(snapshot(3).find(r => r.nama === 'Nama uji').screen_time, '21m', 'Late REST fills names without replacing live totals');
  push({ ...app, log_id: '1', total_screen_time_minutes: 41 });
  push({ ...loc, log_id: '1' });
  assert.equal(snapshot(3).find(r => r.nama === 'Nama uji').screen_time, '41m');
  // REST with IDs, legacy WS with enough information to resolve a single row.
  push({ ...app, schedule_id: 'slot2', total_screen_time_minutes: 32 });
  push({ ...loc, recorded_at: '2026-11-18T00:00:00.000001Z' });
  assert.ok(snapshot(3).some(r => r.screen_time === '32m'));
  push({ ...loc, recorded_at: '2026-11-18T00:00:00.000002Z' }); snapshot(4);
  // No schedule and no ID: refetch, never overwrite another class.
  push(app); snapshot(4); assert.equal(history.length, 2);
  select('b'); snapshot(0);
  assert.ok(history[1].signal.aborted && directories[0].signal.aborted);
  push({ ...app, log_id: 'a' }); snapshot(0);
  push({ ...app, log_id: 'b', program_studi_id: 'b' });
  history[2].resolve([]); await flush(); snapshot(1);
  history[1].resolve([{ ...app, type: 'app_usage', student_name: 'Scope lama' }]);
  directories[0].resolve([{ id: 's', full_name: 'Direktori lama' }]); await flush();
  assert.equal(snapshot(1)[0].nama, 's');
  push({ ...app, program_studi_id: null, student_id: 'unknown', log_id: 'unknown' }); snapshot(1);
  assert.equal(history.length, 4, 'Unknown scope refreshes scoped history');
  select('a'); history[4].resolve([]); await flush(); snapshot(0);
  push({ ...app, schedule_id: 'slot1' }); push({ ...app, schedule_id: 'slot2' });
  push({ ...app, schedule_id: null }); push({ ...app, schedule_id: 'slot2' }); snapshot(3);
  for (let i = 0; i < 7; i++) push({ ...loc, log_id: `fix-${i}` }); snapshot(5);
  push(app); const pending = history.at(-1);
  const actions = find(page(), node => node.type === 'PageHeader').props.rightActions;
  find(actions, node => node.type === 'Button').props.onClick(); snapshot(0);
  assert.ok(pending.signal.aborted); pending.resolve([{ ...loc, type: 'location' }]); await flush(); snapshot(0);
  push({ ...loc, log_id: 'fix-6' }); snapshot(1);
  assert.equal(subscriptions, 1); h.unmount(); assert.equal(subscriptions, 0);
}

async function main() {
  await checkLogFeed();
  console.log('PASS /logs: REST + WS identity, schedules, location replay, scope/empty/stale history, live during load, counts/export, buffer/clear');
  const metricHooks = hooks(), frames = new Map();
  let frameId = 0, reducedMotion = false;
  const { AnimatedMetricValue } = load('src/components/ui/animated-metric-value.tsx', {
    react: metricHooks.api, '@/lib/utils': { cn: (...classes) => classes.filter(Boolean).join(' ') },
  }, {
    performance: { now: () => 0 },
    window: { matchMedia: () => ({ matches: reducedMotion }) },
    requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  const metric = (value, durationMs = 600) => metricHooks.render(() => AnimatedMetricValue({ value, durationMs }));
  const tick = time => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(time)); };
  assert.equal(text(metric(10)).trim(), '10');
  metric(20); tick(600);
  assert.equal(text(metric(20)).trim(), '20');
  assert.equal(text(metric('Belum tersedia')).trim(), 'Belum tersedia');
  metric(30, 0); tick(0);
  assert.equal(text(metric(30, 0)).trim(), '30', 'Zero duration finishes without NaN');
  reducedMotion = true; metric(40); tick(0);
  assert.equal(text(metric(40)).trim(), '40', 'Reduced motion finishes in one frame');
  reducedMotion = false; metric(50); assert.equal(frames.size, 1);
  metricHooks.unmount(); assert.equal(frames.size, 0, 'Unmount cancels animation');
  const emptyMetricHooks = hooks();
  const EmptyMetric = load('src/components/ui/animated-metric-value.tsx', { react: emptyMetricHooks.api, '@/lib/utils': { cn: () => '' } }).AnimatedMetricValue;
  emptyMetricHooks.render(() => EmptyMetric({ value: 'Belum tersedia' }));
  assert.equal(text(emptyMetricHooks.render(() => EmptyMetric({ value: 12 }))).trim(), '12', 'First numeric value after placeholder remains readable');
  emptyMetricHooks.unmount();

  const modelHooks = hooks(), pointRequests = [];
  let modelId = 'first-model';
  const Models = load('src/app/(dashboard)/models/page.tsx', {
    react: modelHooks.api,
    '@/components/ui/sortable-header': { SortableHeader: 'SortableHeader', useSort: () => ({ sorted: rows => rows }) },
    '@/lib/limits': { CLUSTER_POINTS_LIMIT: 100 },
    '@/lib/user-profile': { useUserProfile: () => ({ profile: { role: 'admin' } }) },
    '@/lib/api': {
      getModelConfig: () => Promise.resolve({ pca_n_components: 2, kmeans_n_clusters: 4 }),
      getTrainingProgress: () => Promise.resolve({ active: false }),
      apiFetch(path, options) {
      if (path === '/api/models/history') return Promise.resolve([{ id: modelId, version_number: 1, is_active: true, status: 'completed', dataset_size: 12, training_date: '2026-11-13', pca_n_components: 2, kmeans_n_clusters: 4, cluster_distribution: {}, cluster_labels: {} }]);
      const request = { ...deferred(), signal: options.signal }; pointRequests.push(request); return request.promise;
    } },
  }, { fetch: async () => ({ ok: true }) }).default;
  const models = () => modelHooks.render(Models);
  models(); await flush(); models();
  assert.equal(pointRequests.length, 1);
  modelId = 'second-model';
  find(models(), node => node.type === 'Button' && text(node).trim() === 'Refresh').props.onClick();
  await flush(); models();
  assert.equal(pointRequests.length, 2);
  assert.equal(pointRequests[0].signal.aborted, true, 'Changing active model cancels previous points request');
  pointRequests[1].resolve([{ student_id: 'current' }]); await flush();
  pointRequests[0].resolve([{ student_id: 'stale' }]); await flush();
  assert.equal(find(models(), node => node.type === 'Chart').props.points[0].student_id, 'current', 'Late points cannot overwrite the active model');
  modelId = 'third-model';
  find(models(), node => node.type === 'Button' && text(node).trim() === 'Refresh').props.onClick();
  await flush(); models(); modelHooks.unmount();
  assert.equal(pointRequests[2].signal.aborted, true, 'Leaving models cancels pending points request');

  const h = hooks();
  const { useApiResource } = load('src/hooks/use-api-resource.ts', { react: h.api });
  const first = deferred(), second = deferred();
  let signal, request = first;
  const fetcher = s => { signal = s; return request.promise; };
  const render = () => h.render(() => useApiResource(fetcher));
  assert.equal(render().pending, true);
  first.resolve({ count: 7 }); await flush();
  assert.equal(render().data.count, 7);
  request = second; render().reload(); render();
  assert.equal(render().pending, true);
  assert.equal(render().data.count, 7, 'Refresh keeps labelled previous data');
  second.reject(new Error('synthetic failure')); await flush();
  assert.equal(render().data, null, 'Failure must not masquerade as stale or zero data');
  assert.equal(render().error, 'synthetic failure');
  request = deferred(); render().reload(); render(); h.unmount();
  assert.equal(signal.aborted, true);
  request.resolve({ count: 999 }); await flush();
  assert.equal(render().data, null, 'Unmounted request cannot publish late data');

  const stale = hooks();
  const hook = load('src/hooks/use-api-resource.ts', { react: stale.api }).useApiResource;
  const old = deferred(), current = deferred();
  const oldLoader = () => old.promise, newLoader = () => current.promise;
  stale.render(() => hook(oldLoader)); stale.render(() => hook(newLoader));
  current.resolve({ count: 2 }); await flush(); old.resolve({ count: 1 }); await flush();
  assert.equal(stale.render(() => hook(newLoader)).data.count, 2, 'Replaced request cannot overwrite current data');
  stale.unmount();

  const charts = load('src/components/charts/dashboard-charts.tsx', { './editorial-tooltip': { makeEditorialAdapter: () => null } });
  const chart = charts.ClusterTrendChart({ data: [{ label: 'Uji', total: 6, cluster_counts: { 'Kelompok khusus': 4, 'Label berubah': 2 } }] });
  const bars = nodes(chart, node => node.type === 'Bar');
  assert.deepEqual(bars.map(bar => bar.props.name), ['Kelompok khusus', 'Label berubah']);
  assert.equal(bars[0].props.dataKey({ cluster_counts: { 'Kelompok khusus': 4 } }), 4);
  assert.equal(bars[0].props.dataKey({ cluster_counts: {} }), 0);
  assert.match(text(chart), /Lihat data kelompok/);
  assert.equal(nodes(chart, node => node.type === 'table').length, 1);

  // Tanya Sinta: frame versioning, variasi pose kontekstual + reduced-motion, & STT browser
  const sintaFrames = load('src/lib/sinta-frames.ts', {});
  const vQuery = `?v=${sintaFrames.SINTA_ASSET_VERSION}`;
  assert.equal(sintaFrames.sintaFrameSrc(1), `/sinta/frames/sinta_0001.webp${vQuery}`);
  assert.equal(sintaFrames.sintaFrameSrc(72), `/sinta/frames/sinta_0072.webp${vQuery}`);
  assert.equal(sintaFrames.sintaFrameSrc(99), `/sinta/frames/sinta_0072.webp${vQuery}`);
  assert.equal(sintaFrames.sintaIdleFrameSrc(1), `/sinta/idle/idle_0001.webp${vQuery}`);
  assert.equal(sintaFrames.sintaSheetSrc('idle_0'), `/sinta/sheets/idle_0.webp${vQuery}`);
  assert.equal(sintaFrames.sintaSheetSrc('speak_happy'), `/sinta/sheets/speak_happy.webp${vQuery}`);
  assert.equal(sintaFrames.SINTA_SHEET_SPECS.idle_0.cols, 6);
  assert.equal(sintaFrames.SINTA_SHEET_SPECS.speak_warm.cols, 8);
  assert.equal(sintaFrames.SINTA_SHEET_SPECS.speak_warm.rows, 6);
  const idleTile1 = sintaFrames.getClipTileRect('idle', 1);
  assert.equal(idleTile1.sheetId, 'idle_0');
  assert.equal(idleTile1.sx, 0);
  assert.equal(idleTile1.sy, 0);
  const idleTile37 = sintaFrames.getClipTileRect('idle', 37);
  assert.equal(idleTile37.sheetId, 'idle_1');
  assert.equal(idleTile37.sx, 0);
  assert.equal(idleTile37.sy, 0);
  const speakTile48 = sintaFrames.getClipTileRect('happy', 48);
  assert.equal(speakTile48.sheetId, 'speak_happy');
  assert.equal(speakTile48.sx, 7 * 512);
  assert.equal(speakTile48.sy, 5 * 640);

  const trIdleToSpeak = sintaFrames.stepConnectedSintaAnimation({ clip: 'idle', frame: 5 }, { wantSpeaking: true, desiredStyle: 'happy' });
  assert.equal(trIdleToSpeak.clip, 'happy', 'Idle transitions to requested speaking style');
  assert.equal(trIdleToSpeak.frame, 1, 'Idle -> speak starts cleanly at Hub Pose frame 1');
  const trBlinkHold = sintaFrames.stepConnectedSintaAnimation({ clip: 'idle', frame: 35 }, { wantSpeaking: true, desiredStyle: 'happy' });
  assert.equal(trBlinkHold.clip, 'idle', 'Idle mid-blink finishes blink before starting speaking clip');
  assert.equal(trBlinkHold.frame, 36);
  const trNoMidCut = sintaFrames.stepConnectedSintaAnimation({ clip: 'happy', frame: 20 }, { wantSpeaking: true, desiredStyle: 'focus' });
  assert.equal(trNoMidCut.clip, 'happy', 'Never hard-cuts mid-clip when desiredStyle changes');
  assert.equal(trNoMidCut.frame, 21);
  const trHubSwitch = sintaFrames.stepConnectedSintaAnimation({ clip: 'happy', frame: 48 }, { wantSpeaking: true, desiredStyle: 'focus' });
  assert.equal(trHubSwitch.clip, 'focus', 'Switches speaking style cleanly via Hub Pose at end of clip');
  assert.equal(trHubSwitch.frame, 1);
  const trRewindEarly = sintaFrames.stepConnectedSintaAnimation({ clip: 'happy', frame: 5 }, { wantSpeaking: false, desiredStyle: 'happy' });
  assert.equal(trRewindEarly.clip, 'happy');
  assert.equal(trRewindEarly.frame, 4, 'Early stop winds arms smoothly back toward Hub Pose');
  const trReturnIdle = sintaFrames.stepConnectedSintaAnimation({ clip: 'happy', frame: 48 }, { wantSpeaking: false, desiredStyle: 'happy' });
  assert.equal(trReturnIdle.clip, 'idle', 'Returns cleanly to idle frame 1 from Hub Pose');
  assert.equal(trReturnIdle.frame, 1);

  const segs = [
    { text: 'Halo selamat datang di halaman ini', pose: 46, emo: 'happy', start_ms: 0, end_ms: 4000 },
    { text: 'Perhatikan aturan wajib berikut', pose: 39, emo: 'confident', start_ms: 4000, end_ms: 8000 },
  ];
  const vis = [[0, 2], [1500, 3], [2200, 6], [5500, 7]];
  assert.equal(sintaFrames.SINTA_IDLE_FPS, 24, 'Idle loop runs at 24 fps');
  assert.equal(sintaFrames.SINTA_IDLE_FRAME_COUNT, 72, 'Idle loop uses 72 frames (3s @ 24fps)');
  assert.ok(Math.abs(sintaFrames.SINTA_IDLE_FRAME_MS - 1000 / 24) < 0.01, 'Idle frame duration matches 24 fps');
  assert.equal(sintaFrames.SINTA_SPEAKING_FPS, 24, 'Speaking loop runs at 24 fps');
  assert.equal(sintaFrames.SINTA_SPEAKING_FRAME_COUNT, 48, 'Speaking loop uses 48 frames (2s @ 24fps)');
  assert.ok(Math.abs(sintaFrames.SINTA_SPEAKING_FRAME_MS - 1000 / 24) < 0.01, 'Speaking frame duration matches 24 fps');
  assert.equal(sintaFrames.sintaSpeakingFrameSrc('happy'), `/sinta/sheets/speak_happy.webp${vQuery}`);
  assert.equal(sintaFrames.sintaSpeakingFrameSrc('focus'), `/sinta/sheets/speak_focus.webp${vQuery}`);
  const speak0 = sintaFrames.resolveSpeakingFrame({ elapsedMs: 0, segments: segs, visemes: vis, reducedMotion: false, seed: 42 });
  assert.equal(speak0.frame, 46, 'First beat of sentence opens with segment pose');
  assert.equal(speak0.speakingClip?.style, 'happy', '0ms uses happy speaking loop style');
  assert.equal(speak0.speakingClip?.frame, 1, '0ms plays first frame of happy speaking loop');
  const speak42 = sintaFrames.resolveSpeakingFrame({ elapsedMs: 42, segments: segs, visemes: vis, reducedMotion: false, seed: 42 });
  assert.equal(speak42.speakingClip?.style, 'happy', '42ms keeps happy speaking loop style');
  assert.equal(speak42.speakingClip?.frame, 2, '42ms advances to frame 2 at 24 fps');
  const midBeatResolved = sintaFrames.resolveSpeakingFrame({ elapsedMs: 2300, segments: segs, visemes: vis, reducedMotion: false, seed: 42 });
  const midBeatFrame = midBeatResolved.frame;
  const seg1Pool = sintaFrames.getSegmentCandidateFrames(segs[0]);
  assert.ok(seg1Pool.includes(midBeatFrame) && midBeatFrame !== 46, 'Mid-sentence varies across context-appropriate pool instead of staying frozen on 1 frame');
  assert.ok(midBeatResolved.speakingClip && midBeatResolved.speakingClip.style !== 'happy', 'Past 2.0s cycle shifts speaking clip style deterministically without immediate repeat');
  const reducedResolved = sintaFrames.resolveSpeakingFrame({ elapsedMs: 2300, segments: segs, visemes: vis, reducedMotion: true, seed: 42 });
  assert.equal(reducedResolved.frame, 46, 'Reduced motion holds contextual pose without pose switches');
  assert.equal(reducedResolved.speakingClip, null, 'Reduced motion disables 24 fps speaking loop');
  const seg2Resolved = sintaFrames.resolveSpeakingFrame({ elapsedMs: 4200, segments: segs, visemes: vis, reducedMotion: false, seed: 42 });
  assert.equal(seg2Resolved.frame, 39, 'Second sentence switches gesture pose');
  assert.equal(seg2Resolved.speakingClip?.style, 'focus', 'Second sentence switches speaking clip style to focus');

  // Uji encoder WAV PCM16 16kHz + Web Speech API browser STT wrapper
  const sintaAudio = load('src/lib/sinta-audio.ts', {});
  const ds = sintaAudio.downsampleLinear(new Float32Array(480), 48000, 16000);
  assert.equal(ds.length, 160, '48kHz -> 16kHz downsamples 3:1');
  const wavBuf = sintaAudio.encodeWavPcm16Buffer([new Float32Array(1600)], 16000, 16000);
  assert.equal(wavBuf.byteLength, 44 + 3200, 'WAV header 44B + 1600*2B PCM16');
  const wavHdr = Buffer.from(wavBuf, 0, 12).toString('ascii');
  assert.equal(wavHdr.slice(0, 4), 'RIFF');
  assert.equal(wavHdr.slice(8, 12), 'WAVE');

  let mockSpeechInstance = null;
  const mockSpeechWindow = {
    webkitSpeechRecognition: function MockSpeechRecognition() {
      const inst = {
        started: false,
        start() { inst.started = true; },
        stop() { inst.onend?.(); },
        abort() {},
      };
      mockSpeechInstance = inst;
      return inst;
    },
  };
  const sintaAudioWithSpeech = load('src/lib/sinta-audio.ts', {}, { window: mockSpeechWindow });
  assert.equal(sintaAudioWithSpeech.isBrowserSpeechSupported(), true, 'Detects webkitSpeechRecognition when available');
  const speechEvents = { interim: [], final: [] };
  const speechSession = sintaAudioWithSpeech.startBrowserSpeechRecognition({
    lang: 'id',
    onInterim: text => speechEvents.interim.push(text),
    onFinal: text => speechEvents.final.push(text),
    onError: () => {},
  });
  assert.equal(mockSpeechInstance.lang, 'id-ID');
  mockSpeechInstance.onresult({ results: [{ isFinal: false, 0: { transcript: 'arti badge' } }] });
  assert.equal(speechEvents.interim[0], 'arti badge');
  mockSpeechInstance.onresult({ results: [{ isFinal: true, 0: { transcript: 'arti badge klaster' } }] });
  speechSession.stop();
  assert.equal(speechEvents.final[0], 'arti badge klaster');

  // Browser yang tidak pernah memicu `onend` setelah `stop()` tidak boleh membuat
  // status "Merekam" tersangkut: timer fallback menyelesaikan sesi dengan teks terakhir.
  const stuckTimers = [];
  const stuckWindow = {
    webkitSpeechRecognition: function StuckSpeechRecognition() {
      return { start() {}, stop() {}, abort() {} };
    },
  };
  const sintaAudioStuck = load('src/lib/sinta-audio.ts', {}, {
    window: stuckWindow,
    setTimeout: fn => { stuckTimers.push(fn); return stuckTimers.length; },
    clearTimeout: () => {},
  });
  const stuckFinals = [];
  const stuckSession = sintaAudioStuck.startBrowserSpeechRecognition({
    lang: 'id',
    onFinal: text => stuckFinals.push(text),
    onError: () => {},
  });
  stuckSession.stop();
  assert.equal(stuckTimers.length, 1, 'Stopping browser speech schedules an onend fallback timer');
  stuckTimers[0]();
  assert.equal(stuckFinals.length, 1, 'Fallback resolves speech session when browser never fires onend');

  const stageHooks = hooks();
  const SintaStage = load('src/components/sinta/sinta-stage.tsx', {
    react: stageHooks.api,
    'next/image': { __esModule: true, default: 'img' },
    '@/lib/utils': { cn: (...parts) => parts.filter(Boolean).join(' ') },
    '@/lib/sinta-frames': sintaFrames,
  }).SintaStage;
  const stagePosterTree = stageHooks.render(() => SintaStage({
    active: true,
    wantSpeaking: false,
    desiredStyle: 'warm',
    reducedMotion: false,
    fallbackFrame: 1,
    alt: 'Sinta',
    className: 'stage-cls',
  }));
  const stageImg = find(stagePosterTree, node => node.type === 'img');
  const stageCanvas = find(stagePosterTree, node => node.type === 'canvas');
  assert.equal(stageImg.props.src, `/sinta/idle/idle_0001.webp${vQuery}`, 'SintaStage shows idle poster before canvas draws');
  assert.equal(stageCanvas.props.width, 512);
  assert.equal(stageCanvas.props.height, 640);
  // Canvas wajib tetap `absolute inset-0` di atas poster; `className` pemanggil (berisi `relative`)
  // harus lebih dulu agar tidak menimpa positioning canvas saat kelas digabung.
  assert.ok(
    stageCanvas.props.className.indexOf('absolute') > stageCanvas.props.className.indexOf('stage-cls'),
    'Canvas absolute positioning must override caller relative class'
  );
  stageHooks.unmount();

  const sintaHooks = hooks();
  const sintaCalls = [];
  let sintaReply = deferred();
  let currentRole = 'mahasiswa';
  const loadSinta = (reactApi, overrides = {}, globals = {}) => load('src/components/sinta/sinta-assistant.tsx', {
    react: reactApi,
    'next/image': { __esModule: true, default: 'img' },
    'next/navigation': { usePathname: () => '/dashboard' },
    '@/lib/utils': { cn: (...parts) => parts.filter(Boolean).join(' ') },
    '@/lib/user-profile': { useUserProfile: () => ({ profile: { role: currentRole } }) },
    '@/components/auth/role-gate': { STAFF_ROLES: ['admin', 'dosen'] },
    '@/lib/sinta-frames': sintaFrames,
    '@/components/sinta/sinta-stage': {
      preloadIdleSheets() {},
      preloadSpeakingSheets() {},
      SintaStage: 'SintaStage',
    },
    '@/lib/sinta-audio': {
      isBrowserSpeechSupported: () => false,
      startBrowserSpeechRecognition() { throw new Error('no speech api in node'); },
      startSintaMicRecorder() { return Promise.reject(new Error('no mic in node')); },
    },
    '@/lib/api': {
      getSintaCatalog() { return Promise.resolve({ items: [], recommended: [], total: 0, live_tts_enabled: false }); },
      askSinta(payload, options) { sintaCalls.push({ payload, options }); return sintaReply.promise; },
      synthesizeSintaTts() { return Promise.reject(new Error('offline')); },
      transcribeSintaSpeech() { return Promise.resolve({ text: 'test speech', lang: 'en-us', engine: 'vosk' }); },
    },
    ...overrides,
  }, globals).SintaAssistant;
  const SintaAssistant = loadSinta(sintaHooks.api);
  assert.equal(sintaHooks.render(SintaAssistant), null, 'Mahasiswa must not see Tanya Sinta widget');
  currentRole = 'dosen';
  const renderSinta = () => sintaHooks.render(SintaAssistant);
  const launcher = find(renderSinta(), node => node.type === 'button' && String(node.props?.['aria-label'] || '').includes('Aktifkan Tanya Sinta'));
  assert.ok(launcher, 'Dosen sees floating Tanya Sinta launcher');
  launcher.props.onClick();
  const openedTree = renderSinta();
  const sintaDialog = find(openedTree, node => node.type === 'section' && node.props?.role === 'dialog');
  const desktopStage = find(openedTree, node => node.props?.['data-slot'] === 'sinta-desktop-stage');
  assert.ok(sintaDialog && desktopStage, 'Desktop Sinta stage must render alongside open chat');
  assert.equal(nodes(sintaDialog, node => node.props?.['data-slot'] === 'sinta-desktop-stage').length, 0, 'Desktop Sinta stage must live outside the chat dialog');
  assert.match(String(openedTree.props?.className || ''), /md:right-10/, 'Desktop Sinta widget is inset from the bottom-right edge');
  const sintaStage = () => find(renderSinta(), node => node.type === 'SintaStage').props;
  assert.equal(sintaStage().fallbackFrame, 46, 'Open panel during greeting holds greeting fallback frame');
  assert.equal(sintaStage().wantSpeaking, false);
  const draft = value => find(renderSinta(), node => node.props?.id === 'sinta-question').props.onChange({ target: { value } });
  const send = () => find(renderSinta(), node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  draft('Tombol unduh ringkasan itu apa?'); send(); send();
  assert.equal(sintaStage().fallbackFrame, 41, 'Open panel while loading uses thinking fallback frame');
  assert.equal(sintaCalls.length, 1, 'Double submit must not duplicate Sinta request');
  assert.equal(sintaCalls[0].payload.current_route, '/dashboard');
  sintaReply.reject(new Error('synthetic outage')); await flush();
  assert.equal(find(renderSinta(), node => node.props?.id === 'sinta-question').props.value, 'Tombol unduh ringkasan itu apa?');
  assert.match(text(renderSinta()), /synthetic outage/);
  sintaReply = deferred(); send();
  sintaReply.resolve({
    source: 'bank',
    entry_id: 'dashboard_btn_download',
    domain: 'dashboard',
    route: '/dashboard',
    title: 'Tombol Unduh Ringkasan',
    category: 'button',
    markdown: 'Jawaban **terverifikasi** Sinta',
    spoken_text: 'Jawaban terverifikasi Sinta',
    audio_url: '/sinta/audio/dashboard_btn_download.mp3',
    duration_ms: 4000,
    segments: segs,
    visemes: vis,
    related: [],
  });
  await flush();
  assert.match(text(renderSinta()), /Panduan terverifikasi/);
  draft('Pertanyaan dibatalkan'); sintaReply = deferred(); send();
  let stopDefaultPrevented = false;
  find(renderSinta(), node => node.type === 'Button' && String(node.props?.['aria-label'] || '') === 'Hentikan permintaan').props.onClick({ preventDefault() { stopDefaultPrevented = true; } });
  assert.ok(stopDefaultPrevented, 'Stopping Sinta request must prevent form submit');
  assert.equal(sintaCalls.at(-1).options.signal.aborted, true);
  assert.equal(find(renderSinta(), node => node.props?.id === 'sinta-question').props.value, 'Pertanyaan dibatalkan');
  // Membersihkan percakapan saat request in-flight wajib membatalkan request itu;
  // tanpa abort, jawaban yang tiba belakangan menempel lagi ke riwayat kosong.
  draft('Pertanyaan saat dibersihkan'); sintaReply = deferred(); send();
  find(renderSinta(), node => node.type === 'button' && String(node.props?.['aria-label'] || '') === 'Bersihkan percakapan Sinta').props.onClick();
  assert.equal(sintaCalls.at(-1).options.signal.aborted, true, 'Clearing chat must abort in-flight ask');
  sintaReply.resolve({
    source: 'bank', entry_id: 'stale', domain: 'sinta', route: '*', title: 'Stale', category: 'guide',
    markdown: 'Jawaban usang', spoken_text: 'Jawaban usang', audio_url: null, duration_ms: 2000,
    segments: [segs[0]], visemes: vis, related: [],
  });
  await flush();
  assert.doesNotMatch(text(renderSinta()), /Jawaban usang/, 'Stale answer must not repopulate cleared chat');
  draft('x'.repeat(1001)); send(); assert.equal(sintaCalls.length, 4);
  // Menutup panel saat request in-flight juga wajib membatalkan request itu.
  draft('Pertanyaan saat panel ditutup'); sintaReply = deferred(); send();
  find(renderSinta(), node => node.type === 'button' && String(node.props?.['aria-label'] || '') === 'Tutup jendela Tanya Sinta').props.onClick();
  assert.equal(sintaCalls.at(-1).options.signal.aborted, true, 'Closing Sinta panel must abort in-flight ask');
  sintaReply.resolve({
    source: 'bank', entry_id: 'stale-close', domain: 'sinta', route: '*', title: 'Stale', category: 'guide',
    markdown: 'Jawaban saat panel tertutup', spoken_text: 'Jawaban saat panel tertutup', audio_url: null, duration_ms: 2000,
    segments: [segs[0]], visemes: vis, related: [],
  });
  await flush();
  find(renderSinta(), node => node.type === 'button' && String(node.props?.['aria-label'] || '').includes('Aktifkan Tanya Sinta')).props.onClick();
  assert.doesNotMatch(text(renderSinta()), /Jawaban saat panel tertutup/, 'Stale answer must not appear after reopening closed panel');
  sintaHooks.unmount();

  const audioHooks = hooks();
  const elapsedSamples = [];
  let audioReply = deferred();
  let nextFrame = null;
  const SintaWithAudio = loadSinta(audioHooks.api, {
    '@/lib/sinta-frames': {
      ...sintaFrames,
      resolveSpeakingFrame(params) { elapsedSamples.push(params.elapsedMs); return sintaFrames.resolveSpeakingFrame(params); },
    },
    '@/lib/api': {
      getSintaCatalog() { return Promise.resolve({ items: [], recommended: [], total: 0, live_tts_enabled: false }); },
      askSinta() { return audioReply.promise; },
      synthesizeSintaTts() { return Promise.reject(new Error('offline')); },
      transcribeSintaSpeech() { return Promise.resolve({ text: '', lang: 'id', engine: 'vosk' }); },
    },
  }, {
    Audio: class { constructor() { this.currentTime = 0.2; this.paused = false; this.ended = false; } play() { return Promise.resolve(); } pause() {} },
    requestAnimationFrame(fn) { nextFrame = fn; return 1; },
    cancelAnimationFrame() { nextFrame = null; },
  });
  const renderAudioSinta = () => audioHooks.render(SintaWithAudio);
  find(renderAudioSinta(), node => node.type === 'button' && String(node.props?.['aria-label'] || '').includes('Aktifkan Tanya Sinta')).props.onClick();
  const sendAudioAsk = () => {
    find(renderAudioSinta(), node => node.props?.id === 'sinta-question').props.onChange({ target: { value: 'Halo Sinta' } });
    find(renderAudioSinta(), node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  };
  sendAudioAsk();
  audioReply.resolve({ source: 'bank', entry_id: 'sinta_intro', domain: 'sinta', route: '*', title: 'Intro', category: 'guide', markdown: 'Halo', spoken_text: 'Halo', audio_url: '/sinta/audio/sinta_intro.mp3', duration_ms: 8000, segments: segs, visemes: vis, related: [] });
  await flush();
  assert.ok(nextFrame, 'Audio playback must schedule requestAnimationFrame');
  nextFrame();
  assert.equal(elapsedSamples[0], 200, 'Single-file multi-segment audio must start at 0ms, not segments[1].start_ms');
  const speakingStage = find(renderAudioSinta(), node => node.type === 'SintaStage').props;
  assert.equal(speakingStage.wantSpeaking, true, 'Audio playback activates connected speaking stage');
  assert.equal(speakingStage.desiredStyle, 'happy', 'First happy segment sets desiredStyle to happy');
  audioReply = deferred(); sendAudioAsk();
  audioReply.resolve({ source: 'bank', entry_id: 'one_seg', domain: 'sinta', route: '*', title: 'One', category: 'guide', markdown: 'Satu', spoken_text: 'Satu', audio_url: '/sinta/audio/one.mp3', duration_ms: 4000, segments: [segs[0]], visemes: vis, related: [] });
  await flush();
  assert.ok(nextFrame, 'Single-segment audio playback must schedule requestAnimationFrame');
  nextFrame();
  assert.equal(elapsedSamples[1], 200, 'Single-segment audio must not produce NaN elapsedMs');
  // Membisukan suara saat Sinta bersuara harus menghentikan animasi bicara, dan
  // callback frame usang tidak boleh menjadwalkan dirinya lagi.
  const staleFrame = nextFrame;
  find(renderAudioSinta(), node => node.type === 'button' && node.props?.['aria-label'] === 'Bisukan suara Sinta').props.onClick();
  assert.equal(find(renderAudioSinta(), node => node.type === 'SintaStage').props.wantSpeaking, false, 'Muting must stop speaking animation');
  staleFrame();
  assert.equal(nextFrame, null, 'Stale playback frame must not reschedule after mute');
  audioHooks.unmount();

  const apiSource = fs.readFileSync('src/lib/api.ts', 'utf8');
  assert.match(apiSource, /signal: options\?\.signal/);
  const sintaSource = fs.readFileSync('src/components/sinta/sinta-assistant.tsx', 'utf8');
  assert.doesNotMatch(sintaSource, /sinta-standby-motion|sinta-active-idle-motion|sinta-speaking-motion/);
  console.log('PASS metric animation/placeholder/reduced-motion/cleanup, active-model points cancellation, independent loading/retry, stale-response cancellation, dynamic cluster labels/table, Tanya Sinta role-gate/frames/ask/stop/retry');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

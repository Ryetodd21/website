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

  // Tanya Sinta: frame resolver (gesture intro/outro + viseme lip-sync + reduced-motion) & widget guard/flow
  const sintaFrames = load('src/lib/sinta-frames.ts', {});
  assert.equal(sintaFrames.sintaFrameSrc(1), '/sinta/frames/sinta_0001.webp');
  assert.equal(sintaFrames.sintaFrameSrc(99), '/sinta/frames/sinta_0060.webp');
  const segs = [
    { text: 'Segmen satu', pose: 46, emo: 'happy', start_ms: 0, end_ms: 4000 },
    { text: 'Segmen dua', pose: 39, emo: 'confident', start_ms: 4000, end_ms: 8000 },
  ];
  const vis = [[0, 2], [1500, 3], [2200, 6], [5500, 7]];
  assert.equal(sintaFrames.SINTA_IDLE_FRAME_MS, 2000, 'Idle loop switches 1 frame per 2 seconds');
  assert.equal(sintaFrames.resolveSpeakingFrame({ elapsedMs: 200, segments: segs, visemes: vis, reducedMotion: false }).frame, 46, 'First sentence shows its single pose frame');
  assert.equal(sintaFrames.resolveSpeakingFrame({ elapsedMs: 2300, segments: segs, visemes: vis, reducedMotion: false }).frame, 46, 'Mid-sentence holds 1 frame for the entire sentence without viseme flicker');
  assert.equal(sintaFrames.resolveSpeakingFrame({ elapsedMs: 2300, segments: segs, visemes: vis, reducedMotion: true }).frame, 46, 'Reduced motion holds contextual pose without fast lip swap');
  assert.equal(sintaFrames.resolveSpeakingFrame({ elapsedMs: 4200, segments: segs, visemes: vis, reducedMotion: false }).frame, 39, 'Second sentence switches gesture pose');

  // Uji encoder WAV PCM16 16kHz (kompatibel Vosk & Whisper)
  const sintaAudio = load('src/lib/sinta-audio.ts', {});
  const ds = sintaAudio.downsampleLinear(new Float32Array(480), 48000, 16000);
  assert.equal(ds.length, 160, '48kHz -> 16kHz downsamples 3:1');
  const wavBuf = sintaAudio.encodeWavPcm16Buffer([new Float32Array(1600)], 16000, 16000);
  assert.equal(wavBuf.byteLength, 44 + 3200, 'WAV header 44B + 1600*2B PCM16');
  const wavHdr = Buffer.from(wavBuf, 0, 12).toString('ascii');
  assert.equal(wavHdr.slice(0, 4), 'RIFF');
  assert.equal(wavHdr.slice(8, 12), 'WAVE');

  const sintaHooks = hooks();
  const sintaCalls = [];
  let sintaReply = deferred();
  let currentRole = 'mahasiswa';
  const loadSinta = (reactApi, overrides = {}, globals = {}) => load('src/components/sinta/sinta-assistant.tsx', {
    react: reactApi,
    'next/image': { default: props => ({ type: 'img', props }) },
    'next/navigation': { usePathname: () => '/dashboard' },
    '@/lib/utils': { cn: (...parts) => parts.filter(Boolean).join(' ') },
    '@/lib/user-profile': { useUserProfile: () => ({ profile: { role: currentRole } }) },
    '@/components/auth/role-gate': { STAFF_ROLES: ['admin', 'dosen'] },
    '@/lib/sinta-frames': sintaFrames,
    '@/lib/sinta-audio': { startSintaMicRecorder() { return Promise.reject(new Error('no mic in node')); } },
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
  const sintaImgSrc = () => find(renderSinta(), node => typeof node.props?.src === 'string' && node.props.src.startsWith('/sinta/')).props.src;
  assert.match(sintaImgSrc(), /^\/sinta\/frames\/sinta_/, 'Open panel during greeting must render expression frame, not idle loop');
  const draft = value => find(renderSinta(), node => node.props?.id === 'sinta-question').props.onChange({ target: { value } });
  const send = () => find(renderSinta(), node => node.type === 'form').props.onSubmit({ preventDefault() {} });
  draft('Tombol unduh ringkasan itu apa?'); send(); send();
  assert.match(sintaImgSrc(), /^\/sinta\/frames\/sinta_/, 'Open panel while loading must render thinking frame, not idle loop');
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
  draft('x'.repeat(1001)); send(); assert.equal(sintaCalls.length, 3);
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
  assert.equal(find(renderAudioSinta(), node => typeof node.props?.src === 'string' && node.props.src.startsWith('/sinta/')).props.src, '/sinta/frames/sinta_0046.webp');
  audioReply = deferred(); sendAudioAsk();
  audioReply.resolve({ source: 'bank', entry_id: 'one_seg', domain: 'sinta', route: '*', title: 'One', category: 'guide', markdown: 'Satu', spoken_text: 'Satu', audio_url: '/sinta/audio/one.mp3', duration_ms: 4000, segments: [segs[0]], visemes: vis, related: [] });
  await flush();
  assert.ok(nextFrame, 'Single-segment audio playback must schedule requestAnimationFrame');
  nextFrame();
  assert.equal(elapsedSamples[1], 200, 'Single-segment audio must not produce NaN elapsedMs');
  audioHooks.unmount();

  const apiSource = fs.readFileSync('src/lib/api.ts', 'utf8');
  assert.match(apiSource, /signal: options\?\.signal/);
  console.log('PASS metric animation/placeholder/reduced-motion/cleanup, active-model points cancellation, independent loading/retry, stale-response cancellation, dynamic cluster labels/table, Tanya Sinta role-gate/frames/ask/stop/retry');
}
main().catch(error => { console.error(error); process.exitCode = 1; });

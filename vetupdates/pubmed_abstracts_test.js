(function() {

// =============================================================================
// Test Runner & UI
// =============================================================================

let activeTest = null;
let suiteDefs = [];
const registerSuites = defs => {
  suiteDefs = defs;
};

const formatVal = v => {
  if (typeof v === 'string') return JSON.stringify(v);
  if (v === null || v === undefined || typeof v !== 'object') return String(v);
  try {
    return JSON.stringify(v);
  } catch (_) {
    return String(v);
  }
};

const appendLogRow = (cls, contentEl) => {
  if (activeTest == null) return;
  const row = document.createElement('div');
  row.className = 'log-row';
  const tag = document.createElement('div');
  tag.className = `log-tag ${cls}`;
  row.appendChild(tag);
  row.appendChild(contentEl);
  activeTest.logsEl.appendChild(row);
};

const logImpl = (fn, cls, ...args) => {
  fn(...args);
  if (activeTest == null) return;
  if (cls === 'warn') activeTest.warnings += 1;
  if (cls === 'error') activeTest.failures += 1;
  const msg = document.createElement('div');
  msg.className = 'log-msg';
  msg.textContent = args.map(a => typeof a === 'string' ? a : formatVal(a)).join(' ');
  appendLogRow(cls, msg);
};

const win = (...args) => logImpl(console.log, 'win', ...args);
const log = (...args) => logImpl(console.log, 'info', ...args);
const warn = (...args) => logImpl(console.warn, 'warn', ...args);
const error = (...args) => logImpl(console.error, 'error', ...args);

const test = (act, exp, ...args) => {
  if (activeTest != null) activeTest.assertions += 1;
  if (act !== exp) {
    console.error('Test failed. Expected', exp, 'but found', act, ...args);
    if (activeTest == null) return;
    activeTest.failures += 1;
    const diff = document.createElement('div');
    diff.className = 'log-msg assert-diff';

    const makeLine = (label, valText, valCls) => {
      const line = document.createElement('div');
      line.className = 'assert-line';
      const lbl = document.createElement('span');
      lbl.className = 'assert-label';
      lbl.textContent = label;
      const val = document.createElement('span');
      val.className = valCls;
      val.textContent = valText;
      line.appendChild(lbl);
      line.appendChild(val);
      return line;
    };

    diff.appendChild(makeLine('expected: ', formatVal(exp), 'assert-exp'));
    diff.appendChild(makeLine('actual:   ', formatVal(act), 'assert-act'));
    if (args.length > 0) {
      const ctx = args.map(a => typeof a === 'string' ? a : formatVal(a)).join(' ');
      diff.appendChild(makeLine('context:  ', ctx, 'assert-ctx'));
    }
    appendLogRow('error', diff);
  }
};

const wait = () => new Promise(resolve => window.setTimeout(resolve, 0));
const fmtSec = ms => `${(ms / 1000).toFixed(2)}s`;

let suites = [];
let isRunning = false;
let runStartMs = 0;
let runElapsedMs = 0;
let elapsedTimer = null;
let ui = null;

const setExpanded = (entry, expanded) => {
  entry.expanded = expanded;
  entry.rowEl.classList.toggle('expanded', expanded);
  entry.caretEl.textContent = expanded ? '▾' : '▸';
};

const renderTestRow = entry => {
  entry.rowEl.classList.remove(
      'status-wait', 'status-run', 'status-pass', 'status-fail');
  entry.rowEl.classList.add(`status-${entry.status}`);

  entry.badgeEl.className = `test-badge badge-${entry.status}`;
  entry.badgeEl.textContent = entry.status.toUpperCase();

  entry.assertionsEl.textContent =
      entry.status === 'wait'
          ? ''
          : `${entry.assertions} assertion${entry.assertions === 1 ? '' : 's'}`;
  entry.durationEl.textContent =
      entry.durationMs == null ? '' : fmtSec(entry.durationMs);
};

const renderSuiteMeta = suite => {
  let passed = 0;
  let failed = 0;
  let totalMs = 0;
  let hasDuration = false;
  for (const t of suite.tests) {
    if (t.status === 'pass') passed += 1;
    if (t.status === 'fail') failed += 1;
    if (t.durationMs != null) {
      totalMs += t.durationMs;
      hasDuration = true;
    }
  }
  suite.cardEl.classList.toggle('no-failures', failed === 0);
  const parts = [`${passed}/${suite.tests.length} passed`];
  if (failed > 0) parts.push(`${failed} failed`);
  if (hasDuration) parts.push(fmtSec(totalMs));
  suite.metaEl.textContent = parts.join(' | ');
};

const updateSummary = () => {
  let total = 0;
  let passed = 0;
  let failed = 0;
  let done = 0;
  let assertions = 0;

  for (const suite of suites) {
    renderSuiteMeta(suite);
    for (const t of suite.tests) {
      total += 1;
      assertions += t.assertions;
      if (t.status === 'pass') {
        passed += 1;
        done += 1;
      } else if (t.status === 'fail') {
        failed += 1;
        done += 1;
      }
    }
  }

  let overall = 'idle';
  if (isRunning) {
    overall = 'running';
  } else if (failed > 0) {
    overall = 'fail';
  } else if (done > 0) {
    overall = 'pass';
  }

  ui.overallStatus.className = `status-pill status-${overall}`;
  ui.overallStatus.textContent = overall.toUpperCase();
  ui.statPassed.textContent = `${passed}/${total} passed`;
  ui.statFailed.textContent = `${failed} failed`;
  ui.statFailed.className =
      failed > 0 ? 'stat-item stat-fail' : 'stat-item stat-muted';
  ui.statAssertions.textContent =
      `${assertions} assertion${assertions === 1 ? '' : 's'}`;
  ui.statElapsed.textContent = fmtSec(runElapsedMs);

  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  ui.progressFill.style.width = `${pct}%`;
  ui.progressFill.className = 'progress-fill';
  if (overall === 'pass') ui.progressFill.classList.add('status-pass');
  if (overall === 'fail') ui.progressFill.classList.add('status-fail');

  const showEmptyFailed = ui.toggleFailedOnly.checked && failed === 0;
  ui.emptyFailedMsg.style.display = showEmptyFailed ? 'block' : 'none';
};

const setControlsDisabled = disabled => {
  ui.btnRunAll.disabled = disabled;
  ui.btnRunUnit.disabled = disabled;
  ui.btnRunIntegration.disabled = disabled;
  ui.btnClearCache.disabled = disabled;
  for (const suite of suites) {
    for (const t of suite.tests) {
      t.runBtnEl.disabled = disabled;
    }
  }
};

const resetTestEntry = entry => {
  entry.status = 'wait';
  entry.assertions = 0;
  entry.failures = 0;
  entry.warnings = 0;
  entry.durationMs = null;
  entry.logsEl.textContent = '';
  setExpanded(entry, false);
  renderTestRow(entry);
};

const runSingleTest = async entry => {
  entry.status = 'run';
  entry.assertions = 0;
  entry.failures = 0;
  entry.warnings = 0;
  entry.durationMs = null;
  entry.logsEl.textContent = '';
  renderTestRow(entry);
  updateSummary();
  await wait();

  activeTest = entry;
  const t0 = performance.now();
  try {
    await entry.fn();
  } catch (e) {
    error('Uncaught exception:', e?.stack ?? String(e));
  }
  entry.durationMs = performance.now() - t0;

  if (entry.failures === 0) {
    entry.status = 'pass';
    win(`Passed (${entry.assertions} assertions, ${fmtSec(entry.durationMs)})`);
  } else {
    entry.status = 'fail';
  }
  activeTest = null;

  setExpanded(entry, entry.failures > 0 || entry.warnings > 0);
  renderTestRow(entry);
  updateSummary();
  await wait();
};

const withRunLock = async fn => {
  if (isRunning) return;
  isRunning = true;
  setControlsDisabled(true);
  runStartMs = performance.now();
  runElapsedMs = 0;
  updateSummary();
  elapsedTimer = window.setInterval(() => {
    runElapsedMs = performance.now() - runStartMs;
    ui.statElapsed.textContent = fmtSec(runElapsedMs);
  }, 100);
  try {
    await fn();
  } finally {
    window.clearInterval(elapsedTimer);
    elapsedTimer = null;
    runElapsedMs = performance.now() - runStartMs;
    isRunning = false;
    setControlsDisabled(false);
    updateSummary();
  }
};

const runSuites = async (targetSuites, {clearCacheFirst = false} = {}) => {
  await withRunLock(async () => {
    for (const suite of targetSuites) {
      for (const entry of suite.tests) {
        resetTestEntry(entry);
      }
    }
    updateSummary();
    await wait();

    if (clearCacheFirst) {
      console.log('Clearing cache');
      window.localStorage.clear();
      await wait();
    }

    for (const suite of targetSuites) {
      if (suite.clearCacheBefore && !clearCacheFirst) {
        console.log('Clearing cache');
        window.localStorage.clear();
        await wait();
      }
      for (const entry of suite.tests) {
        await runSingleTest(entry);
      }
    }
  });
};

const buildSuitesDom = filterSubstr => {
  const filterLower = (filterSubstr ?? '').trim().toLowerCase();
  ui.suitesEl.textContent = '';
  suites = [];

  if (filterLower.length > 0) {
    ui.filterBanner.textContent = `Filter: "${filterSubstr.trim()}"`;
    ui.filterBanner.style.display = 'block';
  } else {
    ui.filterBanner.style.display = 'none';
  }

  for (const def of suiteDefs) {
    const matchedTests = def.tests.filter(
        t => filterLower.length === 0 ||
            t.name.toLowerCase().includes(filterLower));
    if (matchedTests.length === 0) continue;

    const cardEl = document.createElement('div');
    cardEl.className = 'suite-card no-failures';
    cardEl.dataset.suiteId = def.id;

    const headerEl = document.createElement('div');
    headerEl.className = 'suite-header';
    const titleEl = document.createElement('div');
    titleEl.className = 'suite-title';
    titleEl.textContent = def.title;
    const metaEl = document.createElement('div');
    metaEl.className = 'suite-meta';
    headerEl.appendChild(titleEl);
    headerEl.appendChild(metaEl);
    cardEl.appendChild(headerEl);

    const testsEl = document.createElement('div');
    testsEl.className = 'suite-tests';
    cardEl.appendChild(testsEl);

    const suiteObj = {
      id: def.id,
      title: def.title,
      kind: def.kind,
      clearCacheBefore: def.clearCacheBefore,
      cardEl,
      metaEl,
      tests: [],
    };

    for (const testDef of matchedTests) {
      const rowEl = document.createElement('div');
      rowEl.className = 'test-row status-wait';

      const testHeaderEl = document.createElement('div');
      testHeaderEl.className = 'test-header';

      const caretEl = document.createElement('span');
      caretEl.className = 'test-caret';
      caretEl.textContent = '▸';

      const badgeEl = document.createElement('span');
      badgeEl.className = 'test-badge badge-wait';
      badgeEl.textContent = 'WAIT';

      const nameEl = document.createElement('span');
      nameEl.className = 'test-name';
      nameEl.textContent = testDef.name;

      const assertionsEl = document.createElement('span');
      assertionsEl.className = 'test-assertions';

      const durationEl = document.createElement('span');
      durationEl.className = 'test-duration';

      const runBtnEl = document.createElement('button');
      runBtnEl.className = 'btn-run-one';
      runBtnEl.title = `Run ${testDef.name}`;
      runBtnEl.textContent = '▶';

      testHeaderEl.appendChild(caretEl);
      testHeaderEl.appendChild(badgeEl);
      testHeaderEl.appendChild(nameEl);
      testHeaderEl.appendChild(assertionsEl);
      testHeaderEl.appendChild(durationEl);
      testHeaderEl.appendChild(runBtnEl);

      const logsEl = document.createElement('div');
      logsEl.className = 'test-logs';

      rowEl.appendChild(testHeaderEl);
      rowEl.appendChild(logsEl);
      testsEl.appendChild(rowEl);

      const entry = {
        name: testDef.name,
        fn: testDef.fn,
        status: 'wait',
        assertions: 0,
        failures: 0,
        warnings: 0,
        durationMs: null,
        expanded: false,
        rowEl,
        caretEl,
        badgeEl,
        assertionsEl,
        durationEl,
        runBtnEl,
        logsEl,
      };

      testHeaderEl.addEventListener('click', () => {
        setExpanded(entry, !entry.expanded);
      });
      runBtnEl.addEventListener('click', e => {
        e.stopPropagation();
        withRunLock(() => runSingleTest(entry));
      });

      suiteObj.tests.push(entry);
    }

    suites.push(suiteObj);
    ui.suitesEl.appendChild(cardEl);
  }
};

const init = async () => {
  ui = {
    overallStatus: document.getElementById('overall-status'),
    statPassed: document.getElementById('stat-passed'),
    statFailed: document.getElementById('stat-failed'),
    statAssertions: document.getElementById('stat-assertions'),
    statElapsed: document.getElementById('stat-elapsed'),
    progressFill: document.getElementById('progress-fill'),
    filterBanner: document.getElementById('filter-banner'),
    suitesEl: document.getElementById('suites'),
    emptyFailedMsg: document.getElementById('empty-failed-msg'),
    btnRunAll: document.getElementById('btn-run-all'),
    btnRunUnit: document.getElementById('btn-run-unit'),
    btnRunIntegration: document.getElementById('btn-run-integration'),
    btnClearCache: document.getElementById('btn-clear-cache'),
    toggleFailedOnly: document.getElementById('toggle-failed-only'),
  };

  const params = new URLSearchParams(window.location.search);
  const filterParam = params.get('filter') ?? '';
  buildSuitesDom(filterParam);
  updateSummary();

  ui.btnRunAll.addEventListener('click', () => {
    runSuites(suites, {clearCacheFirst: true});
  });
  ui.btnRunUnit.addEventListener('click', () => {
    runSuites(suites.filter(s => s.kind === 'unit'));
  });
  ui.btnRunIntegration.addEventListener('click', () => {
    runSuites(suites.filter(s => s.kind === 'integration'));
  });
  ui.btnClearCache.addEventListener('click', () => {
    if (isRunning) return;
    console.log('Clearing cache');
    window.localStorage.clear();
  });
  ui.toggleFailedOnly.addEventListener('change', () => {
    ui.suitesEl.classList.toggle('failed-only', ui.toggleFailedOnly.checked);
    updateSummary();
  });

  if (params.has('unit')) {
    await runSuites(suites.filter(s => s.kind === 'unit'));
  } else if (params.has('integration')) {
    await runSuites(suites.filter(s => s.kind === 'integration'));
  } else {
    await runSuites(suites, {clearCacheFirst: true});
  }
};

window.addEventListener('load', init);

// =============================================================================
// Tests
// =============================================================================

console.log(pubmedExports, searchExports);
const {
  kLink,
  Cache,
  Xml,
  RequestBatcher,
  RateLimiter,
  escapeString,
  unescapeString,
  cleanAlphanum,
  cleanJournalName,
  Article,
  ArticleId,
  deserializeArticle,
  esummaryJsonToArticleIds,
  esummaryJsonToMap,
  identifyIdKind,
  kIdKind_PMID,
  kIdKind_PMCID,
  kIdKind_DOI,
  asyncPubMedGetArticleFromPmid,
  asyncPubMedGetArticleFromPmcid,
  asyncPubMedConvertId,
  asyncGetFilledArticleId,
  asyncPubMedSearchTitle,
} = pubmedExports;

const {
  apiForSite,
  encodeIdQuery,
  encodeTextQuery,
  encodeDateQuery,
  cleanMetadata,
  cleanTitle,
  removeThe,
  cleanAlphanum: searchCleanAlphanum,
  fixCase: searchFixCase,
  isMajorTag,
  getMajorTags,
  metadataRequest,
  getIdsRequest,
  searchRequest,
  advancedSearchRequest,
} = searchExports;

const stringEscapingTest = () => {
  // Basics.
  test(escapeString('abc\tdef\nghi\t\\\\\\'), 'abc\\tdef\\nghi\\t\\\\\\\\\\\\');
  test(
      unescapeString('abc\\tdef\\nghi\\t\\\\\\\\\\\\'),
      'abc\tdef\nghi\t\\\\\\');

  // Edge cases.
  test(unescapeString('\\'), '\\');
  test(unescapeString('n'), 'n');
  test(unescapeString('t'), 't');
  test(unescapeString('\\a'), '\\a');
  test(unescapeString('\\a\n\t\\'), '\\a\n\t\\');

  // Fuzz tests.
  const fuzzChars = ['\\', '\n', '\t', 'n', 't', 'a'];
  for (let i = 0; i < 1000; ++i) {
    let s = '';
    for (let j = 0; j < 1000; ++j) {
      s += fuzzChars[Math.floor(Math.random() * fuzzChars.length)];
    }
    const e = escapeString(s);
    test(e.indexOf('\n'), -1);
    test(e.indexOf('\t'), -1);
    test(unescapeString(e), s);
  }
};

const articleSerializationTest = () => {
  const runTest = (...args) => {
    const article = new Article(...args);
    const s = article.serialize();
    const article2 = deserializeArticle(s);
    test(JSON.stringify(article2), JSON.stringify(article));
  };
  runTest(
      kIdKind_PMID, false, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author', []);
  runTest(
      kIdKind_PMCID, true, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b']]);
  runTest(
      kIdKind_PMID, true, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b'], ['c', 'd']]);
  runTest(
      kIdKind_PMCID, false, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b'], ['c', 'd'], ['e', 'f']]);
  runTest(
      null, true, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b']]);
  runTest(
      kIdKind_PMCID, null, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, null, 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, 'id', null, 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, 'id', 'doi', null, 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, 'id', 'doi', 'title', null, 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, 'id', 'doi', 'title', 'authors', null,
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, 'id', 'doi', 'title', 'authors', 'journal name',
      null, 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author', [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', null, 'pub\tdate', 'epud\ndate', 'cite\\author',
      [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', null, 'epud\ndate', 'cite\\author',
      [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', null, 'cite\\author', [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', null, [['a', 'b']]);
  runTest(
      kIdKind_PMCID, true, 'id', 'doi', 'title', 'authors', 'journal name',
      'journal abbr', 'issue', 'pub\tdate', 'epud\ndate', 'cite\\author', null);
  runTest(
      null, null, null, null, null, null, null, null, null, null, null, null,
      null);
};

const identifyIdKindTest = () => {
  test(identifyIdKind('1234'), kIdKind_PMID);
  test(identifyIdKind('PMC1234'), kIdKind_PMCID);
  test(identifyIdKind('pmc1234'), kIdKind_PMCID);
  test(identifyIdKind('123/456'), kIdKind_DOI);
  test(identifyIdKind('abc/def'), kIdKind_DOI);
  test(identifyIdKind('https://doi.org/10.1111/jvim.12364'), kIdKind_DOI);
  test(identifyIdKind('asdlkjf'), null);
  test(identifyIdKind('9283\\2033'), null);
  test(identifyIdKind('12.34'), null);
  test(identifyIdKind('some title with a / in it'), null);
  test(identifyIdKind(''), null);
  test(identifyIdKind('PMC'), null);
  test(identifyIdKind('123abc'), null);
};

const esummaryJsonToArticleIdsTest = () => {
  const checkAid = (act, pmid, pmcid, doi) => {
    test(act.pmid, pmid);
    test(act.pmcid, pmcid);
    test(act.doi, doi);
  };

  // PubMed esummary shape: 'pmc' takes precedence, malformed 'pmcid' ignored.
  const pubmedJson = JSON.stringify({
    result: {
      uids: ['111', '222'],
      '111': {
        articleids: [
          {idtype: 'pubmed', value: '111'},
          {idtype: 'pmc', value: 'PMC12345'},
          {idtype: 'pmcid', value: 'pmc-id: PMC12345;'},
          {idtype: 'doi', value: '10.1000/ABC'},
        ],
      },
      '222': {
        articleids: [
          {idtype: 'pubmed', value: '222'},
          {idtype: 'pmcid', value: 'pmc-id: PMC99999;'},
          {idtype: 'doi', value: ''},
        ],
      },
    },
  });
  const pubmedAids = esummaryJsonToArticleIds(pubmedJson);
  test(pubmedAids.length, 2);
  checkAid(pubmedAids[0], '111', '12345', '10.1000/abc');
  checkAid(pubmedAids[1], '222', null, null);

  // PMC esummary shape: 'pmid', bare 'pmcid', 'doi'.
  const pmcJson = JSON.stringify({
    result: {
      uids: ['12345'],
      '12345': {
        articleids: [
          {idtype: 'pmid', value: '111'},
          {idtype: 'pmcid', value: 'PMC12345'},
          {idtype: 'doi', value: 'https://doi.org/10.1000/XYZ'},
        ],
      },
    },
  });
  const pmcAids = esummaryJsonToArticleIds(pmcJson);
  test(pmcAids.length, 1);
  checkAid(pmcAids[0], '111', '12345', '10.1000/xyz');

  // Errors, missing articleids, empty/null values, missing result/uids.
  const edgeJson = JSON.stringify({
    result: {
      uids: ['1', '2', '3', '4'],
      '1': {error: 'cannot get document summary'},
      '2': {},
      '3': {
        articleids: [
          {idtype: 'pubmed', value: ''},
          {idtype: 'pmc', value: null},
          {idtype: 'doi', value: '10.1000/only-doi'},
        ],
      },
    },
  });
  const edgeAids = esummaryJsonToArticleIds(edgeJson);
  test(edgeAids.length, 1);
  checkAid(edgeAids[0], null, null, '10.1000/only-doi');
  test(esummaryJsonToArticleIds('{}').length, 0);
  test(esummaryJsonToArticleIds(JSON.stringify({result: {uids: []}})).length,
       0);

  // esummaryJsonToMap keying and null-key skipping.
  const byPmcid = esummaryJsonToMap(pubmedJson, aid => aid.pmcid);
  test(byPmcid.size, 1);
  test(byPmcid.has('12345'), true);
  checkAid(byPmcid.get('12345'), '111', '12345', '10.1000/abc');
  const byPmid = esummaryJsonToMap(pubmedJson, aid => aid.pmid);
  test(byPmid.size, 2);
  test(byPmid.get('222').pmcid, null);
};

const cleanAlphanumTest = () => {
  test(cleanAlphanum('  Hello,   World! 123--456. '), 'hello world 123 456');
  test(cleanAlphanum('A/B testing: (part 1)'), 'a b testing part 1');
  test(cleanAlphanum('Café résumé naïve über'), 'cafe resume naive uber');
  test(cleanAlphanum('e\u0301tude'), 'etude');
  test(cleanAlphanum('---'), '');
  test(cleanAlphanum(''), '');
  test(cleanAlphanum(null), '');
};

const cleanJournalNameTest = () => {
  test(
      cleanJournalName('Cerebral cortex (New York, N.Y. : 1991)'),
      'Cerebral Cortex');
  test(cleanJournalName('Journal of Foo: Bar'), 'Journal Of Foo');
  test(cleanJournalName('Journal of Foo (London, England)'), 'Journal Of Foo');
  test(cleanJournalName(''), '');
  test(cleanJournalName(null), '');
};

const cacheTest = async () => {
  class FakeStorage {
    constructor(maxEntries = Infinity) {
      this.map = new Map();
      this.maxEntries = maxEntries;
      this.setFailures = 0;
    }
    get length() { return this.map.size; }
    key(i) { return Array.from(this.map.keys())[i] ?? null; }
    getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
    setItem(k, v) {
      if (!this.map.has(k) && this.map.size >= this.maxEntries) {
        this.setFailures += 1;
        throw new Error('QuotaExceededError');
      }
      this.map.set(k, String(v));
    }
    removeItem(k) { this.map.delete(k); }
  }

  // Null storage passthrough.
  let nullCalls = 0;
  const nullCache = new Cache(null, 'NULL', 1);
  test(await nullCache.lookup('k', async () => `v${++nullCalls}`), 'v1');
  test(await nullCache.lookup('k', async () => `v${++nullCalls}`), 'v2');
  test(nullCalls, 2);

  // Hit/miss and TTL staleness boundary.
  const store = new FakeStorage();
  const c = new Cache(store, 'TEST', 2);
  let now = 1000000;
  c.nowSec = () => now;
  let calls = 0;
  test(await c.lookup('a', async () => `val_${++calls}`), 'val_1');
  test(calls, 1);
  test(await c.lookup('a', async () => `val_${++calls}`), 'val_1');
  test(calls, 1);

  const kWeekSec = 60 * 60 * 24 * 7;
  now += kWeekSec - 1;
  test(await c.lookup('a', async () => `val_${++calls}`), 'val_1');
  test(calls, 1);
  now += 1;
  test(await c.lookup('a', async () => `val_${++calls}`), 'val_2');
  test(calls, 2);
  test(await c.lookup('a', async () => `val_${++calls}`), 'val_2');
  test(calls, 2);

  // clean() eviction priority: other namespaces untouched, older version
  // evicted first, stale entries evicted, evictOldest fallback evicts oldest.
  const cleanStore = new FakeStorage();
  cleanStore.setItem('OTHERv1_keep', '100_other');
  cleanStore.setItem('unrelated', 'raw');
  cleanStore.setItem('NSv1_oldver', '1000000_old');
  cleanStore.setItem('NSv2_stale', '100000_stale');
  cleanStore.setItem('NSv2_oldest', '999900_oldest');
  cleanStore.setItem('NSv2_newer', '999999_newer');
  const cleanCache = new Cache(cleanStore, 'NS', 2);
  cleanCache.nowSec = () => 1000000;
  // Constructor ran clean(false) with real Date.now(); re-seed to test
  // controlled clock deterministically.
  cleanStore.map.clear();
  cleanStore.setItem('OTHERv1_keep', '100_other');
  cleanStore.setItem('unrelated', 'raw');
  cleanStore.setItem('NSv1_oldver', '1000000_old');
  cleanStore.setItem('NSv2_stale', `${1000000 - kWeekSec}_stale`);
  cleanStore.setItem('NSv2_oldest', '999900_oldest');
  cleanStore.setItem('NSv2_newer', '999999_newer');
  cleanCache.clean(true);
  test(cleanStore.getItem('NSv1_oldver'), null, 'old version evicted');
  test(cleanStore.getItem('NSv2_stale'), null, 'stale entry evicted');
  test(cleanStore.getItem('NSv2_oldest'), '999900_oldest',
       'fresh oldest kept when older/stale evicted');
  test(cleanStore.getItem('NSv2_newer'), '999999_newer', 'fresh newer kept');
  test(cleanStore.getItem('OTHERv1_keep'), '100_other', 'other ns untouched');
  test(cleanStore.getItem('unrelated'), 'raw', 'unrelated key untouched');

  // Now all owned keys are fresh and current version: clean(false) keeps all,
  // clean(true) evicts only the oldest owned key.
  cleanCache.clean(false);
  test(cleanStore.getItem('NSv2_oldest'), '999900_oldest');
  cleanCache.clean(true);
  test(cleanStore.getItem('NSv2_oldest'), null, 'oldest evicted on fallback');
  test(cleanStore.getItem('NSv2_newer'), '999999_newer', 'newer retained');
  test(cleanStore.getItem('OTHERv1_keep'), '100_other', 'other ns untouched');

  // Quota-exceeded setItem retry path.
  const quotaStore = new FakeStorage(2);
  const quotaCache = new Cache(quotaStore, 'Q', 1);
  let qNow = 500000;
  quotaCache.nowSec = () => qNow;
  test(await quotaCache.lookup('k1', async () => 'v1'), 'v1');
  qNow += 10;
  test(await quotaCache.lookup('k2', async () => 'v2'), 'v2');
  qNow += 10;
  test(quotaStore.length, 2);
  test(await quotaCache.lookup('k3', async () => 'v3'), 'v3');
  test(quotaStore.setFailures, 1, 'first setItem hit quota');
  test(quotaStore.getItem('Qv1_k1'), null, 'oldest evicted to make room');
  test(quotaStore.getItem('Qv1_k2') != null, true, 'newer entry kept');
  test(quotaStore.getItem('Qv1_k3'), `${qNow}_v3`, 'retry stored new entry');
};

const requestBatcherTest = async () => {
  // Debounce batching: multiple concurrent gets coalesce into 1 batch.
  const batches1 = [];
  const batcher1 = new RequestBatcher(
      async ids => {
        batches1.push(ids);
        return ids.map(id => [id, `res_${id}`]);
      },
      resp => new Map(resp));
  const r1 = await Promise.all([
    batcher1.get('a'),
    batcher1.get('b'),
    batcher1.get('c'),
  ]);
  test(batches1.length, 1);
  test(JSON.stringify(batches1[0]), JSON.stringify(['a', 'b', 'c']));
  test(JSON.stringify(r1), JSON.stringify(['res_a', 'res_b', 'res_c']));

  // Immediate chunking at kBatchLimit (30): 35 IDs -> batches of 30 and 5.
  const batches2 = [];
  const batcher2 = new RequestBatcher(
      async ids => {
        batches2.push(ids);
        return ids.map(id => [id, `v_${id}`]);
      },
      resp => new Map(resp));
  const ids35 = Array.from({length: 35}, (_, i) => `id${i}`);
  const r2 = await Promise.all(ids35.map(id => batcher2.get(id)));
  test(batches2.length, 2);
  test(batches2[0].length, 30);
  test(batches2[1].length, 5);
  test(r2.length, 35);
  test(r2[0], 'v_id0');
  test(r2[34], 'v_id34');

  // Duplicate IDs in the same batch both resolve to the same value.
  const batches3 = [];
  const batcher3 = new RequestBatcher(
      async ids => {
        batches3.push(ids);
        return [['dup', 'shared'], ['other', 'val']];
      },
      resp => new Map(resp));
  const r3 = await Promise.all([
    batcher3.get('dup'),
    batcher3.get('dup'),
    batcher3.get('other'),
  ]);
  test(batches3.length, 1);
  test(JSON.stringify(r3), JSON.stringify(['shared', 'shared', 'val']));

  // Partial results: missing ID rejects with 'No result'.
  const batcher4 = new RequestBatcher(
      async ids => [['ok', 'present']],
      resp => new Map(resp));
  const r4 = await Promise.allSettled([
    batcher4.get('ok'),
    batcher4.get('missing'),
  ]);
  test(r4[0].status, 'fulfilled');
  test(r4[0].value, 'present');
  test(r4[1].status, 'rejected');
  test(r4[1].reason, 'No result');

  // Error propagation: batchRequest throws -> all queued callers reject.
  const batcher5 = new RequestBatcher(
      async () => { throw 'batch_boom'; },
      resp => new Map(resp));
  const r5 = await Promise.allSettled([
    batcher5.get('x'),
    batcher5.get('y'),
  ]);
  test(r5[0].status, 'rejected');
  test(r5[0].reason, 'batch_boom');
  test(r5[1].status, 'rejected');
  test(r5[1].reason, 'batch_boom');
};

const rateLimiterTest = async () => {
  // Concurrent acquire() calls serialize in FIFO order and respect interval.
  const limiter = new RateLimiter(40);
  const order = [];
  const times = [];
  const start = Date.now();
  await Promise.all([0, 1, 2, 3].map(async i => {
    await limiter.acquire();
    order.push(i);
    times.push(Date.now());
  }));
  const elapsed = times[times.length - 1] - start;
  test(JSON.stringify(order), JSON.stringify([0, 1, 2, 3]), 'FIFO order');
  test(elapsed >= 100, true, `expected elapsed >= 100ms, got ${elapsed}ms`);
  for (let i = 1; i < times.length; ++i) {
    const gap = times[i] - times[i - 1];
    test(gap >= 30, true, `expected gap[${i}] >= 30ms, got ${gap}ms`);
  }

  // Dynamic interval getter is evaluated lazily on each acquire().
  let interval = 40;
  const dynamicLimiter = new RateLimiter(() => interval);
  await dynamicLimiter.acquire();
  const t0 = Date.now();
  await dynamicLimiter.acquire();
  const t1 = Date.now();
  test(t1 - t0 >= 30, true, `expected dynamic gap >= 30ms, got ${t1 - t0}ms`);
  interval = 0;
  const t2 = Date.now();
  await dynamicLimiter.acquire();
  const t3 = Date.now();
  test(t3 - t2 < 30, true, `expected 0ms interval to be fast, got ${t3 - t2}ms`);
};

const xmlTest = () => {
  test(Xml.parse(null), null);

  const raw =
      '<root id="r1">' +
      '<item a="1" b="x">first</item>' +
      '<item a="1" b="y">second</item>' +
      '<item a="1" b="x">third</item>' +
      '<other>alone</other>' +
      '</root>';
  const root = Xml.parse(raw);
  test(root != null, true);
  test(root.tag, 'root');
  test(root.attr('id'), 'r1');
  test(root.attr('missing'), null);

  // one() and all().
  test(root.all('item').length, 3);
  test(root.all('none').length, 0);
  test(root.one('item')?.text, 'first');
  test(root.one('item', 0)?.text, 'first');
  test(root.one('item', 1)?.text, 'second');
  test(root.one('item', 2)?.text, 'third');
  test(root.one('item', 3), null);
  test(root.one('missing'), null);

  // hasAllAttr(), oneWithAttr(), allWithAttr().
  const firstItem = root.one('item', 0);
  test(firstItem.hasAllAttr([['a', '1']]), true);
  test(firstItem.hasAllAttr([['a', '1'], ['b', 'x']]), true);
  test(firstItem.hasAllAttr([['a', '1'], ['b', 'y']]), false);

  test(root.allWithAttr('item', [['a', '1']]).length, 3);
  test(root.allWithAttr('item', [['a', '1'], ['b', 'x']]).length, 2);
  test(root.allWithAttr('item', [['a', '2']]).length, 0);

  test(root.oneWithAttr('item', [['a', '1'], ['b', 'x']])?.text, 'first');
  test(root.oneWithAttr('item', [['a', '1'], ['b', 'x']], 1)?.text, 'third');
  test(root.oneWithAttr('item', [['a', '1'], ['b', 'x']], 2), null);
  test(root.oneWithAttr('item', [['b', 'y']])?.text, 'second');

  // serialize() round-trip.
  const roundTrip = Xml.parse(root.serialize());
  test(roundTrip != null, true);
  test(roundTrip.tag, 'root');
  test(roundTrip.attr('id'), 'r1');
  test(roundTrip.all('item').length, 3);
  test(roundTrip.oneWithAttr('item', [['a', '1'], ['b', 'x']], 1)?.text,
       'third');
  test(roundTrip.one('other')?.text, 'alone');
};

const searchQueryEncodingTest = () => {
  test(apiForSite('https://example.com/api', 'V'),
       'https://example.com/api?s=V');
  test(apiForSite('https://example.com/api', 'R', 'q=dog'),
       'https://example.com/api?s=R&q=dog');

  test(encodeIdQuery('p', []), '');
  test(encodeIdQuery('p', ['123']), 'p=123');
  test(encodeIdQuery('p', ['123', '456']), 'p=123%2C456');

  test(encodeTextQuery('q', {value: ''}), '');
  test(encodeTextQuery('q', {value: 'Canine, Sepsis! 2024'}),
       'q=canine%2Csepsis%2C2024');

  test(encodeDateQuery('d', {valueAsNumber: NaN}), '');
  test(encodeDateQuery('d', {valueAsNumber: undefined}), '');
  const tsMs = Date.UTC(2024, 0, 1);
  test(encodeDateQuery('d', {valueAsNumber: tsMs}),
       'd=' + Math.floor(tsMs / 1000).toString(36));
};

const searchMetadataCleaningTest = () => {
  test(searchCleanAlphanum('  Hello, World! 123--456 '), 'hello world 123 456');
  test(searchCleanAlphanum(''), '');
  test(searchCleanAlphanum(null), '');

  test(searchFixCase('hELLo'), 'Hello');
  test(searchFixCase('a'), 'A');
  test(searchFixCase(''), '');

  test(cleanTitle('the journal of vet med'), 'The Journal Of Vet Med');
  test(cleanTitle('SINGLE'), 'Single');

  test(removeThe('The Veterinary Journal'), 'Veterinary Journal');
  test(removeThe('the cat'), 'cat');
  test(removeThe('THE DOG'), 'DOG');
  test(removeThe('Therapy'), 'Therapy');

  test(
      JSON.stringify(cleanMetadata(
          ['the zebra journal', 'alpha vet', 'The Beta Review'])),
      JSON.stringify(['Alpha Vet', 'The Beta Review', 'The Zebra Journal']));
};

const searchMajorTagsTest = () => {
  const vTags = getMajorTags('V');
  const rTags = getMajorTags('R');
  test(vTags instanceof Set, true);
  test(rTags instanceof Set, true);
  test(vTags.size > 0, true);
  test(rTags.size > 0, true);
  test(vTags.has('cardiovascular'), true);
  test(vTags.has('sepsis sirs mods'), true);
  test(rTags.has('ultrasound'), true);
  test(rTags.has('mri'), true);
  test(rTags.has('sepsis sirs mods'), false);

  test(isMajorTag('V', 'Cardiovascular'), true);
  test(isMajorTag('V', '  CPR  '), true);
  test(isMajorTag('V', 'some minor subtopic'), false);
  test(isMajorTag('R', 'MRI'), true);
  test(isMajorTag('R', '  Ultrasound '), true);
  test(isMajorTag('R', 'cpr'), false);
};

const allArticleIds = [
  // new ArticleId('20137004', '7167204', '10.1111/j.1748-5827.2009.00820.x'),
  // new ArticleId('24773159', '4857933', '10.1111/jvim.12364'),
  // new ArticleId('26806261', '4913655', '10.1111/jvim.13823'),
  // new ArticleId('27461721', '5108445', '10.1111/jvim.14357'),
  // new ArticleId('30244674', '6151903', '10.1186/s13054-018-2155-1'),
  // new ArticleId('31025713', '6849757', '10.1111/jsap.13000'),
  // new ArticleId('31681643', '6820433', '10.4103/jfmpc.jfmpc_669_19'),
  // new ArticleId('31758868', '6979111', '10.1111/jvim.15638'),
  // new ArticleId('34213593', '8249842', '10.1007/s00134-021-06454-7'),
  // new ArticleId('34446092', '8390082', '10.1186/s13054-021-03736-w'),
  // new ArticleId('35337333', '8957137', '10.1186/s13054-022-03908-2'),
  // new ArticleId('35337346', '8957156', '10.1186/s13054-022-03911-7'),
  // new ArticleId('35358303', '9202732', '10.1210/clinem/dgac201'),
  // new ArticleId('35505424', '9066729', '10.1186/s40575-022-00119-4'),
  // new ArticleId('35690953', '9188674', '10.1007/s00134-022-06749-3'),
  // new ArticleId('35759009', '9244137', '10.1007/s00134-022-06762-6'),

  new ArticleId('35513707', '9205826', '10.1007/s00134-022-06698-x'),
  new ArticleId('34232336', '8261815', '10.1007/s00134-021-06459-2'),
  new ArticleId('32157357', '7095206', '10.1007/s00134-020-05980-0'),
  new ArticleId('25586014', '4858088', '10.1111/jvim.12514'),
  new ArticleId('35118150', '8803749', '10.3389/fvets.2021.769588'),
  new ArticleId('33557078', '7913839', '10.3390/pathogens10020165'),
  new ArticleId('35546513', '9151489', '10.1111/jvim.16437'),
  new ArticleId('34751442', '8692219', '10.1111/jvim.16292'),
  new ArticleId('31471995', '6766526', '10.1111/jvim.15607'),
  new ArticleId('34307515', '8299062', '10.3389/fvets.2021.643800'),
  new ArticleId('33324703', '7725764', '10.3389/fvets.2020.596059'),
  new ArticleId('33263015', '7686579', '10.3389/fvets.2020.583342'),
  new ArticleId('33195623', '7642913', '10.3389/fvets.2020.588338'),
  new ArticleId('33195591', '7593405', '10.3389/fvets.2020.579933'),
  new ArticleId('33134360', '7572860', '10.3389/fvets.2020.579025'),
  new ArticleId('32668077', '7517852', '10.1111/jvim.15855'),
  new ArticleId('28557061', '5508344', '10.1111/jvim.14771'),
  new ArticleId('27527382', '5032886', '10.1111/jvim.14557'),
  new ArticleId('33959654', '8093391', '10.3389/fvets.2021.659960'),
  new ArticleId('33889604', '8056939', '10.3389/fvets.2021.623671'),
  new ArticleId('35209770', '9099157', '10.1177/1098612x221079708'),
  new ArticleId('35054400', '8778861', '10.3390/life12010007'),
  new ArticleId('32039252', '6985277', '10.3389/fvets.2019.00513'),
  new ArticleId('31297880', '6766487', '10.1111/jvim.15568'),
  new ArticleId('34777198', '8586553', '10.3389/fneur.2021.727569'),
  new ArticleId('34746284', '8563835', '10.3389/fvets.2021.744080'),
  new ArticleId('34434982', '8380830', '10.3389/fvets.2021.624833'),
  new ArticleId('34414228', '8368984', '10.3389/fvets.2021.701377'),
  new ArticleId('34395568', '8357988', '10.3389/fvets.2021.638104'),
  new ArticleId('34268347', '8275824', '10.3389/fvets.2021.668688'),
  new ArticleId('34124213', '8193042', '10.3389/fvets.2021.630643'),
  new ArticleId('34055944', '8155248', '10.3389/fvets.2021.625708'),
  new ArticleId('34026896', '8137965', '10.3389/fvets.2021.661660'),
  new ArticleId('33869319', '8044465', '10.3389/fvets.2021.639848'),
  new ArticleId('33778035', '7987676', '10.3389/fvets.2021.621696'),
  new ArticleId('33718468', '7947228', '10.3389/fvets.2021.622127'),
  new ArticleId('33553287', '7859481', '10.3389/fvets.2020.623227'),
  new ArticleId('30713845', '6345713', '10.3389/fvets.2018.00336'),
  new ArticleId('33159358', '7694857', '10.1111/jvim.15961'),
  new ArticleId('28553642', '5427076', '10.3389/fvets.2017.00068'),
  new ArticleId('34693806', '8723176', '10.1177/1098612x211021819'),
  new ArticleId('34693811', '8642168', '10.1177/1098612x211020162'),
  new ArticleId('34693805', '8723175', '10.1177/1098612x211030218'),
  new ArticleId('32676505', '7333565', '10.3389/fvets.2020.00320'),
  new ArticleId('30709617', '7185536', '10.1016/j.jvc.2018.12.003'),
  new ArticleId('36038712', '9422935', '10.1007/s00134-022-06850-7'),
  new ArticleId('25520834', '4267600', '10.1186/2052-0492-2-20'),
  new ArticleId('34705079', '8548866', '10.1007/s00134-021-06548-2'),
  new ArticleId('33585610', '7876065', '10.3389/fvets.2020.625361'),
  new ArticleId('34422108', '8373284', '10.1177/1751143720961245'),
  new ArticleId('30806496', '6430926', '10.1111/jvim.15454'),
  new ArticleId('35932335', '9362613', '10.1007/s00134-022-06761-7'),
  new ArticleId('31993446', '6971114', '10.3389/fvets.2019.00498'),
  new ArticleId('31313372', '6766488', '10.1111/jvim.15554'),
  new ArticleId('29171095', '5787212', '10.1111/jvim.14875'),
  new ArticleId('35054993', '8776148', '10.3390/ijms23020803'),
  new ArticleId('30547040', '6280561', '10.3389/fvets.2018.00291'),
  new ArticleId('35437786', '9321991', '10.1111/vsu.13810'),
  new ArticleId('34917673', '8669569', '10.3389/fvets.2021.792720'),
  new ArticleId('33521075', '7841008', '10.3389/fvets.2020.571368'),
  new ArticleId('34026881', '8138582', '10.3389/fvets.2021.571370'),
  new ArticleId('34018618', '8519146', '10.1111/jsap.13356'),
  new ArticleId('31275952', '6594359', '10.3389/fvets.2019.00197'),
  new ArticleId('32891439', '7467068', '10.1016/j.cvsm.2020.07.008'),
  new ArticleId('32851047', '7427442', '10.3389/fvets.2020.00487'),
  new ArticleId('30102417', '7166581', '10.1111/jsap.12911'),
  new ArticleId('29560359', '5845710', '10.3389/fvets.2018.00043'),
  new ArticleId('43193000', '13873505', '10.1111/jne.70361'),
  new ArticleId('43192104', '13873170', '10.2196/84687'),
  new ArticleId('43189520', '13864873', '10.3389/fvets.2026.1931952'),
  new ArticleId('30071148', null, '10.1111/vec.12749'),
  new ArticleId('35066488', null, '10.2460/ajvr.21.02.0030'),
  new ArticleId('999999999999', null, null),
  new ArticleId(null, '123456789', null),
  new ArticleId(null, null, '10.9999/nonexistent.doi.12345'),
];

const idConversionTest = async () => {
  const tests = [];
  const subtest = (inpAid, expAid) => {
    tests.push((async () => {
      const actAid = await asyncGetFilledArticleId(inpAid);
      test(actAid.pmid, expAid.pmid);
      test(actAid.pmcid, expAid.pmcid);
      test(actAid.doi, expAid.doi);
    })());
  };
  for (const aid of allArticleIds) {
    subtest(aid, aid);
    if (aid.pmid != null) subtest(new ArticleId(aid.pmid, null, null), aid);
    if (aid.pmcid != null) subtest(new ArticleId(null, aid.pmcid, null), aid);
    if (aid.doi != null) subtest(new ArticleId(null, null, aid.doi), aid);
  }
  tests.push((async () => {
    let err = null;
    try {
      await asyncPubMedConvertId('not an id');
    } catch (e) {
      err = e;
    }
    test(err, 'Bad ID (C)');
  })());
  tests.push((async () => {
    const aid = await asyncPubMedConvertId('PMC9205826');
    test(aid.pmid, '35513707');
    test(aid.pmcid, '9205826');
    test(aid.doi, '10.1007/s00134-022-06698-x');
  })());
  tests.push((async () => {
    const aid = await asyncPubMedConvertId('10.1007/S00134-022-06698-X');
    test(aid.pmid, '35513707');
    test(aid.pmcid, '9205826');
    test(aid.doi, '10.1007/s00134-022-06698-x');
  })());
  await Promise.all(tests);
};

const titleSearchTest = async () => {
  const expectPmid = async (title, expPmid) => {
    let art = null;
    try {
      art = await asyncPubMedSearchTitle(title);
    } catch (e) {
      test(e, `PMID ${expPmid}`, 'title:', title);
      return;
    }
    test(art.id, expPmid, 'title:', title);
  };
  const expectError = async (title, expErr) => {
    let err = null;
    try {
      const art = await asyncPubMedSearchTitle(title);
      err = `unexpected match ${art.id}`;
    } catch (e) {
      err = e;
    }
    test(err, expErr, 'title:', title);
  };

  // Exact match with altered casing and punctuation, plus Boolean operator.
  await expectPmid(
      'The Right-to-Try Does Not Apply to Brain Death', '43026399');
  await expectPmid(
      'THE RIGHT TO TRY DOES NOT APPLY TO BRAIN DEATH!', '43026399');

  // Diacritics.
  await expectPmid(
      'Guillain-Barré syndrome for the nonneurologist', '42971744');
  await expectPmid(
      'guillain barre syndrome for the nonneurologist', '42971744');

  // Unique substring fallback (Pass 2).
  await expectPmid('Right-to-Try Does Not Apply to Brain', '43026399');

  // Empty, punctuation-only, Boolean-only.
  await expectError('', 'No matches');
  await expectError('---', 'No matches');
  await expectError('and or not', 'No matches');

  // Nonexistent title.
  await expectError(
      'zzxqjv nonexistent veterinary title 987654321', 'No matches');

  // Broad / ambiguous title.
  await expectError('Oxygen therapy', 'Multiple matches');

  // Co-published exact-title duplicate (Pass 1 Multiple matches).
  await expectError(
      'Rapid Endovascular Hemorrhage Control in Trauma: Joint Position ' +
          'Statement from the American College of Surgeons Committee on ' +
          'Trauma and the Society of Interventional Radiology',
      'Multiple matches');
};

const kCharReplace = [
  ['\u2010', '-'],
  ['\u2012', '-'],
  ['\u2013', '-'],
  ['\u2014', '-'],
  ['\u2212', '-'],
  ['\u201c', '"'],
  ['\u201d', '"'],
  ['\u2018', '\''],
  ['\u2019', '\''],
];
const normalizeText = s => {
  s = s.toLowerCase();
  for (const [from, to] of kCharReplace) s = s.replaceAll(from, to);
  return s;
};

const textToArray = s => {
  const a = [];
  for (const c of s) a.push(c.charCodeAt(0));
  return a;
};

const compareText = (a, b) => {
  msg = '';
  a = normalizeText(a);
  b = normalizeText(b);
  if (a.length != b.length) {
    msg += `\n    Different lengths: ${a.length} vs ${b.length}`;
  }
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; ++i) {
    const ca = a.charCodeAt(i);
    const cb = b.charCodeAt(i);
    if (ca != cb) {
      msg += `\n    Mismatch at ${i}: ${a.charAt(i)} (\\u${
          ca.toString(16)}) vs ${b.charAt(i)} (\\u${cb.toString(16)})`;
    }
  }
  return msg;
};

const articleParsingTest = async () => {
  const tests = [];
  let total = 0;
  let diffDate = 0;
  let multiSect = 0;
  let sectTitle = 0;
  for (const aid of allArticleIds) {
    if (aid.pmid != null && aid.pmcid != null) {
      const t = (...args) => test(...args, 'PMID:', aid.pmid);
      const tt = (a, b) =>
          t(normalizeText(a), normalizeText(b), compareText(a, b));
      tests.push((async () => {
        const artPmid = await asyncPubMedGetArticleFromPmid(aid.pmid);
        t(artPmid.type, kIdKind_PMID);
        t(artPmid.id, aid.pmid);
        t(artPmid.doi, aid.doi);
        t(artPmid.getPrefixedId(), '' + aid.pmid);
        t(artPmid.getLink(), kLink + aid.pmid);
        t(artPmid.getCite(), artPmid.getCiteNoId() + `PMID: ${aid.pmid}.`);

        const artPmcid = await asyncPubMedGetArticleFromPmcid(aid.pmcid);
        t(artPmcid.type, kIdKind_PMCID);
        t(artPmcid.id, aid.pmcid);
        t(artPmcid.doi, aid.doi);
        t(artPmcid.getPrefixedId(), 'PMC' + aid.pmcid);
        t(artPmcid.getPrefixedId(), aid.prefixedPmcid());
        t(artPmcid.getLink(), kLink + aid.prefixedPmcid());
        t(artPmcid.getCite(),
          artPmcid.getCiteNoId() + `PMCID: PMC${aid.pmcid}.`);

        t(artPmcid.isPreprint, artPmid.isPreprint);
        tt(artPmcid.title, artPmid.title);
        tt(artPmcid.authors, artPmid.authors);
        t(artPmcid.journalName, artPmid.journalName);
        t(artPmcid.journalAbbr, artPmid.journalAbbr);
        t(artPmcid.issue, artPmid.issue);
        t(artPmcid.pubDate, artPmid.pubDate);
        t(artPmcid.epubDate, artPmid.epubDate);
        tt(artPmcid.citeAuthor, artPmid.citeAuthor);
        tt(artPmcid.getCiteNoId(), artPmid.getCiteNoId());
        t(artPmcid.getDateText(), artPmid.getDateText());

        t(artPmcid.abstract.length, artPmid.abstract.length);
        const len = Math.min(artPmcid.abstract.length, artPmid.abstract.length);
        let hasSectionTitles = false;
        for (let i = 0; i < len; ++i) {
          tt(artPmcid.abstract[i][0], artPmid.abstract[i][0]);
          tt(artPmcid.abstract[i][1], artPmid.abstract[i][1]);
          if (artPmid.abstract[i][0].length > 0) hasSectionTitles = true;
        }

        total += 1;
        if (artPmid.pubDate != artPmid.epubDate) diffDate += 1;
        if (len > 1) multiSect += 1;
        if (hasSectionTitles) sectTitle += 1;
      })());
    }
  }
  await Promise.all(tests);
  let poorCoverage = false;
  const l = (n, desc) => {
    (n == 0 ? warn : log)(`Tested ${n} ${desc}.`);
    if (n == 0) poorCoverage = true;
  };
  l(total, 'articles');
  l(diffDate, 'articles with different pub and epub dates');
  l(multiSect, 'articles with multiple abstract sections');
  l(sectTitle, 'articles with abstract section titles');
  if (poorCoverage) {
    warn(`Test coverage needs to be improved.`);
  } else {
    log(`Test coverage is good.`);
  }
};

const preprintTest = async () => {
  const url =
      `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed` +
      `&retmode=json&retmax=3` +
      `&term=pubstatusaheadofprint+AND+pubmed+pmc[sb]&${kPubMedApiSuffix}`;
  const resp = await fetch(url);
  const data = await resp.json();
  const pmids = data?.esearchresult?.idlist ?? [];
  test(pmids.length > 0, true, 'expected ahead-of-print PMIDs');
  let tested = 0;
  for (const pmid of pmids) {
    const aid = await asyncPubMedConvertId(pmid, kIdKind_PMID);
    if (aid?.pmcid == null) continue;
    const [artPmid, artPmcid] = await Promise.all([
      asyncPubMedGetArticleFromPmid(aid.pmid),
      asyncPubMedGetArticleFromPmcid(aid.pmcid),
    ]);
    test(artPmid?.isPreprint, true, aid, 'pmid');
    test(artPmcid?.isPreprint, true, aid, 'pmcid');
    test((artPmid?.epubDate ?? '') != '', true, aid, 'pmid epubDate');
    test((artPmcid?.epubDate ?? '') != '', true, aid, 'pmcid epubDate');
    tested += 1;
  }
  test(tested > 0, true, 'expected at least 1 preprint article with PMCID');
  log(`Tested ${tested} preprint articles.`);
};

const recentArticlesTest = async () => {
  const year = new Date().getFullYear();
  const fetchPmids = async y => {
    const url =
        `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed` +
        `&retmode=json&retmax=5` +
        `&term=${y}[dp]+AND+pubmed+pmc[sb]&${kPubMedApiSuffix}`;
    const resp = await fetch(url);
    const data = await resp.json();
    return data?.esearchresult?.idlist ?? [];
  };
  let pmids = await fetchPmids(year);
  if (pmids.length == 0) pmids = await fetchPmids(year - 1);
  test(pmids.length > 0, true, 'expected recent PMIDs');
  let tested = 0;
  for (const pmid of pmids) {
    const aid = await asyncPubMedConvertId(pmid, kIdKind_PMID);
    if (aid?.pmcid == null) continue;
    const [artPmid, artPmcid] = await Promise.all([
      asyncPubMedGetArticleFromPmid(aid.pmid),
      asyncPubMedGetArticleFromPmcid(aid.pmcid),
    ]);
    test(artPmid != null, true, aid, 'pmid');
    test(artPmcid != null, true, aid, 'pmcid');
    if (artPmid == null || artPmcid == null) continue;
    test(artPmid.doi, artPmcid.doi, aid, 'doi');
    test(
        cleanAlphanum(artPmid.title), cleanAlphanum(artPmcid.title), aid,
        'title');
    test(artPmid.authors != '', true, aid, 'pmid authors');
    test(artPmcid.authors != '', true, aid, 'pmcid authors');
    test(artPmid.journalAbbr != '', true, aid, 'pmid journalAbbr');
    test(artPmcid.journalAbbr != '', true, aid, 'pmcid journalAbbr');
    test(artPmid.pubDate != '', true, aid, 'pmid pubDate');
    test(artPmcid.pubDate != '', true, aid, 'pmcid pubDate');
    test(artPmid.epubDate != '', true, aid, 'pmid epubDate');
    test(artPmcid.epubDate != '', true, aid, 'pmcid epubDate');
    test(artPmid.isPreprint, artPmcid.isPreprint, aid, 'isPreprint');
    test(Array.isArray(artPmid.abstract), true, aid, 'pmid abstract');
    test(Array.isArray(artPmcid.abstract), true, aid, 'pmcid abstract');
    tested += 1;
  }
  test(tested > 0, true, 'expected at least 1 recent article with PMCID');
  log(`Tested ${tested} recent articles.`);
};

const vetupdatesSearchApiTest = async () => {
  const meta = await metadataRequest('V');
  test(Array.isArray(meta), true, 'metadataRequest returns array');
  test(meta.length, 2, 'metadataRequest returns [journals, tags]');
  const [journals, tags] = meta;
  test(Array.isArray(journals) && journals.length > 0, true,
       'journals non-empty');
  test(Array.isArray(tags) && tags.length > 0, true, 'tags non-empty');

  const searchRes =
      await searchRequest('V', encodeTextQuery('q', {value: 'sepsis'}));
  test(Array.isArray(searchRes), true, 'searchRequest returns array');
  test(searchRes.length > 0, true, 'searchRequest returns results');

  const advRes = await advancedSearchRequest(
      'V', [encodeTextQuery('t', {value: 'sepsis'})]);
  test(Array.isArray(advRes), true, 'advancedSearchRequest returns array');
  test(advRes.length > 0, true, 'advancedSearchRequest returns results');

  const knownPmid = String(searchRes[0]);
  const idsRes = await getIdsRequest('V', [knownPmid, '999999999999'], []);
  test(Array.isArray(idsRes), true, 'getIdsRequest returns array');
  test(idsRes.map(String).includes(knownPmid), true,
       'getIdsRequest includes known PMID');
  test(idsRes.map(String).includes('999999999999'), false,
       'getIdsRequest excludes nonexistent PMID');
};

const kIntegrationTests = [
  {name: 'idConversionTest', fn: idConversionTest},
  {name: 'titleSearchTest', fn: titleSearchTest},
  {name: 'articleParsingTest', fn: articleParsingTest},
  {name: 'preprintTest', fn: preprintTest},
  {name: 'recentArticlesTest', fn: recentArticlesTest},
];

const kSuiteDefs = [
  {
    id: 'unit-pubmed',
    title: 'Unit Tests (pubmed_abstracts.js)',
    kind: 'unit',
    clearCacheBefore: false,
    tests: [
      {name: 'stringEscapingTest', fn: stringEscapingTest},
      {name: 'articleSerializationTest', fn: articleSerializationTest},
      {name: 'identifyIdKindTest', fn: identifyIdKindTest},
      {name: 'esummaryJsonToArticleIdsTest', fn: esummaryJsonToArticleIdsTest},
      {name: 'cleanAlphanumTest', fn: cleanAlphanumTest},
      {name: 'cleanJournalNameTest', fn: cleanJournalNameTest},
      {name: 'cacheTest', fn: cacheTest},
      {name: 'requestBatcherTest', fn: requestBatcherTest},
      {name: 'rateLimiterTest', fn: rateLimiterTest},
      {name: 'xmlTest', fn: xmlTest},
    ],
  },
  {
    id: 'unit-search',
    title: 'Unit Tests (vetupdates_search.js)',
    kind: 'unit',
    clearCacheBefore: false,
    tests: [
      {name: 'searchQueryEncodingTest', fn: searchQueryEncodingTest},
      {name: 'searchMetadataCleaningTest', fn: searchMetadataCleaningTest},
      {name: 'searchMajorTagsTest', fn: searchMajorTagsTest},
    ],
  },
  {
    id: 'integration-uncached',
    title: 'Integration Tests (Uncached)',
    kind: 'integration',
    clearCacheBefore: true,
    tests: kIntegrationTests,
  },
  {
    id: 'integration-cached',
    title: 'Integration Tests (Cached)',
    kind: 'integration',
    clearCacheBefore: false,
    tests: kIntegrationTests,
  },
  {
    id: 'integration-search',
    title: 'Integration Tests (vetupdates_search.js)',
    kind: 'integration',
    clearCacheBefore: false,
    tests: [
      {name: 'vetupdatesSearchApiTest', fn: vetupdatesSearchApiTest},
    ],
  },
];

registerSuites(kSuiteDefs);
})();

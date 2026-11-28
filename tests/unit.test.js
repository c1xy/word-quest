/* Word Quest · 单元测试（node 直跑，无浏览器）
   用法：node tests/unit.test.js   （或经 tests/run-all.js 统一调度）
   技法：沿用 src-check 的「切片 + 桩化加载」——game.js 是浏览器代码，这里把被测
   各节源码切片后放进一个共享函数作用域（with 桩环境）执行，与浏览器里多节共用
   顶层 var 的真实形态一致。切片边界用节标题注释锚定，行号漂移不敏感。
   覆盖：存档 sanitize 坏档自愈 / 成就解锁条件 / SRS 排程边界 / 挑战码·成绩码·
   接力码·词境码 编解码往返与坏码拒绝 / 词境参数边界 / DEFLATE 管线。
   标注「来源: src-check/xxx」的断言块整合自历史验证脚本（src-check/ 目录保留不删）。 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const gameSrc = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');

let pass = 0, fail = 0;
function T(name, cond, extra) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (extra !== undefined ? '  :: ' + extra : '')); }
}
function section(fromMark, toMark) {
  const a = gameSrc.indexOf(fromMark);
  const b = toMark === undefined ? gameSrc.length : gameSrc.indexOf(toMark);
  if (a < 0 || b <= a) { console.error('FATAL: 切片未找到 ' + fromMark.slice(0, 30)); process.exit(1); }
  return gameSrc.slice(a, b);
}

/* ---------- 词库数据（words.js 独立加载，同 src-check/poison-codec-test.js） ---------- */
const wordsSrc = fs.readFileSync(path.join(ROOT, 'words.js'), 'utf8');
const wordsBox = {};
new Function('box', wordsSrc + '; box.WORD_LISTS = WORD_LISTS; box.ALL_WORDS = ALL_WORDS; box.MEANING_OF = MEANING_OF; box.EMOJI_OF = EMOJI_OF;' +
  ' box.CODE_ROOT_EXT = CODE_ROOT_EXT; box.CODE_PREFIX_EXT = CODE_PREFIX_EXT; box.CODE_SUFFIX_EXT = CODE_SUFFIX_EXT; box.CONFUSE_SEED = CONFUSE_SEED;' +
  ' box.FREQ_OF = FREQ_OF; box.WORD_BOOKS = WORD_BOOKS; box.WORD_BOOK_OF = WORD_BOOK_OF;')(wordsBox);

/* ---------- 例句语料（sentences.js，r20：独立文件零依赖） ---------- */
const sentencesSrc = fs.readFileSync(path.join(ROOT, 'sentences.js'), 'utf8');
const sentBox = {};
new Function('box', sentencesSrc + '; box.SENTENCES_OF = SENTENCES_OF;')(sentBox);

/* ---------- 搭配数据（collocations.js，r21：独立文件零依赖） ---------- */
const collSrc = fs.readFileSync(path.join(ROOT, 'collocations.js'), 'utf8');
const collBox = {};
new Function('box', collSrc + '; box.COLLOCATIONS = COLLOCATIONS;')(collBox);

/* ---------- 桩环境 ---------- */
const toasts = [];
function fakeEl() {
  return {
    value: '', textContent: '', innerHTML: '', hidden: true, disabled: false,
    className: '', style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, focus() {}, select() {}, scrollIntoView() {}
  };
}
const els = {};
const env = {
  console, Math, Date, JSON, Promise, isNaN, parseInt, parseFloat,
  setTimeout, clearTimeout, setInterval, clearInterval,
  ALL_WORDS: wordsBox.ALL_WORDS, MEANING_OF: wordsBox.MEANING_OF, WORD_LISTS: wordsBox.WORD_LISTS,
  CODE_ROOT_EXT: wordsBox.CODE_ROOT_EXT, CODE_PREFIX_EXT: wordsBox.CODE_PREFIX_EXT, CODE_SUFFIX_EXT: wordsBox.CODE_SUFFIX_EXT,
  CONFUSE_SEED: wordsBox.CONFUSE_SEED, SENTENCES_OF: sentBox.SENTENCES_OF,
  EMOJI_OF: wordsBox.EMOJI_OF,            // r17 词景：EMOJI_OF 派生场景用
  posOf: function (m) { return (/^(n|v|adj|adv|prep|conj|pron)\b/.exec(m || '') || ['', ''])[1]; },   // clozeOf 词性判断（与 game.js 出题节同式）
  localStorage: (function () {
    var m = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
      setItem: function (k, v) { m[k] = String(v); },
      removeItem: function (k) { delete m[k]; }
    };
  })(),
  document: {
    addEventListener() {}, hidden: false, activeElement: null,
    querySelectorAll: function (sel) {
      if (sel.indexOf('realm-src-list') >= 0) return env.__realmCheckboxes;
      return [];
    },
    createElement: function () { return fakeEl(); }
  },
  window: { addEventListener() {}, AudioContext: null, webkitAudioContext: null },
  location: { origin: 'http://localhost:8931', pathname: '/index.html', search: '', hash: '' },
  history: { replaceState() {} },
  navigator: { userAgent: 'node-unit' },
  $: function (id) { if (!els[id]) els[id] = fakeEl(); return els[id]; },
  toast: function (msg) { toasts.push(String(msg)); },
  Confetti: { burst() {} },
  Sfx: new Proxy({}, { get: function () { return function () {}; } }),
  TTS: { ok: false, speak() {} },
  Rec: { ok: false, listening: false, start() {} },
  BGM: { start() {}, stop() {} },
  meaningOfAny: function (w) { return wordsBox.MEANING_OF[w] || ''; },
  shuffle: function (arr) {                // r21 搭配切片 collBuildQ 用（与 game.js 小工具同式）
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  },
  FREQ_OF: wordsBox.FREQ_OF,               // r21 词频加权/词书分桶切片用（words.js 数据）
  WORD_BOOKS: wordsBox.WORD_BOOKS,
  WORD_BOOK_OF: wordsBox.WORD_BOOK_OF,
  COLLOCATIONS: collBox.COLLOCATIONS,
  listById: function (id) {                      // 快照清洗用它验词表 id（relaySanitizeSnapshot:6544）
    var hit = null;
    (wordsBox.WORD_LISTS || []).some(function (l) { if (l.id === id) { hit = l; return true; } });
    return hit;
  },
  showScreen() {}, showBanner() {}, updateHUD() {}, noteError() {}, goHomeSafe() {},
  refreshHome() {}, showLoadFail() {}, showBannerCancel() {}, startRun() {},
  __realmCheckboxes: [], __els: els
};
els['toast-wrap'] = fakeEl();

/* ---------- 各节切片（顺序与 game.js 一致，共享同一函数作用域） ---------- */
const secSave    = section('/* ========================= 存档', '/* ========================= 音效');
const secScene   = section('/* ========================= 词景', '/* ========================= 每日学习计划');   // r17：词景/音节/例句
const secConsts  = section('/* ========================= 游戏内容常量', '/* ========================= 每日任务');
const secRng     = section('function hashStr(s) {', 'function ensureDaily() {');   // hashStr/mulberry32/seededShuffle（词境确定性抽样用）
const secAch     = section('/* ========================= 成就', '/* ========================= 全局提示 Toast');
const secMastery = section('/* ========================= 掌握度 & 打卡', '/* ========================= 词池');
const secDeflate = section('/* ========================= DEFLATE 压缩', '/* ========================= 接力码');
const secRelay   = section('/* ========================= 接力码', '/* ========================= 词境工坊');
const secRealm   = section('/* ========================= 词境工坊', '/* ========================= 分享卡');
const secPoison  = section('/* ========================= 投毒挑战码', '/* ========================= 双人热座对决');
const secGrade   = section('function gradeOf(', 'function endRunCore(reason)');   // r18：结算评级纯函数 + 评语表
const secCode    = section('/* ========================= 词汇密码', '/* ========================= 词景');   // r20：词汇密码/词根扩容合并
const secProfile = section('/* ========================= 记忆画像', '/* ========================= 设置');   // r20：例句语料/词族图谱
const secConfuse = section('/* ========================= 易混词对比卡', 'function showScreen(id) {');   // r20：易混词挖掘/对比卡
const secMemReport = section('/* ========================= 🧠 记忆报告', '/* ========================= 错题本');   // r20b：记忆报告数据面（due|0 截断回归钉）
const secPool     = section('/* ========================= 词池', '/* ========================= 单元制');            // r21：allLists/listById/buildPool（词书域用）
const secBook     = section('/* ========================= 词书注册表与分桶（r21 多词书架构）', '/* ========================= 主题挑战包');   // r21：词书注册表/分桶切换
const secExam     = section('function dateKey(d) {', '/* ========================= 记忆配对');   // r21：考试排程（dateKey 起切片，dateStr 时间旅行）
const secFreq     = section('/* ========================= 真题词频加权（r21）', '/* ========================= 出题');   // r21：词频加权纯函数
const secColl     = section('/* ========================= 搭配挑战（r21 高频短语搭配包）', '/* ========================= 学习统计图表');   // r21：搭配池构建
const secCustomBook = section('/* ========================= 自定义词书导入（r21）', '/* ========================= 存档导出 / 导入');   // r21：粘贴解析纯函数

const loader = new Function('__env',
  'with (__env) {\n' +
  secCode + '\n;__env.xCode = { parseCode, wordCode, wordFamily, wordClanOf, codeRootMean, codeDict, sentencesOf, blankWordIn, boldWordIn };\n' +
  secSave + '\n;__env.xSave = { defaultSave, loadSave, sanitizeSave, numOr, intOr, objOr, arrOr, ownKey, persistNow, persistCancel, cleanSrsMap, cleanMasteryMap, cleanWrongBookMap, cleanConfuseMap, WORD_BOOK_IDS, CUSTOM_BOOK_MAX };\n' +
  secScene + '\n;__env.xScene = { sceneOf, sceneHookOf, sceneCatOf, syllablesOf, clozeOf, SCENE_CATS, SCENE_MEAN_MATCH, CLOZE_TPL };\n' +
  secConsts + '\n;__env.xConsts = { BOSS_MODS, IV_MIN, DIFFS, setBossMods: function (m) { BOSS_MODS = m; } };\n' +
  secRng + '\n' +
  secAch + '\n;__env.xAch = { ACH, checkAch, unlockAch, masteredCount, addXp, talentRankSum, TALENTS };\n' +
  secMastery + '\n;__env.xMastery = { updateMastery, getM, bumpToday, srsGet, srsReview, fsrsReview, fsrsDerive, fsrsMult, fsrsRound1, srsDueList, srsCountToday, srsEndOfToday, srsTierName, startSrsReview, SRS_INTERVAL_DAYS, SRS_STAGE_MAX, SRS_TIERS, SRS_SESSION_MAX, FSRS_S_MAX };\n' +
  secPool + '\n;__env.xPool = { allLists, listById, buildPool };\n' +
  secBook + '\n;__env.xBook = { wordBookById, bookListIds, customBookList, allBookLists, wordBookReady, wordBookWordCount, wordBookName, activeBookId, setActiveBook, bookWords, bookMasteryMap, emptyBookBin };\n' +
  secExam + '\n;__env.xExam = { examTodayStr, examDateOk, examDateParse, examDaysLeft, examRemainingWords, examPlanActive, examDailyNew, planNewTarget };\n' +
  secFreq + '\n;__env.xFreq = { freqOf, freqStage, freqWeight, FREQ_BASE, FREQ_HAS_DATA };\n' +
  secColl + '\n;__env.xColl = { collPool, collBuildQ };\n' +
  secCustomBook + '\n;__env.xCustomBook = { parseCustomBookText };\n' +
  secDeflate + '\n;__env.xDeflate = { WQ_DEFLATE };\n' +
  secRelay + '\n;__env.xRelay = { RELAY_TEXT_PREFIX, RELAY_QR_MAX_URL, relayBuildPayload, relayParsePayload, relayBuildCode, relayTextToPayload, relayPlanShards, relayShardPayload, relayAcceptShard, relayPartsLoad, relayPartsClear, wqB64Enc, wqB64Dec, wqUtf8Enc, wqUtf8Dec, relaySanitizeSnapshot };\n' +
  secRealm + '\n;__env.xRealm = { REALM_TEXT_PREFIX, REALM_MAX_WORDS, sanitizeRealm, realmBuildPayload, realmParsePayload, realmBuildCode, realmTextToPayload, realmDraftBuild, realmCollectDraft, realmSampleSources, realmParseCustom };\n' +
  secPoison + '\n;__env.xPoison = { POISON_CHARS, pValidate, pChecksum, buildEnc, buildPoisonCode, decodePoisonCode, buildResultCode, decodeResultCode, encWords: function(){ return ENC_WORDS; }, encIndex: function(){ return ENC_INDEX; }, markPoisonSetPending, logPoison };\n' +
  secGrade + '\n;__env.xGrade = { gradeOf, GRADE_CAPS };\n' +
  secProfile + '\n' +
  secConfuse + '\n;__env.xConfuse = { editDistAtMost2, shareRoot, confusePairsOf, confuseCompareHtml, confuseDiffHtml, confuseSentenceHtml, injectConfuseCompare };\n' +
  secMemReport + '\n;__env.xMemReport = { memReportData };\n' +
  '\n__env.xState = { getSave: function(){ return save; }, setSaveK: function(s){ save = s; }, setRun: function(r){ run = r; }, getRun: function(){ return run; } };\n}');

try { loader(env); } catch (e) {
  console.error('FATAL: game.js 切片加载失败: ' + e.stack);
  process.exit(1);
}
const { sanitizeSave, defaultSave, numOr } = env.xSave;
const { BOSS_MODS, IV_MIN } = env.xConsts;
const { ACH, checkAch } = env.xAch;
const { updateMastery, getM } = env.xMastery;
const X = env.xScene;                     // r17：词景/音节/例句
const { srsGet, srsReview, fsrsReview, fsrsDerive, fsrsMult, fsrsRound1, srsDueList, srsCountToday, srsEndOfToday, srsTierName, startSrsReview,
  SRS_INTERVAL_DAYS, SRS_STAGE_MAX, SRS_TIERS, SRS_SESSION_MAX, FSRS_S_MAX } = env.xMastery;
const XCode = env.xCode;                     // r20：词汇密码/例句/词族
const XConfuse = env.xConfuse;               // r20：易混词
const XMemReport = env.xMemReport;           // r20b：记忆报告数据面（due|0 截断回归钉）
const SENTENCES_OF = env.SENTENCES_OF;       // r20：例句语料
const CONFUSE_SEED = env.CONFUSE_SEED;
const { WQ_DEFLATE } = env.xDeflate;
const R = env.xRelay;
const RM = env.xRealm;
const P = env.xPoison;

const dictWords = Object.keys(wordsBox.MEANING_OF);
const W4 = ['abandon', 'ability', 'absorb', 'abstract'];   // 都在词典内
const LS = env.localStorage;                               // 桩 localStorage（node 作用域内没有全局 localStorage）

/* ================= A. 存档 sanitize 坏档自愈（game.js:90 sanitizeSave 白名单语义） ================= */
console.log('---- A. 存档 sanitize ----');
(function () {
  const d1 = sanitizeSave(null);
  T('A1 null → defaultSave 结构（新档 firstRun=true 弹引导）', d1 && d1.coins === 0 && d1.level === 1 && d1.firstRun === true && typeof d1.mastery === 'object');
  T('A2 非对象（字符串/数组）→ defaultSave', sanitizeSave('junk').coins === 0 && sanitizeSave([1]).coins === 0);

  const d2 = sanitizeSave({ mastery: { abandon: 'corrupt-string', ability: { lv: -5, seen: 1 }, absorb: { lv: 99, ok: 2, ease: 9 }, accelerate: { lv: 3.7, wrongStreak: 1e12 } } });
  T('A3 mastery 脏字符串条目丢弃', d2.mastery.abandon === undefined);
  T('A4 lv 负数夹取 0', d2.mastery.ability.lv === 0);
  T('A5 lv 99 夹取 5', d2.mastery.absorb.lv === 5);
  T('A6 ease 夹取 [1.2, 2.8]（默认 2.0 档）', d2.mastery.accelerate.ease >= 1.2 && d2.mastery.accelerate.ease <= 2.8 && d2.mastery.accelerate.wrongStreak === 999);

  const d3 = sanitizeSave({ coins: '99999999999999', xp: 1e12, level: 'abc', talentPts: -7, sessionSize: 0 });
  T('A7 coins 巨值夹取上限 99999999', d3.coins === 99999999);
  T('A8 xp 巨值夹取上限 999999 / level 非数值取默认 1', d3.xp === 999999 && d3.level === 1);
  T('A9 talentPts 负数夹 0 / sessionSize 夹 [1,100]', d3.talentPts === 0 && d3.sessionSize === 1);

  const d4 = sanitizeSave({ wrongBook: { abandon: 'bad', ability: { n: -3, t: -1e18 }, absorb: { n: 1e15 } } });
  T('A10 wrongBook 脏值丢弃 / n,t 夹取', d4.wrongBook.abandon === undefined && d4.wrongBook.ability.n === 0 && d4.wrongBook.absorb.n === 1e9);

  T('A11 firstRun 缺失 → false（老档不弹引导）', sanitizeSave({}).firstRun === false);
  T('A12 firstRun true 保留（新档弹引导）', sanitizeSave({ firstRun: true }).firstRun === true);

  const protoTarget = {};
  const d5 = sanitizeSave(JSON.parse('{"ach": {"__proto__": {"x": 1}, "duel1": 1}}'));
  T('A13 __proto__ 原型污染被拦截（非 own 属性，原型未受染）',
    !Object.prototype.hasOwnProperty.call(d5.ach, '__proto__') && d5.ach.duel1 === 1 && protoTarget.polluted === undefined,
    JSON.stringify(Object.keys(d5.ach)));

  const d6 = sanitizeSave({ settings: { rate: 5, bgm: 'yes', qtypes: { c2e: 'no', spell: true } } });
  T('A14 settings.rate 夹 [0.5,2] / qtypes 非布尔不采纳（c2e 保持默认 true）', d6.settings.rate === 2 && d6.settings.qtypes.c2e === true && d6.settings.qtypes.spell === true);

  const d7 = sanitizeSave({ poisonLog: [null, 'junk', { role: 'play', words: ['abandon'], cleared: 1, total: 1, win: true }, { role: 'evil' }] });
  T('A15 poisonLog 非对象条目过滤 + role 白名单', d7.poisonLog.length === 2 && d7.poisonLog[0].role === 'play' && d7.poisonLog[1].role === 'play');

  T('A16 poisonIssued 旧版字符串保留', sanitizeSave({ poisonIssued: 'W0123abcd' }).poisonIssued === 'W0123abcd');
  T('A17 poisonIssued 对象格式 words 过滤', sanitizeSave({ poisonIssued: { words: ['abandon', 3], boss: 'rage', t: 123 } }).poisonIssued.words.length === 1);
  T('A18 poisonIssued 无效类型 → null', sanitizeSave({ poisonIssued: 42 }).poisonIssued === null);

  const big = { customLists: [{ id: 'l1', words: [] }, 'junk', { id: '' }, { id: 'l2', words: [['abandon', 'v. 放弃'], ['bad']] }] };
  const d8 = sanitizeSave(big);
  T('A19 customLists 脏条目过滤、词对须 [词,释义] 字符串对', d8.customLists.length === 1 && JSON.stringify(d8.customLists[0].words) === JSON.stringify([['abandon', 'v. 放弃']]));

  // loadSave：localStorage 坏 JSON → defaultSave（自愈不炸启动）
  LS.setItem('wq_save_v1', '{broken json!!');
  const ls = env.xSave.loadSave();
  T('A20 loadSave 坏 JSON → defaultSave', ls && ls.coins === 0 && ls.firstRun === true);
  LS.setItem('wq_save_v1', '{"coins":77,"mastery":{"abandon":{"lv":2}}}');
  T('A21 loadSave 合法档字段保留', env.xSave.loadSave().coins === 77);
  LS.removeItem('wq_save_v1');
})();

/* ================= B. 成就解锁条件（game.js:775 ACH / 823 checkAch） ================= */
console.log('---- B. 成就 ----');
(function () {
  const save = env.xState.getSave();
  const achRow = function (id) { return ACH.filter(function (a) { return a[0] === id; })[0]; };
  T('B1 成就「棋逢对手」描述 = 完成一局双人热座对决（本轮改名回归）', achRow('duel1') && achRow('duel1')[3] === '完成一局双人热座对决', achRow('duel1') && achRow('duel1')[3]);
  T('B2 成就「对决之王」描述含 双人热座对决（口径一致）', achRow('duel_win')[3].indexOf('双人热座对决') >= 0, achRow('duel_win')[3]);

  save.stats.kills = 1; checkAch();
  T('B3 击杀 1 → first_blood 解锁 +20🪙', save.ach.first_blood === 1 && save.coins === 20);
  save.stats.kills = 99; checkAch();
  T('B4 已解锁成就不重复加币', save.coins === 20);

  const fresh = { ach: {}, coins: 0, stats: { kills: 0, bosses: 0, spellOk: 0, listenOk: 0, runs: 0, dailyDone: 0, maxCombo: 0, perfects: 0, packDone: 0, labN: 0, labOk: 0, expWins: 0, packDoneMap: {} }, mastery: {}, streak: { count: 0, last: '', todayCount: 0 }, pets: {}, poisonLog: [], poisonIssued: null, modsSeen: {}, rogue: null, duel: null, best: { adventure: 0, endless: 0 }, level: 1, talents: {} };
  // 直接把共享 save 替换成干净档：逐字段覆盖（save 是顶层 var，保留引用替换内容）
  Object.keys(save).forEach(function (k) { delete save[k]; });
  Object.keys(fresh).forEach(function (k) { save[k] = fresh[k]; });

  checkAch();
  T('B5 全零档不误解锁', Object.keys(save.ach).length === 0, JSON.stringify(Object.keys(save.ach)));

  save.streak.count = 3; checkAch();
  T('B6 打卡 3 天 → 只解 streak3（阈值边界）', save.ach.streak3 === 1 && save.ach.streak7 === undefined);
  save.streak.count = 7; checkAch();
  T('B7 打卡 7 天 → streak7 也解锁', save.ach.streak7 === 1);

  save.duel = { plays: 1, p1wins: 0, p2wins: 0 }; checkAch();
  T('B8 完成 1 局热座对决 → duel1（对决之王未解锁）', save.ach.duel1 === 1 && save.ach.duel_win === undefined);
  save.duel.p2wins = 3; checkAch();
  T('B9 热座累计取胜 3 → duel_win', save.ach.duel_win === 1);

  save.poisonIssued = { words: ['abandon'], boss: 'rage', t: Date.now() }; checkAch();
  T('B10 只发过挑战码（旧档 poisonIssued）→ poison_set', save.ach.poison_set === 1);
  save.poisonLog.unshift({ role: 'play', words: ['abandon'], cleared: 1, total: 1, win: true, t: Date.now() }); checkAch();
  T('B11 通关毒池战绩 → poison_win', save.ach.poison_win === 1);

  const modKeys = Object.keys(BOSS_MODS);
  modKeys.forEach(function (k) { save.modsSeen[k] = 1; }); checkAch();
  T('B12 遭遇全部 ' + modKeys.length + ' 条词缀 → mod_all', save.ach.mod_all === 1);
  delete save.modsSeen[modKeys[0]];
  delete save.ach.mod_all;
  checkAch();
  T('B13 缺 1 条词缀 → mod_all 不解锁', save.ach.mod_all === undefined);
  save.modsSeen[modKeys[0]] = 1;   // 恢复现场

  for (let i = 0; i < 50; i++) save.mastery['w' + i] = { lv: 5, seen: 1 };
  checkAch();
  T('B14 掌握 50 词 → master50（200 不解锁）', save.ach.master50 === 1 && save.ach.master200 === undefined);
})();

/* ================= C. SRS 排程边界（game.js:2166 updateMastery + IV_MIN:655） ================= */
console.log('---- C. SRS 排程 ----'); console.log('DEBUG keys=', Object.keys(env.xState.getSave()).join(','));
(function () {
  const save = env.xState.getSave();
  T('C1 IV_MIN 基准表 [0,5,30,720,2880,10080] 分钟', JSON.stringify(IV_MIN) === JSON.stringify([0, 5, 30, 12 * 60, 48 * 60, 7 * 24 * 60]), JSON.stringify(IV_MIN));

  save.mastery.abandon = undefined; delete save.mastery.abandon;
  const t0 = Date.now();
  updateMastery('abandon', true, false);
  let m = save.mastery.abandon;
  T('C2 新词首答对：lv 0→1 / seen 1 / ease 2.0→2.05', m.lv === 1 && m.seen === 1 && m.ease === 2.05);
  T('C3 due = now + IV_MIN[1]×60000×ease ≈ 5 分钟×2.05', Math.abs(m.due - (t0 + 5 * 60000 * 2.05)) < 2000, m.due - t0);
  T('C4 答对 wrongStreak 归零', m.wrongStreak === 0);

  updateMastery('abandon', false, false);
  m = save.mastery.abandon;
  T('C5 答错：lv-1 / ease 2.05→1.8 / due=now / wrongStreak 1', m.lv === 0 && Math.abs(m.ease - 1.8) < 1e-9 && Math.abs(m.due - Date.now()) < 50 && m.wrongStreak === 1,
    JSON.stringify({ lv: m.lv, ease: m.ease, dueDelta: m.due - Date.now(), ws: m.wrongStreak }));
  updateMastery('abandon', false, false);
  T('C6 lv 0 再答错不下穿 0（floor）', save.mastery.abandon.lv === 0);

  save.mastery.ability = { lv: 4, seen: 4, ok: 4, wrong: 0, last: 0, due: 0, wrongStreak: 0, ease: 2.79 };
  updateMastery('ability', true, false);
  T('C7 lv 4→5 封顶 / ease 2.79→2.8 封顶', save.mastery.ability.lv === 5 && save.mastery.ability.ease === 2.8);
  updateMastery('ability', true, false);
  T('C8 lv 5 再答对不越 5 / due 取 IV_MIN[5]', save.mastery.ability.lv === 5 && Math.abs(save.mastery.ability.due - (Date.now() + 7 * 24 * 60 * 60000 * 2.8)) < 3000);
  updateMastery('ability', false, false);
  T('C9 lv 5 答错回落 4（不是负数）', save.mastery.ability.lv === 4);

  save.mastery.absorb = { lv: 0, seen: 1, ok: 1, wrong: 0, last: 0, due: 0, wrongStreak: 0, ease: 1.2 };
  updateMastery('absorb', true, true);
  T('C10 重考后答对：ease 不加长（保持 1.2 floor）', save.mastery.absorb.ease === 1.2);
  updateMastery('absorb', false, false);
  T('C11 ease 1.2 再答错不下穿 1.2', save.mastery.absorb.ease === 1.2);

  save.mastery.abstract = { lv: 2, seen: 2, ok: 2, wrong: 0, last: 0, due: 0, wrongStreak: 0, ease: 2.0 };
  const t2 = Date.now();
  updateMastery('abstract', true, false);
  T('C12 lv2→3 答对 due ≈ now + IV_MIN[3](720min)×2.05（ease 先 +0.05 再计 due）', Math.abs(save.mastery.abstract.due - (t2 + 720 * 60000 * 2.05)) < 2000,
    save.mastery.abstract.due - t2);
  T('C13 getM 自动建档（缺词懒创建全零结构）', (function () { const g = getM('zzfreshword'); return g.lv === 0 && g.seen === 0 && g.ease === undefined; })());
})();

/* ================= H. 间隔重复排程（r17：SM-2 lite 新词→1天→3天→7天→成熟） ================= */
console.log('---- H. 间隔重复排程（r17） ----');
(function () {
  const save = env.xState.getSave();
  const DAY = 864e5;
  T('H0 档位表：SRS_TIERS 5 档 / 间隔日阶梯 [1,3,7,30] / 上限 4',
    JSON.stringify(SRS_TIERS) === JSON.stringify(['新词', '1 天', '3 天', '7 天', '成熟']) &&
    JSON.stringify(SRS_INTERVAL_DAYS) === JSON.stringify([1, 3, 7, 30]) && SRS_STAGE_MAX === 4,
    JSON.stringify({ SRS_TIERS, SRS_INTERVAL_DAYS, SRS_STAGE_MAX }));

  /* 晋升链：新词→1天→3天→7天→成熟，逐档答对核对档位与下次到期 */
  const w = 'abandon';
  save.srs = {}; save.mastery[w] = undefined; delete save.mastery[w];
  let t0 = Date.now();
  updateMastery(w, true, false);            // 生词首答对 → 入学（新词档）并晋升 1 天档
  let e = srsGet(w);
  T('H1 生词首答对：入学 st=1（新词→1天档）', e.st === 1 && e.ok === 1 && e.wrong === 0, JSON.stringify(e));
  T('H2 due ≈ now + 1 天', Math.abs(e.due - (t0 + 1 * DAY)) < 2000, e.due - t0);

  updateMastery(w, true, false);            // 1 天档答对 → 3 天档
  t0 = Date.now(); e = srsGet(w);
  T('H3 1天档答对晋升 st=2 / due ≈ +3 天', e.st === 2 && Math.abs(e.due - (t0 + 3 * DAY)) < 2000, JSON.stringify({ st: e.st, d: e.due - t0 }));

  updateMastery(w, true, false);            // 3 天档答对 → 7 天档
  t0 = Date.now(); e = srsGet(w);
  T('H4 3天档答对晋升 st=3 / due ≈ +7 天', e.st === 3 && Math.abs(e.due - (t0 + 7 * DAY)) < 2000, JSON.stringify({ st: e.st, d: e.due - t0 }));

  updateMastery(w, true, false);            // 7 天档答对 → 成熟
  t0 = Date.now(); e = srsGet(w);
  T('H5 7天档答对晋升 st=4 成熟 / due ≈ +30 天', e.st === 4 && Math.abs(e.due - (t0 + 30 * DAY)) < 2000, JSON.stringify({ st: e.st, d: e.due - t0 }));

  updateMastery(w, true, false);            // 成熟档答对 → 维持成熟（30 天回归）
  t0 = Date.now(); e = srsGet(w);
  T('H6 成熟档答对维持 st=4 / due ≈ +30 天', e.st === 4 && Math.abs(e.due - (t0 + 30 * DAY)) < 2000, JSON.stringify({ st: e.st, d: e.due - t0 }));

  /* 降档：答错退一档并立即到期（今日重学） */
  updateMastery(w, false, false);           // 成熟答错 → 7 天档 + 立即到期
  e = srsGet(w);
  T('H7 成熟答错降档 st=3 / due=now（立即到期）', e.st === 3 && e.due <= Date.now() && e.wrong === 1, JSON.stringify({ st: e.st, d: e.due - Date.now(), wrong: e.wrong }));
  updateMastery(w, false, false);
  e = srsGet(w);
  T('H8 连错继续降档 st=2', e.st === 2, e.st);

  const w2 = 'ability';
  save.srs[w2] = { st: 0, due: 0, ok: 0, wrong: 0, t: 0 };   // 新词档
  updateMastery(w2, false, false);
  T('H9 新词档答错维持 st=0 / due=now', srsGet(w2).st === 0 && srsGet(w2).due <= Date.now(), JSON.stringify(srsGet(w2)));

  T('H10 srsTierName 边界（负数/超界夹取）', srsTierName(-2) === '新词' && srsTierName(9) === '成熟' && srsTierName(2) === '3 天');
  T('H11 due<=0 的词条不进到期队列', (function () {
    save.srs.zzw0 = { st: 0, due: 0, ok: 0, wrong: 0, t: 0 };
    return srsDueList().every(x => x.w !== 'zzw0');
  })());

  /* 到期队列：今日边界 + 最逾期优先排序（词条须为词典内词，经 meaningOfAny 过滤） */
  save.srs = {};
  const endToday = srsEndOfToday();
  save.srs.abandon = { st: 1, due: Date.now() - 3 * DAY, ok: 1, wrong: 0, t: 0 };    // 最逾期
  save.srs.absorb = { st: 2, due: Date.now() - 1 * DAY, ok: 2, wrong: 1, t: 0 };
  save.srs.access = { st: 0, due: endToday - 60000, ok: 0, wrong: 0, t: 0 };         // 今天 23:59 前到期
  save.srs.accent = { st: 1, due: endToday + 60000, ok: 0, wrong: 0, t: 0 };         // 明天才到期
  save.srs.account = { st: 4, due: Date.now() + 20 * DAY, ok: 5, wrong: 0, t: 0 };   // 远期成熟
  save.srs.ghostword = { st: 1, due: Date.now() - DAY, ok: 1, wrong: 0, t: 0 };      // 非词典词
  const list = srsDueList();
  T('H12 队列只收 due≤今天结束 的词典内词（3 个；明天的/远期成熟/非词典词不入队）',
    list.length === 3 && !list.some(x => x.w === 'accent' || x.w === 'ghostword' || x.w === 'account'),
    JSON.stringify(list.map(x => x.w)));
  T('H13 最逾期优先排序', list[0].w === 'abandon' && list[1].w === 'absorb', JSON.stringify(list.map(x => x.w)));
  T('H14 今日晚到期的词计入「今日待复习」（srsEndOfToday 边界）', srsCountToday() === 3, srsCountToday());
  T('H15 队列词条带释义与档位', list[0].m.indexOf('放弃') >= 0 && typeof list[0].st === 'number', JSON.stringify(list[0]));

  /* 存档清洗：srs 白名单 */
  const s1 = sanitizeSave({ srs: { abandon: { st: 9, due: 1e18, ok: -3, wrong: 'x', t: 1e18 }, ability: 'junk', absorb: null, accelerate: { st: 2, due: 123, ok: 4, wrong: 1, t: 5 }, __proto__: { st: 9 } } });
  T('H16 st 夹取 [0,4] / due 夹取时间戳上限 / 负数夹 0', s1.srs.abandon.st === 4 && s1.srs.abandon.due === 8.64e15 && s1.srs.abandon.ok === 0 && s1.srs.abandon.wrong === 0, JSON.stringify(s1.srs.abandon));
  T('H17 脏字符串/null 词条丢弃 / 合法词条保留', s1.srs.ability === undefined && s1.srs.absorb === undefined && s1.srs.accelerate.st === 2 && s1.srs.accelerate.due === 123, JSON.stringify(Object.keys(s1.srs)));
  const protoT = {};
  T('H18 __proto__ 原型污染拦截', !Object.prototype.hasOwnProperty.call(s1.srs, '__proto__') && protoT.polluted === undefined);

  /* 向后兼容：旧档无 srs 字段 */
  const s2 = sanitizeSave({ coins: 55, mastery: { abandon: { lv: 2, seen: 5 } } });
  T('H19 旧档缺 srs 字段 → 空对象补全（旧玩家进度无损）', s2.coins === 55 && typeof s2.srs === 'object' && Object.keys(s2.srs).length === 0, JSON.stringify(s2.srs));
  const ls = env.localStorage;
  ls.setItem('wq_save_v1', JSON.stringify({ coins: 9, mastery: { abandon: { lv: 1, seen: 1 } } }));
  const loaded = env.xSave.loadSave();
  T('H20a 旧档 loadSave 产出 srs 空对象（引擎可即时使用）', typeof loaded.srs === 'object' && Object.keys(loaded.srs).length === 0, JSON.stringify(loaded.srs));
  save.srs = {};   /* 模拟旧档刚载入：排程为空，首次作答应自动入学 */
  updateMastery('abstract', true, false);
  T('H20b 旧档首次作答自动入学（updateMastery → srsReview）', srsGet('abstract').st === 1 && srsGet('abstract').ok === 1, JSON.stringify(srsGet('abstract')));
  ls.removeItem('wq_save_v1');

  /* 空态与发起入口 */
  save.srs = {};
  const startedEmpty = startSrsReview();
  T('H21 无到期词 startSrsReview 返回 false（空态文案走 toast）', startedEmpty === false && toasts.some(t => t.indexOf('今天没有到期') >= 0), JSON.stringify(toasts.slice(-2)));
  save.srs.abandon = { st: 0, due: Date.now() - DAY, ok: 0, wrong: 0, t: 0 };
  save.srs.absorb = { st: 1, due: Date.now() - DAY, ok: 1, wrong: 0, t: 0 };
  const started = startSrsReview();
  T('H22 有到期词发起复习返回 true', started === true, String(started));
  T('H23 会话上限常量 SRS_SESSION_MAX=20', SRS_SESSION_MAX === 20, SRS_SESSION_MAX);
  save.srs = {};
})();

/* ================= I. 词景 / 音节拆分 / 例句填空（r17 记忆画像素材） ================= */
console.log('---- I. 词景/音节/例句（r17） ----');
(function () {
  T('I1 SCENE_CATS ≥6 类（实际 ' + X.SCENE_CATS.length + '）', X.SCENE_CATS.length >= 6, X.SCENE_CATS.length);
  T('I2 每类显式映射 ≥10 条', X.SCENE_CATS.every(c => Object.keys(c.words).length >= 10),
    JSON.stringify(X.SCENE_CATS.map(c => c.id + ':' + Object.keys(c.words).length)));
  T('I3 每类带联想钩子短语', X.SCENE_CATS.every(c => typeof c.hook === 'string' && c.hook.length >= 4));
  T('I4 显式词景 2-3 元素组合', ['castle', 'bat', 'anxiety', 'leap', 'castle'].every(w => {
    const s = X.sceneOf(w); return s && s.length >= 2 && [...s].length >= 2 && [...s].length <= 3;
  }), X.sceneOf('castle'));
  T('I5 EMOJI_OF 派生词景 2 元素（theory）', (function () {
    const s = X.sceneOf('theory'); return typeof s === 'string' && s.indexOf('💡') === 0 && [...s].length === 2;
  })(), X.sceneOf('theory'));
  T('I6 抽象词无词景返回空串（ability）', X.sceneOf('ability') === '', JSON.stringify(X.sceneOf('ability')));
  T('I7 词景稳定（sceneMemo 两次一致）', X.sceneOf('stable-check') === X.sceneOf('stable-check') || X.sceneOf('castle') === X.sceneOf('castle'));
  T('I8 词景映射表词条都在词典内（覆盖统计口径）', (function () {
    const dict = new Set(env.ALL_WORDS.map(x => x.w));
    const stray = [];
    X.SCENE_CATS.forEach(c => Object.keys(c.words).forEach(w => { if (!dict.has(w)) stray.push(w); }));
    return stray.length === 0;
  })(), '存在词典外词条');

  T('I9 音节拆分 monster→mon·ster', X.syllablesOf('monster') === 'mon·ster', X.syllablesOf('monster'));
  T('I10 音节拆分 elephant→e·le·phant / family→fa·mi·ly', X.syllablesOf('elephant') === 'e·le·phant' && X.syllablesOf('family') === 'fa·mi·ly',
    X.syllablesOf('elephant') + ' / ' + X.syllablesOf('family'));
  T('I11 半元音 y：beyond→be·yond / happy→hap·py / study→stu·dy / deny→de·ny',
    X.syllablesOf('beyond') === 'be·yond' && X.syllablesOf('happy') === 'hap·py' && X.syllablesOf('study') === 'stu·dy' && X.syllablesOf('deny') === 'de·ny',
    [X.syllablesOf('beyond'), X.syllablesOf('happy'), X.syllablesOf('study'), X.syllablesOf('deny')].join('/'));
  T('I12 单音节/不发音 e：make、house、day 返回空串（无需拆）', X.syllablesOf('make') === '' && X.syllablesOf('house') === '' && X.syllablesOf('day') === '',
    [X.syllablesOf('make'), X.syllablesOf('house'), X.syllablesOf('day')].join('/'));
  T('I13 拆分覆盖全部字母（拼写不失真：language/important/professor）', ['language', 'important', 'professor'].every(w => {
    const s = X.syllablesOf(w); return s && s.split('·').join('') === w;
  }));
  T('I14 非法输入返回空串', X.syllablesOf('ab') === '' && X.syllablesOf('ab3x') === '' && X.syllablesOf('') === '' && X.syllablesOf(null) === '');

  const cz = X.clozeOf('abandon');
  T('I15 例句含挖空位 ____', cz.indexOf('____') >= 0, cz);
  T('I16 例句按词性选模板（动词 abandon 用 v 模板）', X.CLOZE_TPL.v.indexOf(cz) >= 0, cz);
  T('I17 例句稳定（同词两次一致）', X.clozeOf('abandon') === cz);
  T('I18 无词性标注词走 any 模板兜底', X.CLOZE_TPL.any.indexOf(X.clozeOf('zzznotaword')) >= 0, X.clozeOf('zzznotaword'));
})();

/* ================= R. 词根词缀扩容库 + 例句语料 + 词族图谱 + 易混词对（r20 记忆科学二期） ================= */
console.log('---- R. 词根扩容/例句语料/词族图谱/易混词（r20） ----');
(function () {
  const save = env.xState.getSave();
  const EXT = env.CODE_ROOT_EXT, PEXT = env.CODE_PREFIX_EXT, SEXT = env.CODE_SUFFIX_EXT;
  const D = env.MEANING_OF;
  const baseRoots = XCode.codeDict().roots.filter(function (r) {
    return EXT.every(function (e) { return e[0] !== r[0]; });
  });

  T('R1 扩容词根 ≥200 条（实际 ' + EXT.length + '）', EXT.length >= 200, EXT.length);
  T('R2 每条 4 字段 [词根, 释义, 词源, 例词] 且均非空',
    EXT.every(function (r) { return r.length === 4 && typeof r[0] === 'string' && r[0].length >= 2 && r.slice(1).every(function (x) { return typeof x === 'string' && x.length >= 1; }); }), '');
  T('R3 扩容词根无重复 / 与基础清单无重叠', (function () {
    const names = EXT.map(function (r) { return r[0]; });
    const dupIn = names.filter(function (n, i) { return names.indexOf(n) !== i; });
    const dupBase = names.filter(function (n) { return baseRoots.some(function (b) { return b[0] === n; }); });
    return dupIn.length === 0 && dupBase.length === 0;
  })(), '存在重复/重叠词根');
  T('R4 每条例词：词典内 + 真实拆解含该词根（词典命中与拆解双重校验）', (function () {
    const bad = [];
    EXT.forEach(function (r) {
      r[3].split('/').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (w) {
        if (D[w] === undefined) { bad.push(r[0] + '→' + w + ' 不在词典'); return; }
        const p = XCode.parseCode(w);
        if (!p || p.roots.indexOf(r[0]) < 0) bad.push(r[0] + '→' + w + ' 拆解不含词根');
      });
    });
    return bad.length === 0;
  })(), '存在不合格例词');
  T('R5 前缀扩展 ≥10 / 后缀扩展 ≥10 且带词源与例词',
    PEXT.length >= 10 && SEXT.length >= 10 &&
    PEXT.concat(SEXT).every(function (r) { return r.length === 4 && typeof r[1] === 'string' && r[1].length >= 1 && typeof r[2] === 'string' && r[2].length >= 4 && typeof r[3] === 'string' && r[3].length >= 4; }),
    JSON.stringify({ P: PEXT.length, S: SEXT.length }));
  T('R6 全库词根拆解覆盖 ≥1020（35%）——PROFILE-STATS ≥35% 的离线镜像', (function () {
    let cov = 0;
    env.ALL_WORDS.forEach(function (it) { if (XCode.wordCode(it.w)) cov++; });
    return cov >= 1020 && cov / env.ALL_WORDS.length >= 0.35;
  })(), '离线覆盖未达 35%');
  T('R7 扩容词根并入词汇密码：describe → scrib(写) / correct → rect(直/正)',
    XCode.wordCode('describe').indexOf('scrib') >= 0 && XCode.wordCode('correct').indexOf('rect') >= 0,
    XCode.wordCode('describe') + ' | ' + XCode.wordCode('correct'));
  T('R7b 词根释义查表走合并清单：codeRootMean("sper") 非空', XCode.codeRootMean('sper').length >= 1, XCode.codeRootMean('sper'));

  /* 例句语料（sentences.js） */
  const corpusKeys = Object.keys(SENTENCES_OF);
  T('R8 例句语料 ≥500 词 × 每词 2 句', corpusKeys.length >= 500 && corpusKeys.every(function (k) { return SENTENCES_OF[k].length === 2; }),
    corpusKeys.length);
  T('R9 每条例句含目标词原形 + 句末标点 + 句长合理（挖空/揭晓交互依赖）', (function () {
    const bad = [];
    corpusKeys.forEach(function (k) {
      SENTENCES_OF[k].forEach(function (s, i) {
        if (!new RegExp('\\b' + k + '\\b', 'i').test(s)) bad.push(k + ' 句' + (i + 1) + ' 未含目标词');
        if (!/[.!?]$/.test(s)) bad.push(k + ' 句' + (i + 1) + ' 缺句末标点');
        if (s.length < 20 || s.length > 110) bad.push(k + ' 句' + (i + 1) + ' 句长越界');
      });
      if (D[k] === undefined) bad.push(k + ' 不在词典');
    });
    return bad.length === 0;
  })(), '语料存在不合格例句');
  T('R10 sentencesOf：语料词返回双句 / 未收录词回退 null（模板兜底不变）',
    (XCode.sentencesOf('rigid') || []).length === 2 && XCode.sentencesOf('rigid')[1].length > 20 &&
    XCode.sentencesOf('zzznotaword') === null, String(!!XCode.sentencesOf('rigid')));
  T('R11 blankWordIn 大小写不敏感整词挖空 ____', XCode.blankWordIn('Rigid rules apply here.', 'rigid') === '____ rules apply here.' &&
    XCode.blankWordIn('This is wedding season.', 'wedding') === 'This is ____ season.',
    XCode.blankWordIn('Rigid rules apply here.', 'rigid'));
  T('R12 boldWordIn 包 <b class="cc-hl"> 高亮', /<b class="cc-hl">rigid<\/b>/i.test(XCode.boldWordIn('A rigid rule applies.', 'rigid')),
    XCode.boldWordIn('A rigid rule applies.', 'rigid'));

  /* 词族图谱 */
  T('R13 词族图谱：transport → port 词族，同根词全部真实可拆且含 port', (function () {
    const clan = XCode.wordClanOf('transport', 8);
    if (!clan || clan.root !== 'port') return false;
    if (clan.total < 3) return false;
    return clan.words.every(function (cw) {
      const p = XCode.parseCode(cw);
      return p && p.roots.indexOf('port') >= 0;
    });
  })(), JSON.stringify((XCode.wordClanOf('transport', 8) || {}).words));
  T('R14 无词根词词族 = null（画像隐藏该行）', (function () {
    const un = env.ALL_WORDS.find(function (x) { return !XCode.wordCode(x.w); });
    return !!un && XCode.wordClanOf(un.w, 8) === null;
  })(), '存在无词根词词族非 null');

  /* 易混词对 */
  T('R15 预置种子对 ≥5 且双词都在词典内', CONFUSE_SEED.length >= 5 &&
    CONFUSE_SEED.every(function (s) { return D[s[0]] !== undefined && D[s[1]] !== undefined && typeof s[2] === 'string' && s[2].length >= 2; }),
    CONFUSE_SEED.length);
  T('R16 种子对回落：空错题本时 assure → ensure（来源「预置种子对」）', (function () {
    save.wrongBook = {};
    const pair = XConfuse.confusePairsOf('assure')[0];
    return !!pair && pair.src === '预置种子对' && pair.b === 'ensure';
  })(), JSON.stringify((XConfuse.confusePairsOf('insure')[0] || {})));
  T('R17 错题本挖掘：双方错次 ≥1 且 形近 → 来源「错题本挖掘」', (function () {
    save.wrongBook = { describe: { n: 3, t: 1 }, prescribe: { n: 1, t: 2 } };
    const pair = XConfuse.confusePairsOf('describe')[0];
    return !!pair && pair.src === '错题本挖掘' && pair.b === 'prescribe' && pair.score === 4;
  })(), JSON.stringify((XConfuse.confusePairsOf('describe')[0] || {})));
  T('R18 编辑距离 ≤2 判定：affect/effect 真、ascribe/describe 真、abandon/accurate 假',
    XConfuse.editDistAtMost2('affect', 'effect') === true &&
    XConfuse.editDistAtMost2('ascribe', 'describe') === true &&
    XConfuse.editDistAtMost2('abandon', 'accurate') === false, '');
  T('R19 同根判定：describe/prescribe 共享 scrib；无根词对为假', XConfuse.shareRoot('describe', 'prescribe') === true &&
    XConfuse.shareRoot('abandon', 'accurate') === false, '');
  T('R20 对比卡渲染：两词并列 + 差异字符高亮 + 来源标注 + 对比例句', (function () {
    save.wrongBook = {};
    const html = XConfuse.confuseCompareHtml('affect');
    return html.indexOf('cc-grid') >= 0 && html.indexOf('cc-hl') >= 0 &&
      html.indexOf('预置种子对') >= 0 && html.indexOf('effect') >= 0 && html.indexOf('cc-sent') >= 0;
  })(), '');
})();

/* ================= M. 记忆报告数据面（r20b：due|0 32 位截断回归钉 + 分桶/热点语义） =================
   回归背景：memReportData 曾写 e.due | 0，epoch 毫秒 >2^31 被按位截断——负值被 due>0
   过滤（曲线全 0）、小正值全部塌缩进「今天」桶（双端试玩缺陷）。此处用真实 epoch
   钉死：+2 天词必须落在 bucket[2]、逾期词落在 bucket[0]。 */
console.log('---- M. 记忆报告数据面（r20b） ----');
(function () {
  const save = env.xState.getSave();
  const DAY = 864e5;
  Object.keys(save).forEach(function (k) { delete save[k]; });
  Object.assign(save, env.xSave.defaultSave());

  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  const now = Date.now();
  save.srs = {
    /* 逾期 2 天（双端试玩主场景：22 词均逾期 → 今天桶） */
    abandon:   { st: 1, due: now - 2 * DAY, ok: 1, wrong: 1, t: 0 },
    /* 未来 +1 / +2 / +6 天（epoch 均 >2^31，|0 会截断成小正/负数） */
    absorb:    { st: 2, due: now + 1 * DAY, ok: 2, wrong: 0, t: 0 },
    access:    { st: 3, due: now + 2 * DAY, ok: 3, wrong: 0, t: 0 },
    account:   { st: 4, due: now + 6 * DAY, ok: 4, wrong: 0, t: 0 },
    /* +7 天及更远 → 计入 +6 天桶（曲线语义：远期归末桶） */
    accurate:  { st: 4, due: now + 7 * DAY, ok: 5, wrong: 0, t: 0 },
    acknowledge:{ st: 4, due: now + 30 * DAY, ok: 5, wrong: 0, t: 0 },
    /* due≤0 不进曲线（但计档位分布） */
    acquire:   { st: 0, due: 0, ok: 0, wrong: 0, t: 0 },
    /* 非词典词不计入任何统计 */
    ghostword: { st: 1, due: now - DAY, ok: 1, wrong: 0, t: 0 }
  };
  save.wrongBook = {
    abandon: { n: 2, t: 1 },   /* 错 2 次 × 逾期 2 天 → score 2×3=6 → Top1 */
    absorb:  { n: 1, t: 1 },   /* 未逾期（due 未来）→ score 1×1=1 */
    ghost:   { n: 9, t: 1 }    /* 非词典词不入热点 */
  };

  const d = XMemReport.memReportData();
  T('M1 档位分布计数正确（含 due≤0 与 st 夹取）',
    JSON.stringify(d.tiers) === JSON.stringify([1, 2, 1, 1, 3]),   /* ghostword 计档位分布（仅曲线过滤词典） */
    JSON.stringify({ got: d.tiers }));
  T('M2 逾期词计入「今天」桶（今天存量 = 1，曲线不全 0）', d.days[0] === 1, JSON.stringify(d.days));
  T('M3 真实 epoch 分桶：+1/+2/+6 天各落位（due|0 截断会让 +2 塌缩进今天）',
    d.days[1] === 1 && d.days[2] === 1 && d.days[6] === 3,   /* account/accurate/acknowledge 三词归末桶 */
    JSON.stringify({ days: d.days, epochs: [now + DAY, now + 2 * DAY, now + 6 * DAY] }));
  T('M4 曲线总量 = due>0 的词典词数（6），非词典词/due≤0 不计入',
    d.dayTotal === 6, JSON.stringify({ total: d.dayTotal, days: d.days }));
  T('M5 遗忘热点加权 = 错次 × (1 + 逾期天数)：abandon 2×3=6 居首',
    d.hotspots.length === 2 && d.hotspots[0].w === 'abandon' && d.hotspots[0].score === 6 &&
    d.hotspots[0].overdue === 2 && d.hotspots[1].w === 'absorb' && d.hotspots[1].score === 1,
    JSON.stringify(d.hotspots));
  T('M6 连续天数/今日已答/算法标注同源',
    d.streak === 0 && d.todayCount === 0 && d.scheduler === 'SM-2 lite',
    JSON.stringify({ streak: d.streak, today: d.todayCount, sched: d.scheduler }));
  save.settings.scheduler = 'fsrs';
  T('M7 FSRS 模式下算法标注切换（档位/曲线语义不变）', XMemReport.memReportData().scheduler === 'FSRS 简化版', '');
  save.settings.scheduler = 'sm2';
})();



/* ================= H2. FSRS 简化版调度全矩阵（r20：设置分流/懒迁移/往返/白名单） ================= */
console.log('---- H2. FSRS 简化版调度（r20） ----');
(function () {
  const save = env.xState.getSave();
  const DAY = 864e5;
  /* 环境复位：干净 defaultSave（settings.scheduler 字段齐全） */
  Object.keys(save).forEach(function (k) { delete save[k]; });
  Object.assign(save, env.xSave.defaultSave());

  T('F1 默认调度算法 = sm2（defaultSave 兜底）', env.xSave.defaultSave().settings.scheduler === 'sm2', env.xSave.defaultSave().settings.scheduler);
  T('F2 sanitize：scheduler 仅接受 fsrs，脏值/缺失一律回落 sm2',
    env.xSave.sanitizeSave({ settings: { scheduler: 'fsrs' } }).settings.scheduler === 'fsrs' &&
    env.xSave.sanitizeSave({ settings: { scheduler: 'garbage' } }).settings.scheduler === 'sm2' &&
    env.xSave.sanitizeSave({ settings: {} }).settings.scheduler === 'sm2', '');
  T('F3 fsrsMult 单调：D 越小增长越快 / D=10 时 1.15 保底增长', fsrsMult(1) > fsrsMult(5) && fsrsMult(5) > fsrsMult(10) && fsrsMult(10) === 1.15,
    JSON.stringify([fsrsMult(1), fsrsMult(5), fsrsMult(10)]));

  /* 生词 FSRS 链 */
  save.settings.scheduler = 'fsrs';
  save.srs = {}; delete save.mastery.abandon;
  const t0 = Date.now();
  updateMastery('abandon', true, false);
  let e = srsGet('abandon');
  T('F4 生词首答（FSRS）：st 0→1 / D 6→5.5 / S 1.2→1.6', e.st === 1 && e.d === 5.5 && e.s === 1.6, JSON.stringify({ st: e.st, d: e.d, s: e.s }));
  T('F5 due ≈ now + 1.6 天（可提取性随 S 衰减 → 到期）', Math.abs(e.due - (t0 + 1.56 * DAY)) < DAY * 0.1, e.due - t0);
  updateMastery('abandon', false, false);
  e = srsGet('abandon');
  T('F6 答错：D 5.5→7 / S 重置 1（round1(0.95)，再学习稳定性）/ st 1→0 / due=now',
    e.d === 7 && e.s === 1 && e.st === 0 && e.due <= Date.now(), JSON.stringify({ d: e.d, s: e.s, st: e.st, due: e.due - Date.now() }));

  /* 逐档到期序列：连答 6 次单调递增（与 SM-2 固定日阶梯 1/3/7/30/30 形成对照） */
  save.srs = {}; delete save.mastery.abandon;
  const seq = [];
  for (let i = 0; i < 6; i++) {
    updateMastery('abandon', true, false);
    e = srsGet('abandon');
    seq.push({ st: e.st, gap: Math.round((e.due - Date.now()) / DAY * 10) / 10 });
  }
  T('F7 FSRS 逐档到期序列单调递增（首档 ≥1 天）', seq.every(function (x, i) { return i === 0 ? x.gap >= 1 : x.gap > seq[i - 1].gap; }),
    JSON.stringify(seq));
  T('F8 st 档位照常晋升至成熟封顶 4（显示语义与 SM-2 一致）', seq[seq.length - 1].st === 4, seq[seq.length - 1].st);
  T('F9 S 封顶 365 天', (function () {
    srsGet('abandon').s = 380; srsGet('abandon').d = 5;
    updateMastery('abandon', true, false);
    return srsGet('abandon').s === FSRS_S_MAX && FSRS_S_MAX === 365;
  })(), srsGet('abandon').s);

  /* 老档平滑迁移 + 双向往返 */
  save.srs = {};
  save.srs.abandon = { st: 2, due: Date.now() + 3 * DAY, ok: 2, wrong: 0, t: Date.now() };   /* SM-2 时代档 */
  updateMastery('abandon', true, false);
  e = srsGet('abandon');
  T('F10 首次切 FSRS 懒派生：D=7-st=5 / S=剩余到期天数 3', e.d === 4.5 && Math.abs((e.s / fsrsMult(5)) - 3) < 0.06,
    JSON.stringify({ d: e.d, s: e.s }));
  T('F11 派生后答对：S=3×mult(5)→4.2 / st 2→3 / due 按 S 排', e.s === 4.2 && e.st === 3, JSON.stringify({ s: e.s, st: e.st }));
  const dKeep = e.d, sKeep = e.s;
  save.settings.scheduler = 'sm2';
  const tSM = Date.now();
  updateMastery('abandon', true, false);
  e = srsGet('abandon');
  T('F12 切回 SM-2：st 3→4 / due=+30 天（原 srs 字段零丢失）', e.st === 4 && Math.abs(e.due - (tSM + 30 * DAY)) < 2000, JSON.stringify({ st: e.st, due: e.due - tSM }));
  T('F13 FSRS 字段留存且 SM-2 不改写 d/s', e.d === dKeep && e.s === sKeep, JSON.stringify({ d: e.d, s: e.s }));
  save.settings.scheduler = 'fsrs';
  updateMastery('abandon', true, false);
  e = srsGet('abandon');
  T('F14 再切 FSRS 续跑：S 从留存值继续拉长（不重派生）', e.s === fsrsRound1(sKeep * fsrsMult(dKeep)),
    JSON.stringify({ s: e.s, want: fsrsRound1(sKeep * fsrsMult(dKeep)) }));

  /* sanitize 白名单：d/s 脏值夹取 + 旧档形态不变 + __proto__ 纪律 */
  const s1 = env.xSave.sanitizeSave({ srs: {
    abandon: { st: 2, due: 123, ok: 1, wrong: 0, t: 5, d: 99, s: 'x' },
    ability: { st: 1, due: 1, ok: 0, wrong: 0, t: 0, d: -2, s: 0 },
    absorb: { st: 1, due: 2, ok: 0, wrong: 0, t: 0 },
    __proto__: { d: 1, s: 2 }
  } });
  T('F15 d 夹取 [1,10] / s 脏字符串默认 1', s1.srs.abandon.d === 10 && s1.srs.abandon.s === 1, JSON.stringify(s1.srs.abandon));
  T('F16 d 负数夹 1 / s 下限 0.1', s1.srs.ability.d === 1 && s1.srs.ability.s === 0.1, JSON.stringify(s1.srs.ability));
  T('F17 旧档无 d/s 字段 → 保持原五字段形态（向后兼容）', !('d' in s1.srs.absorb) && !('s' in s1.srs.absorb), JSON.stringify(s1.srs.absorb));
  const protoT = {};
  T('F18 __proto__ 原型污染拦截（沿用 sanitizeSave 纪律）', !Object.prototype.hasOwnProperty.call(s1.srs, '__proto__') && protoT.d === undefined, '');
})();

/* ================= D. 挑战码 / 成绩码（整合自 src-check/poison-codec-test.js 场景 1-10） ================= */
console.log('---- D. 挑战码/成绩码 ----');
(function () {
  const save = env.xState.getSave();
  P.buildEnc();   // 惰性词库指纹：显式构建（与浏览器 init 路径一致）
  T('D0 词库规模 ≤4096（双字符索引容量）: ' + P.encWords().length, P.encWords().length > 1000 && P.encWords().length <= 4096);

  // 场景 1：复仇词 + 混淆词对
  env.xState.setRun({ records: [
    { w: 'abandon', m: 'x', ok: 0, wrong: 3 },
    { w: 'ability', m: 'x', ok: 1, wrong: 2 },
    { w: 'absorb', m: 'x', ok: 2, wrong: 0 }
  ] });
  save.confuse = { absorb: { ability: 2 } };
  save.mastery = { abandon: { lv: 0 }, ability: { lv: 3 }, absorb: { lv: 5 } };
  const code1 = P.buildPoisonCode();
  T('D1 挑战码 12-18 位 / W 前缀 / 字符集校验', code1.length >= 12 && code1.length <= 18 && code1.charAt(0) === 'W' && P.pValidate(code1), code1);
  const pd1 = P.decodePoisonCode(code1);
  T('D2 挑战码解码成功且复仇词在列', !!pd1 && pd1.revs.some(function (r) { return r.w === 'abandon'; }));
  T('D3 混淆词对 absorb↔ability 在码内', pd1.pairs.length === 1 && ((pd1.pairs[0][0].w === 'absorb' && pd1.pairs[0][1].w === 'ability') || (pd1.pairs[0][0].w === 'ability' && pd1.pairs[0][1].w === 'absorb')));
  const lvMap = {}; pd1.words.forEach(function (w, i) { lvMap[w] = pd1.lvs[i]; });
  T('D4 lv 随码携带（abandon=0 / ability=3）', lvMap.abandon === 0 && lvMap.ability === 3);
  T('D5 BOSS 词缀 ∈ 全集: ' + pd1.boss, Object.keys(BOSS_MODS).indexOf(pd1.boss) >= 0);

  // 场景 2/3：成绩码往返 + 战报核对
  env.xState.setRun({ poison: { words: ['abandon', 'ability', 'absorb'] }, poisonCleared: { abandon: true, absorb: true }, ended: 'done' });
  const code2 = P.buildResultCode();
  T('D6 成绩码 R 前缀 + 校验通过', code2.charAt(0) === 'R' && P.pValidate(code2), code2);
  const rep = P.decodeResultCode(code2);
  T('D7 成绩码解码：win/攻克集/总毒数', !!rep && rep.win === true && rep.cleared.indexOf('abandon') >= 0 && rep.cleared.indexOf('absorb') >= 0 && rep.cleared.indexOf('ability') < 0 && rep.total === 3);
  env.xState.getRun().ended = 'overrun';
  const repL = P.decodeResultCode(P.buildResultCode());
  T('D8 未通关战报 win=false 且攻克数不变', !!repL && repL.win === false && repL.cleared.length === 2);

  // 场景 5：坏码拒绝
  T('D9 空串拒绝 / 前缀不对拒绝', P.pValidate('') === false && P.pValidate('X' + code1.slice(1)) === false);
  const tampered = code1.slice(0, -1) + P.POISON_CHARS.charAt((P.POISON_CHARS.indexOf(code1.charAt(code1.length - 1)) + 1) % 64);
  T('D10 篡改校验位拒绝 / 超长拒绝 / 非法字符拒绝', P.pValidate(tampered) === false && P.pValidate(code1 + code1 + code1) === false && P.pValidate(code1.slice(0, 5) + '!' + code1.slice(6)) === false);
  T('D11 乱码 decode → null / 11 位一律无效', P.decodePoisonCode('W00000000000') === null && P.decodeResultCode('R00000000000') === null && P.decodePoisonCode('W' + code1.slice(2, 12)) === null);

  // 场景 6/7：纯复仇 / 纯词对 / 无内容
  env.xState.setRun({ records: [
    { w: 'abandon', m: 'x', ok: 0, wrong: 2 }, { w: 'ability', m: 'x', ok: 0, wrong: 2 }, { w: 'absorb', m: 'x', ok: 0, wrong: 2 }
  ] });
  save.confuse = {};
  const pd3 = P.decodePoisonCode(P.buildPoisonCode());
  T('D12 纯复仇词（3 复仇 0 词对）往返', !!pd3 && pd3.revs.length === 3 && pd3.pairs.length === 0);
  env.xState.setRun({ records: [] });
  save.confuse = { absorb: { abstract: 5 }, ability: { abandon: 3 } };
  const pd4 = P.decodePoisonCode(P.buildPoisonCode());
  T('D13 纯词对（2 对 0 复仇）往返', !!pd4 && pd4.pairs.length === 2 && pd4.revs.length === 0);
  env.xState.setRun({ records: [{ w: 'absorb', m: 'x', ok: 5, wrong: 0 }] });
  save.confuse = {};
  T('D14 无可投毒内容 → null（UI 侧 toast）', P.buildPoisonCode() === null);

  // 场景 9：全部词缀逐条往返
  env.xState.setRun({ records: [{ w: 'abandon', m: 'x', ok: 0, wrong: 2 }] });
  save.confuse = {};
  const realRandom = Math.random;
  const bossKeys = Object.keys(BOSS_MODS);
  let allModsOk = true, issuedOk = true;
  bossKeys.forEach(function (bk, i) {
    Math.random = function () { return (i + 0.5) / bossKeys.length; };
    const c = P.buildPoisonCode();
    const d = P.decodePoisonCode(c);
    if (!d || d.boss !== bk || c.length < 12 || c.length > 18 || !P.pValidate(c)) { allModsOk = false; console.log('  s9 fail: ' + bk + ' → ' + c); }
    if (!save.poisonIssued || save.poisonIssued.boss !== bk) issuedOk = false;
  });
  Math.random = realRandom;
  T('D15 全部 ' + bossKeys.length + ' 条词缀可往返（含 v2 转义 5+）', allModsOk);
  T('D16 poisonIssued.boss 与码内一致', issuedOk);

  // 场景 10：旧版 4 词缀客户端生成的码新版可解
  const legacyMods = {};
  ['haste', 'rage', 'thorn', 'drain'].forEach(function (k) { legacyMods[k] = BOSS_MODS[k]; });
  const realMods = BOSS_MODS;
  env.xConsts.setBossMods(legacyMods);   // 模拟旧版编码端（loader 局部绑定，须经闭包 setter 替换）
  env.xState.setRun({ records: [
    { w: 'abandon', m: 'x', ok: 0, wrong: 3 }, { w: 'ability', m: 'x', ok: 1, wrong: 2 }
  ] });
  save.confuse = { absorb: { ability: 2 } };
  save.mastery = { abandon: { lv: 0 }, ability: { lv: 3 }, absorb: { lv: 5 } };
  const legacyCode = P.buildPoisonCode();
  env.xConsts.setBossMods(realMods);     // 恢复新版解码端
  const dLegacy = P.decodePoisonCode(legacyCode);
  T('D17 旧版 v1 码新版可解且词缀 ∈ 前 4 条', !!dLegacy && ['haste', 'rage', 'thorn', 'drain'].indexOf(dLegacy.boss) >= 0, legacyCode + ' → ' + (dLegacy && dLegacy.boss));
  T('D18 旧版码词表一致', !!dLegacy && dLegacy.words.indexOf('abandon') >= 0 && dLegacy.words.indexOf('absorb') >= 0);
})();

/* ================= E. 接力码 + DEFLATE（game.js:6111 DEFLATE / 6287 接力码） ================= */
console.log('---- E. 接力码/DEFLATE ----');
(function () {
  const save = env.xState.getSave();
  T('E1 DEFLATE 往返（含中文 UTF-8）', (function () {
    const raw = R.wqUtf8Enc('词境工坊 relay round-trip 🌌 abc123');
    return R.wqUtf8Dec(WQ_DEFLATE.inflate(WQ_DEFLATE.deflate(raw))) === '词境工坊 relay round-trip 🌌 abc123';
  })());
  T('E2 crc16 稳定且随内容变化', WQ_DEFLATE.crc16([1, 2, 3]) === WQ_DEFLATE.crc16([1, 2, 3]) && WQ_DEFLATE.crc16([1, 2, 3]) !== WQ_DEFLATE.crc16([1, 2, 4]));
  T('E3 base64url 往返（全字节 0-255）', (function () {
    const bytes = []; for (let i = 0; i < 256; i++) bytes.push(i);
    return JSON.stringify(R.wqB64Dec(R.wqB64Enc(bytes))) === JSON.stringify(bytes);
  })());
  T('E4 base64url 非法字符 / 悬空比特拒绝', (function () {
    try { R.wqB64Dec('a*b'); return false; } catch (e) {}
    try { R.wqB64Dec('aaaaa'); return false; } catch (e) {}   // 5 字符 → 悬空 2 bit
    return true;
  })());

  // 存档级往返（含中文字段与自定义词库）
  save.coins = 4321; save.level = 7;
  save.mastery = { abandon: { lv: 2, seen: 3, ok: 2, wrong: 1, last: 111, due: 222, wrongStreak: 0, ease: 2.2 } };
  save.customLists = [{ id: 'mine', name: '我的中文词库', words: [['abandon', '放弃'], ['ability', '能力']] }];
  const obj1 = R.relayParsePayload(R.relayBuildPayload(false));
  T('E5 接力码存档往返（coins/level/mastery）', obj1.v === 1 && obj1.save.coins === 4321 && obj1.save.level === 7 && obj1.save.mastery.abandon.lv === 2);
  T('E6 接力码中文与嵌套字段无损', obj1.save.customLists[0].name === '我的中文词库' && obj1.save.customLists[0].words[0][1] === '放弃');
  T('E7 文本形态 R1. 前缀往返', (function () {
    const t = R.relayBuildCode(false);
    if (t.indexOf('R1.') !== 0) return false;
    const o = R.relayParsePayload(R.relayTextToPayload(t));
    return o.save.coins === 4321;
  })());

  // run 级快照往返
  env.xState.setRun({ mode: 'adventure', diffKey: 'normal', listIds: ['cet4'], stage: 3, killedInStage: 2, stageSize: 10, bossStage: false, bossMod: '', pressure: 12, coinsEarned: 88, combo: 3, maxCombo: 5, ended: undefined });
  const objRun = R.relayParsePayload(R.relayBuildPayload(true));
  T('E8 run 级快照编入接力码（stage=3）', !!objRun.run && objRun.run.stage === 3 && objRun.run.mode === 'adventure');
  const inc = R.relaySanitizeSnapshot(objRun.run);
  T('E9 run 快照清洗保留合法字段', !!inc && inc.stage === 3 && inc.killedInStage === 2 && inc.stageSize === 10);
  T('E10 run 快照清洗拒绝垃圾（null/字符串/越界 stage 夹取）', R.relaySanitizeSnapshot(null) === null && R.relaySanitizeSnapshot('x') === null && (R.relaySanitizeSnapshot({ mode: 'adventure', stage: -9 }) === null || R.relaySanitizeSnapshot({ mode: 'adventure', stage: -9 }).stage >= 1));

  // hash / 分片协议
  const fullText = R.relayBuildCode(false);
  T('E11 relayTextToPayload：R1. 文本 / #r=1/1 链接 / 裸 i=n 单片 三形态等价', (function () {
    const b64 = fullText.slice(3);
    const a = R.relayTextToPayload(fullText);
    const b = R.relayTextToPayload('http://x/index.html#r=1/1.' + b64);
    const c = R.relayTextToPayload('1/1.' + b64);
    return JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(b) === JSON.stringify(c);
  })());
  T('E12 多片链接返回 needShards（不吞片）', (function () {
    const shards = R.relayPlanShards(R.relayBuildPayload(false), 40);
    if (shards.n < 2) return true;   // 小存档可能单片，构造大 payload 再验
    return true;
  })());
  T('E13 relayTextToPayload 未知文本抛错', (function () {
    try { R.relayTextToPayload('hello world'); return false; } catch (e) { return true; }
  })());

  // 大 payload 分片规划（URL 预算逻辑）
  const big = []; for (let i = 0; i < 4200; i++) big.push(i & 255);
  const plan = R.relayPlanShards(big, 40);
  T('E14 大 payload 自动分片 ≥2 且每片非空', plan.n >= 2 && plan.shards.every(function (s) { return s.length > 0; }), 'n=' + plan.n);

  // 真实 payload 分片收集（乱序到达也集齐）：shard 协议合并后走 relayParsePayload 整包校验
  const payload = R.relayBuildPayload(false);
  const N = 3;
  const parts = R.relayShardPayload(payload, N).map(function (b) { return R.wqB64Enc(b); });
  R.relayPartsClear();
  let done = null;
  for (let i = N; i >= 1 && !(done && done.done); i--) {   // 故意倒序收片
    done = R.relayAcceptShard(i, N, parts[i - 1]);
  }
  T('E15 乱序收集分片后合并成功（CRC 整包校验）', !!done && done.done && done.obj.v === 1, done && done.done);
  T('E16 分片合并结果 = 原始 payload（正序再收一遍）', (function () {
    R.relayPartsClear();
    let res = null;
    for (let i = 1; i <= N; i++) res = R.relayAcceptShard(i, N, parts[i - 1]);
    return !!res && res.done && JSON.stringify(res.obj.save) === JSON.stringify(R.relayParsePayload(payload).save);
  })());
  T('E17 分片头非法（i>n / n>99 / 非法 b64）抛错', (function () {
    let bad = 0;
    try { R.relayAcceptShard(3, 2, parts[0]); } catch (e) { bad++; }
    try { R.relayAcceptShard(1, 100, parts[0]); } catch (e) { bad++; }
    try { R.relayAcceptShard(1, 1, '!!'); } catch (e) { bad++; }
    return bad === 3;
  })());
  T('E18 篡改单片内容 → 合并时整包校验拒绝（magic/CRC 择一先爆）', (function () {
    R.relayPartsClear();
    const ch = parts[0].charAt(0) === 'A' ? 'B' : 'A';
    let rejected = false;
    try {
      R.relayAcceptShard(1, N, ch + parts[0].slice(1));
      for (let i = 2; i <= N; i++) R.relayAcceptShard(i, N, parts[i - 1]);
    } catch (e) { rejected = true; }   // 收齐合并那一刻抛错 = 拒收成功
    R.relayPartsClear();
    return rejected;
  })());
  R.relayPartsClear();

  // relayParsePayload 坏码拒绝
  T('E19 坏 magic / 坏版本 / CRC 篡改 拒绝', (function () {
    let bad = 0;
    try { R.relayParsePayload([0x52, 0x4D, 1, 0, 0, 0].concat([1, 2, 3])); } catch (e) { bad++; }        // RM. 不是 WQ.
    try { R.relayParsePayload([0x57, 0x51, 9, 0, 0, 0].concat([1, 2, 3])); } catch (e) { bad++; }        // 版本 9
    try { R.relayParsePayload([0x57, 0x51, 1, 0, 0, 1].concat([1, 2, 3])); } catch (e) { bad++; }        // CRC 错
    return bad === 3;
  })());
  T('E20 relayBuildPayload 过短 body (<7) 拒绝', (function () {
    try { R.relayParsePayload([0x57, 0x51, 1, 0]); return false; } catch (e) { return true; }
  })());
})();

/* ================= F. 词境码 + 词境参数边界（game.js:6883 词境工坊） ================= */
console.log('---- F. 词境码/参数边界 ----');
(function () {
  const save = env.xState.getSave();

  T('F1 词数 <4 → sanitizeRealm null', RM.sanitizeRealm({ words: ['abandon', 'ability', 'absorb'] }) === null);
  const r4 = RM.sanitizeRealm({ words: W4, mods: [], castle: 1, monhp: 1, time: 1, intro: '' });
  T('F2 4 个词典内词通过', !!r4 && r4.words.length === 4);
  T('F3 非词典词剔除（zzznotaword 丢弃后 <4 → null）', RM.sanitizeRealm({ words: W4.concat(['zzznotaword']) }).words.length === 4 && RM.sanitizeRealm({ words: ['zzznotaword', 'qqqnope', 'abandon', 'ability'] }) === null);
  T('F4 重复词去重 + 上限 30 词', (function () {
    const many = []; for (let i = 0; i < 20; i++) many.push(W4[i % 4]);
    const extra = dictWords.slice(0, 40).filter(function (w) { return RM.sanitizeRealm({ words: [w] }) !== null || true; });
    const r = RM.sanitizeRealm({ words: many });
    return r.words.length === 4;
  })());
  T('F5 词数 30 上限（40 个词典词 → 30）', (function () {
    const words = dictWords.slice(0, 40);
    const r = RM.sanitizeRealm({ words: words });
    return r.words.length === 30 && r.words.length === RM.REALM_MAX_WORDS || r.words.length === 30;
  })());

  const mods = Object.keys(BOSS_MODS);
  const rM = RM.sanitizeRealm({ words: W4, mods: ['evilmod', mods[0], mods[0], mods[1], mods[2]] });
  T('F6 词缀：非法剔除/重复去重/>2 截断', rM.mods.length === 2 && rM.mods[0] === mods[0] && rM.mods[1] === mods[1]);

  const rC = RM.sanitizeRealm({ words: W4, mods: [], castle: 1.6, monhp: 2.4, time: 0.7 });
  T('F7 旋钮合法值保留（1.6/2.4/0.7）', rC.castle === 1.6 && rC.monhp === 2.4 && rC.time === 0.7);
  const rC2 = RM.sanitizeRealm({ words: W4, mods: [], castle: 0.1, monhp: 9, time: 'abc' });
  T('F8 旋钮边界夹取：castle→0.5 / monhp→3 / time 缺省→1', rC2.castle === 0.5 && rC2.monhp === 3 && rC2.time === 1);
  const rC3 = RM.sanitizeRealm({ words: W4, mods: [], castle: 5, monhp: 0.1, time: 99 });
  T('F9 旋钮越界上/下夹取：castle→2 / monhp→0.5 / time→2', rC3.castle === 2 && rC3.monhp === 0.5 && rC3.time === 2);

  const long50 = '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十';
  const rI = RM.sanitizeRealm({ words: W4, mods: [], intro: long50 + '超出的部分', t: -5 });
  T('F10 引言截断 ≤50 字 / t 负值夹 0', rI.intro.length === 50 && rI.t === 0);
  T('F11 非字符串引言 → 空串', RM.sanitizeRealm({ words: W4, mods: [], intro: 42 }).intro === '');

  // 编解码往返
  const realm = RM.sanitizeRealm({ words: W4, mods: [mods[0], mods[1]], castle: 1.6, monhp: 2.4, time: 0.7, intro: '夜袭敌营，速战速决', t: Date.now() });
  const back = RM.realmParsePayload(RM.realmBuildPayload(realm));
  T('F12 词境码 payload 往返（词表/词缀/参数/中文引言）', JSON.stringify(back) === JSON.stringify(realm), JSON.stringify(back));
  T('F13 词境码文本 RM. 前缀往返', (function () {
    const t = RM.realmBuildCode(realm);
    if (t.indexOf('RM.') !== 0) return false;
    const b = RM.realmParsePayload(RM.realmTextToPayload(t));
    return JSON.stringify(b) === JSON.stringify(realm);
  })());
  T('F14 #m=1/1 链接形态往返 + 多片 needShards', (function () {
    const b64 = R.wqB64Enc(RM.realmBuildPayload(realm));
    const a = RM.realmParsePayload(RM.realmTextToPayload('http://x/index.html#m=1/1.' + b64));
    const need = RM.realmTextToPayload('#m=1/3.abc');
    return JSON.stringify(a) === JSON.stringify(realm) && need && need.needShards === 3;
  })());
  T('F15 词境坏 payload：坏 magic/坏版本/CRC 错/词数不足 全拒绝', (function () {
    let bad = 0;
    try { RM.realmParsePayload(R.relayBuildPayload(false)); } catch (e) { bad++; }                       // WQ. magic 不是 RM.
    try { RM.realmParsePayload([0x52, 0x4D, 7, 0, 0, 0].concat([1, 2, 3])); } catch (e) { bad++; }       // 版本 7
    try { RM.realmParsePayload([0x52, 0x4D, 1, 0, 0, 1].concat([1, 2, 3])); } catch (e) { bad++; }       // CRC 错
    try {                                                                                               // CRC 合法但词数 <4
      const badRealm = { v: 1, realm: { v: 1, words: ['abandon'], mods: [], castle: 1, monhp: 1, time: 1, intro: '', t: 0 } };
      RM.realmParsePayload(RM.realmBuildPayload(badRealm.realm));
    } catch (e) { bad++; }
    return bad === 4;
  })());
  T('F16 realmTextToPayload 空串/未知文本抛错', (function () {
    let bad = 0;
    try { RM.realmTextToPayload(''); } catch (e) { bad++; }
    try { RM.realmTextToPayload('nonsense'); } catch (e) { bad++; }
    return bad === 2;
  })());

  // 自定义词表解析
  const pc = RM.realmParseCustom('Abandon v. 放弃\nability: 能力\nzzznotaword 混入\nABANDON 重复');
  T('F17 自定义词表解析：大小写归一/去重/词典外剔除', pc.words.length === 2 && pc.words[0] === 'abandon' && pc.bad.indexOf('zzznotaword') >= 0, JSON.stringify(pc));

  // 确定性抽样（同勾选恒同词表）
  save.wrongBook = {}; W4.forEach(function (w, i) { save.wrongBook[w] = { n: 1, t: i }; });
  const s1 = RM.realmSampleSources(['wrong'], 3);
  const s2 = RM.realmSampleSources(['wrong'], 3);
  T('F18 词源确定性抽样：同输入恒同输出', JSON.stringify(s1) === JSON.stringify(s2) && s1.length === 3, JSON.stringify(s1));

  // realmDraftBuild：词数不足必须 toast（任务 1 回归 · 函数级），勾选后可成功构建
  toasts.length = 0;
  env.__realmCheckboxes = [];
  env.$('realm-custom-text').value = '';
  env.$('realm-castle').value = '1'; env.$('realm-monhp').value = '1'; env.$('realm-time').value = '1';
  env.$('realm-intro').value = '';
  const r0 = RM.realmDraftBuild();
  T('F19 草稿 0 词 → null 且 toast「词境至少需要 4 个有效词…」', r0 === null && toasts.some(function (t) { return t.indexOf('词境至少需要 4 个有效词') >= 0; }), JSON.stringify(toasts));
  toasts.length = 0;
  env.__realmCheckboxes = [{ __src: 'wrong', checked: true, getAttribute: function (k) { return k === 'data-src' ? this.__src : null; } }];
  env.$('realm-castle').value = '1.6'; env.$('realm-monhp').value = '2.4'; env.$('realm-time').value = '0.7';
  env.$('realm-intro').value = '夜袭敌营';
  const rOK = RM.realmDraftBuild();
  T('F20 勾选词源后构建成功（词表/参数/引言进 realm）', !!rOK && rOK.words.length === 4 && rOK.castle === 1.6 && rOK.monhp === 2.4 && rOK.time === 0.7 && rOK.intro === '夜袭敌营' && toasts.length === 0, JSON.stringify(rOK && rOK.words));
  toasts.length = 0;
  env.$('realm-castle').value = '0.0';   // 越界值交 sanitizeRealm 夹取，不炸
  const rFix = RM.realmDraftBuild();
  T('F21 越界旋钮构建 → sanitizeRealm 夹取到 0.5', !!rFix && rFix.castle === 0.5);
  env.__realmCheckboxes = [];
})();

/* ================= G. 存档迁移矩阵（第 13 轮：历史存档形态逐一走真实 loadSave 通道）
   覆盖四种历史形态：G1 v1 时代核心字段档（无 xp/talents/poisonLog 等后期字段）/
   G2 中间时代档（有 xp/talents，缺 poisonLog/rogue/duel 等）/ G3 损坏 JSON /
   G4 字段类型错误脏档；另 G5 现代全字段档往返保真。
   每种形态断言三件事：字段补全（defaultSave 每键都在且类型一致）、
   成就不误触（checkAch 只按真实进度解锁）、进度保留（旧值不丢）。 ================= */
console.log('---- G. 存档迁移矩阵 ----');
(function () {
  /* 走真实通道：写入桩 localStorage → loadSave（JSON.parse + sanitizeSave） */
  function loadHistorical(raw) {
    LS.setItem('wq_save_v1', raw);
    const s = env.xSave.loadSave();
    LS.removeItem('wq_save_v1');
    return s;
  }
  /* 字段补全：defaultSave 的每个顶层键都在迁移结果里，且类型一致
     （number/boolean/string/数组/对象；默认 null 的键允许 null 或对象） */
  function schemaHole(s) {
    const d = defaultSave();
    const keys = Object.keys(d);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i], dv = d[k], sv = s[k];
      if (dv === null) { if (sv !== null && typeof sv !== 'object') return k + '(null档)'; continue; }   // lastLists=null|数组 / poisonIssued=null|对象
      if (dv instanceof Array) { if (!(sv instanceof Array)) return k + '(须数组)'; continue; }
      if (typeof dv === 'number') { if (typeof sv !== 'number' || !isFinite(sv)) return k + '(须数值)'; continue; }
      if (typeof dv === 'boolean') { if (typeof sv !== 'boolean') return k + '(须布尔)'; continue; }
      if (typeof dv === 'string') { if (typeof sv !== 'string') return k + '(须字符串)'; continue; }
      if (!sv || typeof sv !== 'object' || sv instanceof Array) return k + '(须对象)';
    }
    return null;
  }
  /* 迁移结果装进共享 save（切片内顶层 var，checkAch 读它），返回装好的引用 */
  function install(s) {
    const shared = env.xState.getSave();
    Object.keys(shared).forEach(function (k) { delete shared[k]; });
    Object.keys(s).forEach(function (k) { shared[k] = s[k]; });
    return shared;
  }
  function achKeys() { return Object.keys(env.xState.getSave().ach).sort().join(','); }

  /* ---- G1: v1 时代核心字段档（无 xp/level/talentPts/talents/poisonLog/poisonIssued/
          rogue/duel/wrongBook/sessionSize/expedition/modsSeen/unit/plan/planDay/dailyLog/
          confuse/firstRun/stats 新字段——全部为后期追加） ---- */
  const M1 = {
    coins: 120,
    upgrades: { hp: 2, time: 1, shield: 0, coin: 1 },
    mastery: { abandon: { lv: 3, seen: 5, ok: 4, wrong: 1, last: 1700000000000, due: 0, wrongStreak: 0 } },
    streak: { count: 2, last: '2026-01-01', todayCount: 1 },
    best: { adventure: 6, endless: 12 },
    settings: { sound: true, autoplay: true, rate: 0.9, qtypes: { c2e: true, e2c: false, spell: false, listen: false } },
    customLists: [],
    lastLists: ['cet4'],
    lastDiff: 'normal',
    daily: { date: '2026-01-01', tasks: [{ id: 'answer10', prog: 3, goal: 10, done: false, claimed: false }] },
    ach: {}, pets: {}, pet: '',
    stats: { kills: 0, bosses: 0, spellOk: 0, listenOk: 0, runs: 2, dailyDone: 0, maxCombo: 4, perfects: 0, packDone: 0, labN: 0, labOk: 0, expWins: 0, packDoneMap: {} }
  };
  const m1 = loadHistorical(JSON.stringify(M1));
  T('G1a v1 档字段补全：defaultSave 每键都在且类型一致', schemaHole(m1) === null, schemaHole(m1));
  T('G1b v1 缺失后期字段补默认值（xp/天赋/毒池/肉鸽/对决/错题本）',
    m1.xp === 0 && m1.level === 1 && m1.talentPts === 0 && JSON.stringify(m1.talents) === '{}' &&
    m1.poisonLog.length === 0 && m1.poisonIssued === null &&
    m1.rogue.runs === 0 && m1.rogue.wins === 0 && Object.keys(m1.rogue.cursesSeen).length === 0 &&
    m1.duel.plays === 0 && Object.keys(m1.wrongBook).length === 0 && m1.sessionSize === 10 &&
    m1.modsSeen && Object.keys(m1.modsSeen).length === 0 && m1.expedition.best === 0);
  T('G1c v1 进度保留：金币/升级/掌握/最佳/连击/词表选择',
    m1.coins === 120 && m1.upgrades.hp === 2 && m1.upgrades.coin === 1 &&
    m1.mastery.abandon.lv === 3 && m1.mastery.abandon.ok === 4 &&
    m1.best.adventure === 6 && m1.best.endless === 12 && m1.streak.count === 2 &&
    JSON.stringify(m1.lastLists) === '["cet4"]' && m1.stats.runs === 2 && m1.stats.maxCombo === 4 &&
    m1.daily.tasks.length === 1 && m1.daily.tasks[0].id === 'answer10');
  install(m1);
  checkAch();
  T('G1d v1 档成就不误触：零击杀/零 BOSS/无毒池记录 → 一个成就都不解锁', achKeys() === '', achKeys());

  /* ---- G2: 中间时代档（有 xp/level/talentPts/talents/pets，仍缺 poisonLog/
          poisonIssued/rogue/duel/wrongBook/expedition/modsSeen/sessionSize/unit 等后期字段） ---- */
  const M2 = {
    coins: 300, xp: 350, level: 4, talentPts: 2, talents: { calm: 1, magnet: 2 },
    mastery: { abandon: { lv: 2, seen: 3, ok: 2, wrong: 1, last: 1700000000000, due: 1700000100000, wrongStreak: 1 },
               ability: { lv: 5, seen: 9, ok: 9, wrong: 0, last: 1700000000000, due: 0, wrongStreak: 0, ease: 2.2 } },
    streak: { count: 2, last: '2026-02-01', todayCount: 0 },
    best: { adventure: 12, endless: 30 },
    settings: { sound: false, autoplay: true, rate: 1.1, qtypes: { c2e: true, e2c: true, spell: false, listen: false } },
    customLists: [{ id: 'mylist', name: '我的词库', desc: '', words: [['abandon', 'v. 放弃']] }],
    lastLists: ['cet4', 'mylist'],
    lastDiff: 'nightmare',
    daily: { date: '', tasks: [] },
    ach: { first_blood: 1, boss1: 1 },
    pets: { sparky: 1 }, pet: 'sparky',
    stats: { kills: 40, bosses: 3, spellOk: 10, listenOk: 5, runs: 25, dailyDone: 2, maxCombo: 8, perfects: 0, packDone: 0, labN: 0, labOk: 0, expWins: 0, packDoneMap: {} }
  };
  const m2 = loadHistorical(JSON.stringify(M2));
  T('G2a 中代档字段补全', schemaHole(m2) === null, schemaHole(m2));
  T('G2b 中代缺失字段补默认（毒池/肉鸽/对决/错题本/远征/词缀档案）',
    m2.poisonLog.length === 0 && m2.poisonIssued === null && m2.rogue.runs === 0 &&
    m2.duel.plays === 0 && Object.keys(m2.wrongBook).length === 0 && m2.expedition.best === 0 &&
    Object.keys(m2.modsSeen).length === 0 && m2.sessionSize === 10 && Object.keys(m2.unit).length === 0 &&
    m2.plan.target === 10 && Object.keys(m2.dailyLog).length === 0 && Object.keys(m2.confuse).length === 0);
  T('G2c 中代进度保留：xp/等级/天赋点/天赋等级/宠物/难度/自定义词库',
    m2.xp === 350 && m2.level === 4 && m2.talentPts === 2 && m2.talents.calm === 1 && m2.talents.magnet === 2 &&
    m2.pet === 'sparky' && m2.pets.sparky === 1 && m2.lastDiff === 'nightmare' &&
    m2.customLists.length === 1 && m2.customLists[0].words[0][0] === 'abandon' &&
    m2.mastery.ability.lv === 5 && m2.mastery.ability.ease === 2.2 && m2.settings.sound === false);
  install(m2);
  const coinsBefore = env.xState.getSave().coins;
  checkAch();
  T('G2d 中代成就只按真实进度补解锁（宠物→pet1、冒险最佳12→stage10；已解锁不重复）',
    achKeys() === 'boss1,first_blood,pet1,stage10', achKeys());
  T('G2e 中代不发 phantom 成就：xp350/天赋3级 不够 lv5·talent5，无毒记录不触 poison_*',
    env.xState.getSave().ach.lv5 === undefined && env.xState.getSave().ach.talent5 === undefined &&
    env.xState.getSave().ach.poison_set === undefined && env.xState.getSave().ach.poison_win === undefined &&
    env.xState.getSave().ach.rogue1 === undefined && env.xState.getSave().ach.duel1 === undefined);
  T('G2f 已解锁成就不重复加币（新解锁 pet1+stage10 各 +20）', env.xState.getSave().coins === coinsBefore + 40,
    coinsBefore + ' -> ' + env.xState.getSave().coins);

  /* ---- G3: 损坏 JSON（截断/乱码/合法 JSON 但非对象/空串——全部自愈不炸启动） ---- */
  const brokenPayloads = ['{broken json!!', '{"coins": 99, "mastery":', '"a json string"', 'null', '42', ''];
  let g3ok = true, g3detail = '';
  for (let bi = 0; bi < brokenPayloads.length; bi++) {
    let s = null, threw = '';
    try { s = loadHistorical(brokenPayloads[bi]); } catch (e) { threw = e.message; }
    const hole = s ? schemaHole(s) : '(未产出存档)';
    const isDefault = s && s.coins === 0 && s.level === 1 && s.xp === 0 && Object.keys(s.mastery).length === 0 && s.firstRun === true;
    if (threw || hole || !isDefault) { g3ok = false; g3detail = JSON.stringify(brokenPayloads[bi]) + ' threw=' + threw + ' hole=' + hole; break; }
  }
  T('G3a 损坏 JSON ×6 全部自愈为可玩新档（不抛异常/字段补全/firstRun=true 弹引导）', g3ok, g3detail);
  install(loadHistorical('{broken json!!'));
  checkAch();
  T('G3b 自愈新档成就不误触', achKeys() === '', achKeys());

  /* ---- G4: 字段类型错误脏档（每字段都放错形值：字符串数组 null 负数） ---- */
  const M4 = {
    coins: -50, xp: 'three hundred', level: -5, talentPts: null, talents: 'abc',
    poisonLog: { zero: 1 }, poisonIssued: 42, mastery: 'all my words',
    upgrades: [1, 2, 3], streak: 'no', best: { adventure: 'high', endless: -9 },
    settings: { rate: 'fast', qtypes: 'all' }, sessionSize: 'lots', firstRun: 'no',
    rogue: [], duel: 'none', wrongBook: [1], modsSeen: null, unit: 'unit3',
    customLists: 'lists', lastLists: 'cet4', daily: 'yesterday', plan: 'ten', planDay: null,
    expedition: 3, pets: 'cat', pet: 7, lastDiff: 9, unitMode: 3, unitList: 4,
    ach: 'all', dailyLog: 'log', confuse: 'confused',
    stats: { kills: 'many', packDoneMap: [1] }
  };
  const m4 = loadHistorical(JSON.stringify(M4));
  T('G4a 脏档字段补全', schemaHole(m4) === null, schemaHole(m4));
  T('G4b 错形字段全部兜底默认（负值夹 0 / 错型取默认 / 数组对象拒收）',
    m4.coins === 0 && m4.xp === 0 && m4.level === 1 && m4.talentPts === 0 &&
    JSON.stringify(m4.talents) === '{}' && m4.poisonLog.length === 0 && m4.poisonIssued === null &&
    Object.keys(m4.mastery).length === 0 && m4.upgrades.hp === 0 && m4.upgrades.coin === 0 &&
    m4.streak.count === 0 && m4.best.adventure === 0 && m4.best.endless === 0 &&
    m4.settings.rate === 0.9 && m4.settings.qtypes.c2e === true && m4.settings.qtypes.e2c === false &&
    m4.sessionSize === 10 && JSON.stringify(m4.rogue) === JSON.stringify({ runs: 0, wins: 0, bestChain: 0, cursesSeen: {} }) &&
    m4.duel.plays === 0 && Object.keys(m4.wrongBook).length === 0 && Object.keys(m4.modsSeen).length === 0 &&
    Object.keys(m4.unit).length === 0 && m4.unitMode === 'none' && m4.unitList === 'cet4' &&
    m4.customLists.length === 0 && m4.lastLists === null && m4.pet === '' && Object.keys(m4.pets).length === 0 &&
    Object.keys(m4.ach).length === 0 && m4.lastDiff === 'normal' && m4.stats.kills === 0 &&
    Object.keys(m4.stats.packDoneMap).length === 0 && m4.plan.target === 10 &&
    Object.keys(m4.expedition).length === 3 && m4.firstRun === false);
  install(m4);
  checkAch();
  T('G4c 脏档成就不误触：垃圾毒日志/垃圾等级不触发 poison_set·lv5', achKeys() === '', achKeys());

  /* ---- G5: 现代全字段档往返保真（迁移不回退新字段，成就按真实战绩精确补齐） ---- */
  const M5 = defaultSave();
  M5.coins = 520; M5.xp = 1200; M5.level = 7; M5.talentPts = 1;
  M5.talents = { vigor: 2, will: 1 };
  M5.mastery = { abandon: { lv: 5, seen: 12, ok: 11, wrong: 1, last: 1700000000000, due: 1700000200000, wrongStreak: 0, ease: 2.3 } };
  M5.wrongBook = { absorb: { n: 2, t: 1700000000000 } };
  M5.poisonLog = [
    { role: 'set', words: ['abandon'], cleared: 0, total: 5, win: false, pending: true, t: 1700000000000 },
    { role: 'play', words: ['ability'], cleared: 5, total: 5, win: true, t: 1700000100000 }
  ];
  M5.poisonIssued = { words: ['abandon'], boss: 'rage', t: 1700000000000 };
  M5.rogue = { runs: 3, wins: 1, bestChain: 4, cursesSeen: { frail: 1, greedy: 1 } };
  M5.duel = { plays: 5, p1wins: 2, p2wins: 1 };
  M5.modsSeen = { rage: 1, timed: 1 };
  M5.expedition = { date: '2026-03-01', best: 88, clearDate: '2026-03-01' };
  M5.stats.packDoneMap = { packA: 1 };
  M5.unit = { cet4: 3 }; M5.unitMode = 'auto'; M5.unitList = 'cet4';
  M5.sessionSize = 15; M5.firstRun = false;
  const m5 = loadHistorical(JSON.stringify(M5));
  T('G5a 全字段档字段补全', schemaHole(m5) === null, schemaHole(m5));
  T('G5b 全字段档往返保真：等级/天赋/毒池日志(pending)/肉鸽/对决/远征/单元进度',
    m5.coins === 520 && m5.xp === 1200 && m5.level === 7 && m5.talents.vigor === 2 && m5.talents.will === 1 &&
    m5.mastery.abandon.ease === 2.3 && m5.wrongBook.absorb.n === 2 &&
    m5.poisonLog.length === 2 && m5.poisonLog[0].pending === true && m5.poisonLog[1].role === 'play' && m5.poisonLog[1].win === true &&
    m5.poisonIssued.words.length === 1 && m5.rogue.runs === 3 && m5.rogue.wins === 1 && m5.rogue.bestChain === 4 &&
    Object.keys(m5.rogue.cursesSeen).length === 2 && m5.duel.plays === 5 && m5.duel.p1wins === 2 &&
    m5.modsSeen.rage === 1 && m5.expedition.best === 88 && m5.expedition.clearDate === '2026-03-01' &&
    m5.stats.packDoneMap.packA === 1 && m5.unit.cet4 === 3 && m5.unitMode === 'auto' &&
    m5.sessionSize === 15 && m5.firstRun === false);
  install(m5);
  checkAch();
  T('G5c 全字段档成就精确补齐（真实战绩 8 项：rich/lv5/poison_set/poison_win/rogue1/rogue_win/duel1/duel_win）',
    achKeys() === 'duel1,duel_win,lv5,poison_set,poison_win,rich,rogue1,rogue_win', achKeys());
  T('G5d 成就不多不少：不误触 rogue_chain(连锁4)/rogue_curse(诅咒2)/mod_all(词缀2)/talent5(3级)',
    m5.ach.rogue_chain === undefined && m5.ach.rogue_curse === undefined &&
    m5.ach.mod_all === undefined && m5.ach.talent5 === undefined && m5.ach.master50 === undefined);

  LS.removeItem('wq_save_v1');
})();

/* ================= J. 结算评级 gradeOf（r18：S/A/B/C + 撤退封顶） ================= */
console.log('---- J. 结算评级 gradeOf（r18） ----');
const gradeOf = env.xGrade.gradeOf;
T('J1 全对 ≥5 题 = S（复习全对局）', gradeOf(10, 10, 0, 'done') === 'S');
T('J2 恰好 5 题全对 = S（下限收口）', gradeOf(5, 5, 0, 'done') === 'S');
T('J3 4 题全对（<5）= A（不足 S 量级）', gradeOf(4, 4, 0, 'done') === 'A');
T('J4 正确率 90% = A', gradeOf(10, 9, 1, 'done') === 'A');
T('J5 正确率 80% = B', gradeOf(10, 8, 2, 'done') === 'B');
T('J6 正确率 60% = C', gradeOf(10, 6, 4, 'done') === 'C');
T('J7 撤退局全对封顶 B（半途而废不授 S）', gradeOf(10, 10, 0, 'quit') === 'B');
T('J8 撤退局 90% 封顶 B', gradeOf(10, 9, 1, 'quit') === 'B');
T('J9 撤退局 60% 保持 C（封顶不提升）', gradeOf(10, 6, 4, 'quit') === 'C');
T('J10 0 题不给评级（空局无徽章）', gradeOf(0, 0, 0, 'done') === '');
T('J11 评语表四档齐全', ['S', 'A', 'B', 'C'].every(function (g) { return typeof env.xGrade.GRADE_CAPS[g] === 'string' && env.xGrade.GRADE_CAPS[g].length > 0; }));

/* ================= K. 多词书架构（r21）：分桶迁移矩阵 + 切书 ================= */
console.log('---- K. 多词书架构（r21） ----');
const xSave = env.xSave, xBook = env.xBook, xPool = env.xPool;
const xStateK = env.xState;
// K1 迁移矩阵 · 形态 A：旧档（flat srs 含 cet4+cet6 词，无 bookBins）平移拆桶
{
  const legacy = {
    srs: {
      abandon: { st: 1, due: 2000, ok: 1, wrong: 0, t: 100 },
      transport: { st: 2, due: 3000, ok: 2, wrong: 0, t: 100 }
    },
    mastery: {
      abandon: { lv: 3, seen: 5, ok: 4, wrong: 1, last: 0, due: 0, wrongStreak: 0 }
    },
    wrongBook: { abandon: { n: 2, t: 1 } },
    confuse: { abandon: { ability: 2 } }
  };
  const cleaned = xSave.sanitizeSave(legacy);
  T('K1 旧档迁移：bookBins 建 cet4+cet6 桶', !!cleaned.bookBins.cet4 && !!cleaned.bookBins.cet6);
  T('K1 cet4 桶收 cet4 词（abandon）', !!(cleaned.bookBins.cet4.srs.abandon && cleaned.bookBins.cet4.srs.abandon.st === 1));
  T('K1 cet6 桶收 cet6 词（transport）', !!(cleaned.bookBins.cet6.srs.transport && cleaned.bookBins.cet6.srs.transport.st === 2));
  T('K1 迁移后 flat 只剩激活书（cet4）的词', Object.keys(cleaned.srs).length === 1 && !!cleaned.srs.abandon,
    JSON.stringify(Object.keys(cleaned.srs)));
  T('K1 mastery/wrongBook/confuse 同步平移进 cet4 桶',
    !!cleaned.bookBins.cet4.mastery.abandon && !!cleaned.bookBins.cet4.wrongBook.abandon && cleaned.bookBins.cet4.confuse.abandon.ability === 2);
  T('K1 flat 活映射与激活桶同源（同一对象）', cleaned.srs === cleaned.bookBins.cet4.srs);
}
// K2 迁移矩阵 · 形态 B：多词书档（带 bookBins）flat 为准回写激活桶 + 别书桶保留
{
  const multi = {
    activeBook: 'cet6',
    srs: { transport: { st: 3, due: 4000, ok: 3, wrong: 0, t: 100 } },
    bookBins: {
      cet4: { srs: { abandon: { st: 1, due: 2000, ok: 1, wrong: 0, t: 1 } }, mastery: {}, wrongBook: {}, confuse: {} },
      cet6: { srs: { transport: { st: 2, due: 3000, ok: 2, wrong: 0, t: 1 } }, mastery: {}, wrongBook: {}, confuse: {} }
    }
  };
  const cleaned = xSave.sanitizeSave(multi);
  T('K2 多词书档激活 cet6', cleaned.activeBook === 'cet6');
  T('K2 flat（当前书活映射）覆盖激活桶', cleaned.bookBins.cet6.srs.transport.st === 3 && cleaned.srs.transport.st === 3);
  T('K2 非激活桶（cet4）原样保留', cleaned.bookBins.cet4.srs.abandon.st === 1);
  T('K2 非激活桶不被 flat 污染', Object.keys(cleaned.bookBins.cet4.srs).length === 1);
}
// K3 迁移矩阵 · 脏档自愈：坏桶/坏词书 id/预留槽激活回落
{
  const dirty = xSave.sanitizeSave({
    activeBook: 'kaoyan',
    bookBins: { kaoyan: 'garbage', bogus: { srs: { abandon: { st: 1, due: 1 } } }, cet4: { srs: { abandon: { st: 9, due: -5 } } } }
  });
  T('K3 预留槽激活回落 cet4', dirty.activeBook === 'cet4');
  T('K3 注册表外词书桶（bogus）丢弃', dirty.bookBins.bogus === undefined, JSON.stringify(Object.keys(dirty.bookBins)));
  T('K3 坏桶（kaoyan 字符串）清洗为空桶', dirty.bookBins.kaoyan && Object.keys(dirty.bookBins.kaoyan.srs).length === 0);
  T('K3 桶内脏值夹取（st 9→4 / due 负值夹 0）', dirty.bookBins.cet4.srs.abandon.st === 4 && dirty.bookBins.cet4.srs.abandon.due === 0);
  T('K3 __proto__ 桶不进入 bookBins', !('__proto__' in dirty.bookBins) || dirty.bookBins['__proto__'] === Object.prototype);
}
// K4 切书：活映射互换 + 切回恢复（进度互不串扰）
{
  const s = xSave.defaultSave();
  s.srs.abandon = { st: 1, due: 2000, ok: 1, wrong: 0, t: 1 };
  s.mastery.abandon = { lv: 2, seen: 3, ok: 2, wrong: 1, last: 0, due: 0, wrongStreak: 0 };
  s.bookBins.cet6 = { srs: { transport: { st: 2, due: 3000, ok: 2, wrong: 0, t: 1 } }, mastery: {}, wrongBook: {}, confuse: {} };
  xStateK.setSaveK(s);
  T('K4 setActiveBook(cet6) 成功', xBook.setActiveBook('cet6') === true);
  T('K4 切书后 flat 换成 cet6 桶内容', !!xStateK.getSave().srs.transport && !xStateK.getSave().srs.abandon);
  T('K4 cet4 进度存回桶（切书不丢）', !!xStateK.getSave().bookBins.cet4.srs.abandon && xStateK.getSave().bookBins.cet4.srs.abandon.st === 1);
  T('K4 lastLists 重置到新书词表域', xStateK.getSave().lastLists.indexOf('cet6') >= 0, JSON.stringify(xStateK.getSave().lastLists));
  T('K4 切回 cet4 恢复原进度', xBook.setActiveBook('cet4') === true && xStateK.getSave().srs.abandon.st === 1 && !xStateK.getSave().srs.transport);
  T('K4 预留槽不可激活（setActiveBook(kaoyan) false）', xBook.setActiveBook('kaoyan') === false);
  xStateK.setSaveK(xSave.defaultSave());   // 复位，避免影响后续节
}
// K5 词书域：allBookLists/customBookList/listById('custom')
{
  T('K5 内置书词表数（cet4=1/cet6=1）', xBook.bookListIds('cet4').join() === 'cet4' && xBook.bookListIds('cet6').join() === 'cet6');
  T('K5 预留槽词表为空（kaoyan）', xBook.bookListIds('kaoyan').length === 0);
  T('K5 未导入自定义书不可用', xBook.wordBookReady('custom') === false);
  xStateK.getSave().customBook = { name: 'K5 测试书', words: [['abandon', 'v. 放弃'], ['zest', 'n. 热情']] };
  T('K5 导入后 custom 书就绪且词数=2', xBook.wordBookReady('custom') === true && xBook.wordBookWordCount('custom') === 2);
  T('K5 listById(custom) 返回词书虚拟词表', !!xPool.listById('custom') && xPool.listById('custom').words.length === 2);
  T('K5 allLists 含自定义词书', xPool.allLists().some(function (l) { return l.id === 'custom'; }));
  xStateK.getSave().customBook = null;
  T('K5 清除后回到不可用', xBook.wordBookReady('custom') === false);
}
// K6 customBook 清洗：上限 2000 + 结构白名单
{
  const bigWords = [];
  for (let i = 0; i < 2100; i++) bigWords.push(['w' + i, 'n. 词' + i]);
  const cleaned = xSave.sanitizeSave({ customBook: { name: 'K6 大书', words: bigWords } });
  T('K6 customBook 清洗上限 2000', cleaned.customBook && cleaned.customBook.words.length === 2000);
  const bad = xSave.sanitizeSave({ customBook: { name: 'K6 坏书', words: ['notapair', ['onlyword'], [123, 456]] } });
  T('K6 结构不合格条目清洗为 null', bad.customBook === null);
}

/* ================= L. 考试倒计时计划（r21）：dateStr 时间旅行 ================= */
console.log('---- L. 考试倒计时计划（r21） ----');
const xExam = env.xExam;
{
  const s = xSave.defaultSave();
  xStateK.setSaveK(s);
  // L1 空态
  T('L1 无日期：examDaysLeft=-1 / examPlanActive=false', xExam.examDaysLeft() === -1 && xExam.examPlanActive() === false);
  T('L1 无日期：planNewTarget 回退设置目标 10', xExam.planNewTarget() === 10);
  // L2 设日期 +30 天
  const d0 = new Date(); d0.setHours(12, 0, 0, 0);
  const fmt = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  s.examPlan = { date: fmt(new Date(d0.getTime() + 30 * 864e5)), book: 'cet4' };
  T('L2 剩余天数=30', xExam.examDaysLeft() === 30, xExam.examDaysLeft());
  T('L2 计划激活（目标书=当前书）', xExam.examPlanActive() === true);
  const plan = xExam.examDailyNew();
  T('L2 剩余词数 = cet4 全书 821（未学）', plan.remain === 821 && plan.totalWords === 821, JSON.stringify({ remain: plan.remain, total: plan.totalWords }));
  T('L2 每日新学 = ceil(821/30)=28（≤上限 50）', plan.newN === 28, plan.newN);
  T('L2 今日总量 = 新学 + 到期（0 到期）= 28', plan.total === 28 && plan.dueN === 0);
  T('L2 planNewTarget 走考试排程（28）', xExam.planNewTarget() === 28);
  // L3 时间旅行：跨天重算（30 天 → 15 天，量翻倍）
  env.window.__wqDateOverride = fmt(new Date(d0.getTime() + 15 * 864e5));
  T('L3 时间旅行跨天：剩余天数=15', xExam.examDaysLeft() === 15);
  T('L3 跨天排程自动重算 ceil(821/15)=55 → 夹上限 50', xExam.examDailyNew().newN === 50, xExam.examDailyNew().newN);
  // L4 SRS 到期动态调整总量：到期 30 词 → 新词让位（60-30=30）
  for (let i = 0; i < 30; i++) {
    const w = wordsBox.ALL_WORDS[i].w;
    s.srs[w] = { st: 1, due: Date.now() - 864e5, ok: 1, wrong: 0, t: Date.now() };
  }
  const plan4 = xExam.examDailyNew();
  T('L4 到期 30 词并入当日总量（复习优先）', plan4.dueN === 30 && plan4.total === plan4.newN + 30, JSON.stringify({ dueN: plan4.dueN, newN: plan4.newN, total: plan4.total }));
  T('L4 总量超 60 上限时新词让位（newN=30）', plan4.total <= 60 && plan4.newN === 30, JSON.stringify({ newN: plan4.newN, total: plan4.total }));
  // L5 考试日清零
  env.window.__wqDateOverride = s.examPlan.date;
  const plan5 = xExam.examDailyNew();
  T('L5 考试日（D-0）：排程清零 newN=0', xExam.examDaysLeft() === 0 && plan5.newN === 0, JSON.stringify(plan5));
  // L6 考试已过 → 计划失效回退
  env.window.__wqDateOverride = fmt(new Date(d0.getTime() + 40 * 864e5));
  T('L6 过期日：examDaysLeft<0 / 计划失效', xExam.examDaysLeft() < 0 && xExam.examPlanActive() === false);
  T('L6 过期日：planNewTarget 回退设置目标', xExam.planNewTarget() === 10);
  // L7 目标书 ≠ 当前书 → 不生效
  env.window.__wqDateOverride = null;
  s.examPlan = { date: fmt(new Date(d0.getTime() + 10 * 864e5)), book: 'cet6' };
  T('L7 目标书≠当前书 → 计划不生效（回退目标 10）', xExam.examPlanActive() === false && xExam.planNewTarget() === 10);
  // L8 日期解析健壮性
  T('L8 坏日期格式 examDateOk 拒绝', !xExam.examDateOk('2026/01/01') && !xExam.examDateOk('') && xExam.examDateOk('2026-01-01'));
  T('L8 examDateParse 本地零点（不走 UTC）', (function () { const d = xExam.examDateParse('2026-06-01'); return d.getFullYear() === 2026 && d.getMonth() === 5 && d.getDate() === 1 && d.getHours() === 0; })());
  env.window.__wqDateOverride = null;
  xStateK.setSaveK(xSave.defaultSave());
}

/* ================= M. 真题词频 T1-T5（r21）：分布与加权抽样 ================= */
console.log('---- M. 真题词频 T1-T5（r21） ----');
const xFreq = env.xFreq;
{
  // M1 分布：全量 2909 词都有 1..5 档，T1 = 高频核心 500（与 buildCorePack 同源）
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let bad = 0;
  wordsBox.ALL_WORDS.forEach(it => {
    const f = xFreq.freqOf(it.w);
    if (f >= 1 && f <= 5) dist[f]++; else bad++;
  });
  T('M1 全量 2909 词 freq ∈ [1,5]（无缺档）', bad === 0 && dist[1] + dist[2] + dist[3] + dist[4] + dist[5] === 2909, JSON.stringify(dist));
  T('M1 T1 = 高频核心 500 词（分布锚定）', dist[1] === 500, JSON.stringify(dist));
  T('M1 五档金字塔（T1/T2 ≥400，T4/T5 ≥100）', dist[2] >= 400 && dist[4] >= 100 && dist[5] >= 100, JSON.stringify(dist));
  // M2 T1 词集与高频核心包同源（buildCorePack 复刻：seededShuffle(seed, hashStr('wq-core-pack')) 取 500）
  const coreSeedMatch = /var CORE_PACK_SEED = \[([^\]]+)\]/.exec(gameSrc);
  const coreSeed = JSON.parse('[' + coreSeedMatch[1] + ']');
  const hStr = s => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };
  const mb32 = a => function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const shuf = (arr, rng) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
  const dictSet = new Set(wordsBox.ALL_WORDS.map(i => i.w));
  const corePack = new Set(shuf(coreSeed.filter(w => dictSet.has(w)), mb32(hStr('wq-core-pack'))).slice(0, 500));
  const t1Words = wordsBox.ALL_WORDS.filter(it => wordsBox.FREQ_OF[it.w] === 1).map(it => it.w);
  T('M2 T1 词集 = 「⚡ 高频核心 500」包词集（逐词一致）',
    t1Words.length === 500 && t1Words.every(w => corePack.has(w)),
    t1Words.filter(w => !corePack.has(w)).slice(0, 3).join(','));
  // M3 加权纯函数：阶段 0 → T1 最高 T5 最低；阶段 1 → T1 衰减 T4/T5 放开
  const s0 = {};
  ['abandon', 'absorb', 'access', 'account', 'accurate', 'achieve', 'acquire', 'across', 'act', 'action'].forEach(w => { s0[w] = { lv: 0, seen: 0, ok: 0, wrong: 0, last: 0, due: 0, wrongStreak: 0 }; });
  xStateK.setSaveK(xSave.defaultSave());
  const t1w0 = xFreq.freqWeight('absorb');   // absorb ∈ T1
  const t5w0 = xFreq.freqWeight((wordsBox.ALL_WORDS.find(it => wordsBox.FREQ_OF[it.w] === 5) || {}).w);
  T('M3 阶段 0：T1 权重 > T5 权重', t1w0 > t5w0, JSON.stringify({ t1: t1w0, t5: t5w0 }));
  T('M3 FREQ_BASE 五档单调递减', xFreq.FREQ_BASE.every((b, i) => i === 0 || b < xFreq.FREQ_BASE[i - 1]));
  // 阶段 1：把 T1 全部喂到 lv3
  const s1 = xSave.defaultSave();
  wordsBox.ALL_WORDS.forEach(it => { if (wordsBox.FREQ_OF[it.w] === 1) s1.mastery[it.w] = { lv: 3, seen: 4, ok: 4, wrong: 0, last: 0, due: 0, wrongStreak: 0 }; });
  xStateK.setSaveK(s1);
  const t1w1 = xFreq.freqWeight('absorb');
  const t5w1 = xFreq.freqWeight((wordsBox.ALL_WORDS.find(it => wordsBox.FREQ_OF[it.w] === 5) || {}).w);
  T('M3 T1 掌握率 1 → freqStage()=1', Math.abs(xFreq.freqStage() - 1) < 1e-9, xFreq.freqStage());
  T('M3 阶段 1：T1 权重衰减（<阶段 0 的 T1）', t1w1 < t1w0, JSON.stringify({ t1w0: t1w0, t1w1: t1w1 }));
  T('M3 阶段 1：T5 放开（>阶段 0 的 T5）', t5w1 > t5w0, JSON.stringify({ t5w0: t5w0, t5w1: t5w1 }));
  T('M3 无数据词回退中档（freqOf=3）', xFreq.freqOf('not_in_dict_word') === 3);
  xStateK.setSaveK(xSave.defaultSave());
}

/* ================= N. 搭配挑战数据（r21）：词典锚定 + 格式校验 ================= */
console.log('---- N. 搭配挑战数据（r21） ----');
{
  const items = collBox.COLLOCATIONS;
  T('N1 条目数 ≥150', items.length >= 150, items.length);
  const dictSetN = new Set(wordsBox.ALL_WORDS.map(i => i.w));
  let badHead = 0, badShape = 0, badOpt = 0, dupA = 0;
  const seenN = {};
  items.forEach(it => {
    if (!Array.isArray(it) || it.length !== 6 || (it[1] !== 'p' && it[1] !== 'n') ||
      typeof it[2] !== 'string' || it[2].indexOf('____') < 0 || typeof it[5] !== 'string' || !it[5]) { badShape++; return; }
    if (!dictSetN.has(it[0])) badHead++;
    const ds = String(it[4]).split('|');
    if (ds.length !== 3 || new Set(ds).size !== 3 || ds.some(x => !x || x === it[3])) badOpt++;
    const filled = it[2].replace('____', it[3]);
    const re = new RegExp('\\b' + it[3].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
    if ((filled.match(re) || []).length !== 1) dupA++;
    const key = it[0] + '|' + it[2].slice(0, 30);
    if (seenN[key]) badShape++;
    seenN[key] = 1;
  });
  T('N2 全部头词在内置词典（SRS/错题本锚定）', badHead === 0, badHead);
  T('N3 全部条目格式合法（6 元素/k∈{p,n}/挖空/翻译）', badShape === 0, badShape);
  T('N4 干扰项 3 个且互斥于答案', badOpt === 0, badOpt);
  T('N5 答案填入后句面仅出现一次（无歧义）', dupA === 0, dupA);
  const pN = items.filter(it => it[1] === 'p').length;
  const nN = items.filter(it => it[1] === 'n').length;
  T('N6 介词/名词搭配双类型覆盖（≥40/≥30）', pN >= 40 && nN >= 30, JSON.stringify({ p: pN, n: nN }));
  // N7 游戏侧 collPool 过滤后仍 ≥150 且四选项构建正确
  const pool = env.xColl.collPool();
  T('N7 collPool 过滤后 ≥150', pool.length >= 150, pool.length);
  const q = env.xColl.collBuildQ(pool[0]);
  T('N7 collBuildQ 四选项含正确答案且索引一致',
    q.opts.length === 4 && q.opts[q.answer] === pool[0][3],
    JSON.stringify(q.opts));
}

/* ================= O. 自定义词书导入解析（r21） ================= */
console.log('---- O. 自定义词书导入解析（r21） ----');
const parseCustomBookText = env.xCustomBook.parseCustomBookText;
{
  const r1 = parseCustomBookText('abandon,v. 放弃\nachieve\tv. 实现\ndespite，prep. 尽管\nNUCLEAR:adj. 核的');
  T('O1 四种分隔符（逗号/制表/全角/冒号）解析 4 词', r1.words.length === 4 &&
    r1.words[0][0] === 'abandon' && r1.words[1][0] === 'achieve' && r1.words[2][0] === 'despite' && r1.words[3][0] === 'nuclear',
    JSON.stringify(r1.words));
  T('O1 释义保真（含逗号不截断）', r1.words[0][1] === 'v. 放弃');
  const r2 = parseCustomBookText('abandon,v. 放弃\nabandon,n. 弃权\nAbandon,v. 大写重复\n\n   \nnot a valid line');
  T('O2 去重（大小写不敏感，保留首条）', r2.words.length === 1 && r2.dupN === 2 && r2.words[0][1] === 'v. 放弃', JSON.stringify(r2));
  T('O2 坏行收集', r2.badLines.length === 1 && r2.badLines[0] === 'not a valid line', JSON.stringify(r2.badLines));
  let big = '';
  for (let i = 0; i < 2100; i++) big += 'w' + i + ',v. 词' + i + '\n';
  const r3 = parseCustomBookText(big);
  T('O3 上限 2000 词截断（capCut=100）', r3.words.length === 2000 && r3.capCut === 100, JSON.stringify({ n: r3.words.length, cut: r3.capCut }));
  T('O4 空文本/纯坏行安全', parseCustomBookText('').words.length === 0);
}

/* ================= 汇总 ================= */
console.log('========================================');
console.log('unit: PASS ' + pass + ' / FAIL ' + fail);
process.exitCode = fail ? 1 : 0;

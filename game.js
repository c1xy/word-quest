/* ============================================================
   单词大冒险 · 游戏逻辑
   依赖：words.js（WORD_LISTS / ALL_WORDS / MEANING_OF）
   ============================================================ */
'use strict';

/* ========================= 小工具 ========================= */
function $(id) { return document.getElementById(id); }
function rnd(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function shuffle(arr) {
  var a = arr.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/* ========================= 存档 ========================= */
var SAVE_KEY = 'wq_save_v1';

function defaultSave() {
  return {
    coins: 0,
    upgrades: { hp: 0, time: 0, shield: 0, coin: 0 },
    mastery: {},            // word -> {lv, seen, ok, wrong, last, due, wrongStreak}
    streak: { count: 0, last: '', todayCount: 0 },
    best: { adventure: 0, endless: 0 },
    settings: {
      sound: true, autoplay: true, bgm: false, rate: 0.9,
      scheduler: 'sm2',     // r20 调度算法：sm2（SM-2 lite 日阶梯）| fsrs（简化版双参数）
      qtypes: { c2e: true, e2c: false, spell: false, listen: false }
    },
    customLists: [],
    lastLists: null,
    lastDiff: 'normal',
    daily: { date: '', tasks: [] },
    ach: {},
    pets: {},
    pet: '',
    stats: { kills: 0, bosses: 0, spellOk: 0, listenOk: 0, runs: 0, dailyDone: 0, maxCombo: 0, perfects: 0, packDone: 0,
      labN: 0, labOk: 0, expWins: 0, packDoneMap: {} },   /* 词根合成实验室 / 每日远征 / 各主题挑战包完成档案 */
    expedition: { date: '', best: 0, clearDate: '' },   /* 每日远征：当日最高分与首通日期 */
    modsSeen: {},         /* 已遭遇过的 BOSS 词缀档案（成就「词缀图鉴」） */
    plan: { target: 10 },
    planDay: { date: '', done: 0, total: 0, complete: false },
    dailyLog: {},
    confuse: {},
    xp: 0,               // 玩家经验（答题/击杀/通关获得）
    level: 1,            // 玩家等级
    talentPts: 0,        // 可用天赋点（每次升级 +1）
    talents: {},         // talentId -> 等级（0 起未解锁）
    unit: {},            // listId -> 当前单元索引（0 起）
    unitMode: 'none',    // none | auto | 单元号(1起)
    unitList: 'cet4',
    wrongBook: {},       // word -> { n: 答错次数, t: 最近答错时间 }
    sessionSize: 10,     // 本局词量（每关怪物数 / 复习总题数）
    poisonLog: [],       // 投毒战绩（谁毒倒了谁）：{ role:'set'|'play', words, cleared, total, win, pending?, t }
    poisonIssued: null,  // 最近一次发出的挑战码内容，用于核对回贴的成绩码
    rogue: { runs: 0, wins: 0, bestChain: 0, cursesSeen: {} },  // 词魂肉鸽档案（出征/加冕/最高连锁/遭遇过的诅咒）
    duel: { plays: 0, p1wins: 0, p2wins: 0 },                   // 双人热座对决战绩（红队/蓝队胜负）
    srs: {},             // 间隔重复排程（r17）：word -> { st: 档位 0-4, due: 到期时间戳, ok, wrong, t: 最近作答 }
                         // 档位 新词(0) → 1天(1) → 3天(2) → 7天(3) → 成熟(4)；旧档缺字段自动补空对象（向后兼容）
    /* r21 多词书分桶：srs/mastery/wrongBook/confuse 是「当前词书」的活映射，
       bookBins[bookId] 保存各词书的桶（当前词书的桶与活映射同源，切书时互换）。
       旧档（无 bookBins）首次加载按 WORD_BOOK_OF 逐词平移拆桶（迁移矩阵「多词书档」形态） */
    activeBook: 'cet4',
    bookBins: {},
    examPlan: { date: '', book: '' },   // r21 考试倒计时：目标日期 YYYY-MM-DD + 目标词书 id（空=未设置）
    customBook: null,    // r21 自定义词书（设置页粘贴导入）：{ name, words: [[w,m],...] }，上限 2000 词
    castle: { wins: 0 }, // r21 单词城堡成长线：守城成功次数（每次完整守城成功 +1）
    firstRun: true       // 新玩家引导条：完成首次冒险通关后置 false 永久隐藏（stageClear）
  };
}

function loadSave() {
  try {
    var raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultSave();
    return sanitizeSave(JSON.parse(raw));
  } catch (e) { return defaultSave(); }
}

/* ---------- 存档语义清洗 ----------
   JSON.parse 的 try/catch 只挡语法错；「导入存档」或旧版本落盘的语义脏数据
   （mastery 变字符串、xp 巨数、lv 负数等）会在启动后的随机位置引爆：
   严格模式下 getM 给字符串属性赋值抛 TypeError（答一题死一题）、addXp 近似死循环
   冻结主线程、结算 '★'.repeat(-1) 抛 RangeError。这里按白名单逐字段校验类型与
   范围（数值夹取、对象/数组类型检查），脏条目就地修正或丢弃，保证 loadSave 产出
   的存档恒定可玩——坏档降级重置字段而不是白屏/死锁。 */
/* ---------- 间隔重复（SM-2 lite 简化）档位表 ----------
   记忆档位：新词(0) → 1 天(1) → 3 天(2) → 7 天(3) → 成熟(4)。
   SRS_INTERVAL_DAYS[i] = 在档位 i 答对后晋升到下一档、间隔多少天再复习：
   新词答对 → 明天复习(1)；1 天档答对 → 3 天后；3 天档答对 → 7 天后；
   7 天档答对 → 晋升「成熟」，此后每 30 天回归一次保持长时记忆（SM-2 lite 简化：
   固定日阶梯，不再引入易变度因子）。答错一律降一档且立即到期（今日重学）。
   sanitizeSave 在首次 loadSave 时就会用到 SRS_STAGE_MAX，故常量前置在本节。 */
var SRS_STAGE_MAX = 4;
var SRS_INTERVAL_DAYS = [1, 3, 7, 30];
var SRS_DUE_CAP = 8.64e15;

function numOr(v, dflt, min, max) {
  var n = (typeof v === 'number' && isFinite(v)) ? v : (typeof v === 'string' && v !== '' && isFinite(+v) ? +v : NaN);
  if (isNaN(n)) return dflt;
  return Math.max(min, Math.min(max, n));
}
function intOr(v, dflt, min, max) { return Math.round(numOr(v, dflt, min, max)); }
function objOr(v) { return (v && typeof v === 'object' && !(v instanceof Array)) ? v : null; }
function arrOr(v) { return (v && v instanceof Array) ? v : null; }
function ownKey(o, k) { return Object.prototype.hasOwnProperty.call(o, k) && k !== '__proto__'; }

/* ---------- r21 词书分桶：四张学习映射的白名单清洗 ----------
   旧档 flat 字段与 bookBins 各桶共用同一套清洗（多词书架构下同一张映射可能
   出现在 flat 与 bin 两处），原 sanitizeSave 内联循环重构为这里的四个函数。 */
function cleanMasteryMap(src) {
  var out = {};
  var m0 = objOr(src);
  if (!m0) return out;
  for (var k in m0) {
    if (!ownKey(m0, k)) continue;
    var m = objOr(m0[k]);
    if (!m) continue;
    out[k] = {
      lv: intOr(m.lv, 0, 0, 5),
      seen: intOr(m.seen, 0, 0, 1e9),
      ok: intOr(m.ok, 0, 0, 1e9),
      wrong: intOr(m.wrong, 0, 0, 1e9),
      last: intOr(m.last, 0, 0, 8.64e15),
      due: intOr(m.due, 0, 0, 8.64e15),
      wrongStreak: intOr(m.wrongStreak, 0, 0, 999),
      ease: numOr(m.ease, 2.0, 1.2, 2.8)
    };
  }
  return out;
}
function cleanWrongBookMap(src) {
  var out = {};
  var w0 = objOr(src);
  if (!w0) return out;
  for (var k in w0) {
    if (!ownKey(w0, k)) continue;
    var wb = objOr(w0[k]);
    if (wb) out[k] = { n: intOr(wb.n, 1, 0, 1e9), t: intOr(wb.t, 0, 0, 8.64e15) };
  }
  return out;
}
function cleanConfuseMap(src) {
  var out = {};
  var c0 = objOr(src);
  if (!c0) return out;
  for (var k in c0) {
    if (!ownKey(c0, k)) continue;
    var cf = objOr(c0[k]);
    if (!cf) continue;
    var row = {};
    for (var ck in cf) if (ownKey(cf, ck)) row[ck] = intOr(cf[ck], 1, 0, 1e9);
    out[k] = row;
  }
  return out;
}
function cleanSrsMap(src) {
  var out = {};
  var s0 = objOr(src);
  if (!s0) return out;
  for (var k in s0) {
    if (!ownKey(s0, k)) continue;
    var sr = objOr(s0[k]);
    if (!sr) continue;
    var row = {
      st: intOr(sr.st, 0, 0, SRS_STAGE_MAX),
      due: intOr(sr.due, 0, 0, SRS_DUE_CAP),
      ok: intOr(sr.ok, 0, 0, 1e9),
      wrong: intOr(sr.wrong, 0, 0, 1e9),
      t: intOr(sr.t, 0, 0, 8.64e15)
    };
    /* r20 FSRS 简化版双参数（D 难度 1-10 / S 稳定性天数）：白名单放行，脏值夹取；
       旧档无 d/s 字段 → 保持原五字段形态（向后兼容，SM-2 语义零变化） */
    if (sr.d !== undefined) row.d = numOr(sr.d, 6, 1, 10);
    if (sr.s !== undefined) row.s = numOr(sr.s, 1, 0.1, 3650);
    out[k] = row;
  }
  return out;
}

/* r21 词书注册 id 白名单（words.js WORD_BOOKS；words.js 缺失时只认两个内置书） */
var WORD_BOOK_IDS = (function () {
  try {
    if (typeof WORD_BOOKS !== 'undefined' && WORD_BOOKS instanceof Array) {
      return WORD_BOOKS.filter(function (b) { return b && typeof b.id === 'string'; }).map(function (b) { return b.id; });
    }
  } catch (e) {}
  return ['cet4', 'cet6', 'custom'];
})();
var CUSTOM_BOOK_MAX = 2000;   // r21 自定义词书词量上限（导入与清洗同源）

function sanitizeSave(src) {
  var s = objOr(src);
  var d = defaultSave();
  if (!s) return d;
  var i, k;
  /* 标量：数值夹取 */
  d.coins = intOr(s.coins, 0, 0, 99999999);
  d.xp = intOr(s.xp, 0, 0, 999999);
  d.level = intOr(s.level, 1, 1, 999);
  d.talentPts = intOr(s.talentPts, 0, 0, 999);
  d.sessionSize = intOr(s.sessionSize, 10, 1, 100);
  if (typeof s.lastDiff === 'string') d.lastDiff = s.lastDiff;   /* startRun 侧有 DIFFS[diffKey]||normal 兜底 */
  if (typeof s.pet === 'string') d.pet = s.pet;
  if (typeof s.unitMode === 'string') d.unitMode = s.unitMode;
  if (typeof s.unitList === 'string') d.unitList = s.unitList;
  /* firstRun 引导条标记：新档默认 true；旧版本存档没有该字段 → 视为老玩家 false（不弹引导） */
  d.firstRun = (typeof s.firstRun === 'boolean') ? s.firstRun : false;
  if (objOr(s.poisonIssued)) {
    var pi = objOr(s.poisonIssued);
    d.poisonIssued = {
      words: (arrOr(pi.words) || []).filter(function (w) { return typeof w === 'string'; }).slice(0, 30),
      boss: typeof pi.boss === 'string' ? pi.boss : '',
      t: intOr(pi.t, 0, 0, 8.64e15)
    };
  } else if (typeof s.poisonIssued === 'string') d.poisonIssued = s.poisonIssued;
  else d.poisonIssued = null;
  d.lastLists = arrOr(s.lastLists) ? s.lastLists.filter(function (x) { return typeof x === 'string'; }) : null;

  var up = objOr(s.upgrades);
  if (up) ['hp', 'time', 'shield', 'coin'].forEach(function (key) { d.upgrades[key] = intOr(up[key], 0, 0, 50); });

  var st = objOr(s.streak);
  if (st) {
    d.streak.count = intOr(st.count, 0, 0, 99999);
    d.streak.todayCount = intOr(st.todayCount, 0, 0, 99999);
    if (typeof st.last === 'string') d.streak.last = st.last;
  }

  var bst = objOr(s.best);
  if (bst) {
    d.best.adventure = intOr(bst.adventure, 0, 0, 9999);
    d.best.endless = intOr(bst.endless, 0, 0, 999999);
  }

  /* settings：保留全部原始布尔/数值/字符串字段（含一次性迁移标记，避免迁移重跑
     把用户自开的题型再关掉），qtypes 逐项校验布尔 */
  var se = objOr(s.settings);
  if (se) {
    for (k in se) {
      if (!ownKey(se, k) || k === 'qtypes') continue;
      var sv = se[k];
      if (typeof sv === 'boolean' || typeof sv === 'number' || typeof sv === 'string') d.settings[k] = sv;
    }
    var qt = objOr(se.qtypes);
    if (qt) for (k in qt) if (ownKey(qt, k) && typeof qt[k] === 'boolean') d.settings.qtypes[k] = qt[k];
    d.settings.rate = numOr(d.settings.rate, 0.9, 0.5, 2);
    /* r20 调度算法白名单：仅接受 'fsrs'，其余（脏值/缺失）一律回落 'sm2'——上面的通用字符串白名单会先拷贝原值，这里统一归一 */
    d.settings.scheduler = (se.scheduler === 'fsrs') ? 'fsrs' : 'sm2';
  }

  /* mastery：词条必须为对象（脏字符串条目丢弃），lv 夹取 0-5——负/巨值曾令
     '★'.repeat 与 IV_MIN[lv] 引爆（r21 清洗逻辑重构进 cleanMasteryMap，flat 与词书桶共用） */
  d.mastery = cleanMasteryMap(s.mastery);

  /* customLists：逐条校验 {id,name,words:[词,释义]对}，设总量上限防 stringify 风暴 */
  var cl = arrOr(s.customLists);
  if (cl) {
    var total = 0, CL_TOTAL_MAX = 30000, PER_LIST_MAX = 3000;
    for (i = 0; i < cl.length && total < CL_TOTAL_MAX; i++) {
      var lo = objOr(cl[i]);
      if (!lo || typeof lo.id !== 'string' || !lo.id) continue;
      var ws = arrOr(lo.words);
      if (!ws) continue;
      var pairs = [];
      for (var ci = 0; ci < ws.length && pairs.length < PER_LIST_MAX && total < CL_TOTAL_MAX; ci++) {
        var p = arrOr(ws[ci]);
        if (p && p.length >= 2 && typeof p[0] === 'string' && typeof p[1] === 'string') { pairs.push([p[0], p[1]]); total++; }
      }
      if (pairs.length) d.customLists.push({
        id: lo.id,
        name: typeof lo.name === 'string' ? lo.name : '自定义词库',
        desc: typeof lo.desc === 'string' ? lo.desc : '自定义词库',
        words: pairs
      });
    }
  }

  /* 字典段：只收 own 原始值，挡 __proto__ 原型污染与错形条目 */
  var achS = objOr(s.ach);
  if (achS) for (k in achS) if (ownKey(achS, k) && achS[k]) d.ach[k] = 1;
  var petsS = objOr(s.pets);
  if (petsS) for (k in petsS) if (ownKey(petsS, k) && petsS[k]) d.pets[k] = 1;
  var modsS = objOr(s.modsSeen);
  if (modsS) for (k in modsS) if (ownKey(modsS, k)) d.modsSeen[k] = modsS[k] === 1 ? 1 : objOr(modsS[k]) || 1;
  var unitS = objOr(s.unit);
  if (unitS) for (k in unitS) if (ownKey(unitS, k)) d.unit[k] = intOr(unitS[k], 0, 0, 9999);
  var talS = objOr(s.talents);
  if (talS) for (k in talS) if (ownKey(talS, k)) d.talents[k] = intOr(talS[k], 0, 0, 99);
  d.wrongBook = cleanWrongBookMap(s.wrongBook);
  d.confuse = cleanConfuseMap(s.confuse);
  var dlS = objOr(s.dailyLog);
  if (dlS) for (k in dlS) {
    if (!ownKey(dlS, k)) continue;
    var lg = objOr(dlS[k]);
    if (lg) d.dailyLog[k] = { a: intOr(lg.a, 0, 0, 1e9), c: intOr(lg.c, 0, 0, 1e9) };
  }

  var stt = objOr(s.stats);
  if (stt) for (k in stt) {
    if (!ownKey(stt, k)) continue;
    if (k === 'packDoneMap') {
      var pm = objOr(stt[k]);
      if (pm) for (var pk in pm) if (ownKey(pm, pk) && pm[pk]) d.stats.packDoneMap[pk] = 1;
    } else if (typeof stt[k] === 'number' && isFinite(stt[k])) d.stats[k] = Math.max(0, Math.min(1e15, stt[k]));
  }

  var exS = objOr(s.expedition);
  if (exS) d.expedition = {
    date: typeof exS.date === 'string' ? exS.date : '',
    best: intOr(exS.best, 0, 0, 1e9),
    clearDate: typeof exS.clearDate === 'string' ? exS.clearDate : ''
  };

  var plS = objOr(s.plan);
  if (plS) d.plan.target = intOr(plS.target, 10, 1, 100);
  var pdS = objOr(s.planDay);
  if (pdS) d.planDay = {
    date: typeof pdS.date === 'string' ? pdS.date : '',
    done: intOr(pdS.done, 0, 0, 1e9),
    total: intOr(pdS.total, 0, 0, 1e9),
    complete: pdS.complete === true
  };
  var dyS = objOr(s.daily);
  if (dyS) {
    d.daily.date = typeof dyS.date === 'string' ? dyS.date : '';
    var tks = arrOr(dyS.tasks);
    if (tks) d.daily.tasks = tks.filter(function (t) { return !!objOr(t) && typeof objOr(t).id === 'string'; })
      .map(function (t) { var o = objOr(t); return { id: o.id, prog: intOr(o.prog, 0, 0, 1e9), goal: intOr(o.goal, 1, 0, 1e9), done: o.done === true, claimed: o.claimed === true }; });
  }
  var pgl = arrOr(s.poisonLog);
  if (pgl) d.poisonLog = pgl.filter(function (e) { return !!objOr(e); }).slice(0, 20).map(function (e) {
    var o = objOr(e);
    return {
      role: o.role === 'set' ? 'set' : 'play',
      words: (arrOr(o.words) || []).filter(function (w) { return typeof w === 'string'; }).slice(0, 30),
      cleared: intOr(o.cleared, 0, 0, 1e9),
      total: intOr(o.total, 0, 0, 99),
      win: o.win === true,
      pending: o.pending === true,   /* 发码即记账的骨架标记：丢了会把「待回贴」误显示成毒计成功 */
      t: intOr(o.t, 0, 0, 8.64e15)
    };
  });
  /* 词魂肉鸽 / 双人热座对决档案（新增模式，旧档缺字段自动取默认） */
  var rgS = objOr(s.rogue);
  if (rgS) {
    d.rogue = {
      runs: intOr(rgS.runs, 0, 0, 1e9),
      wins: intOr(rgS.wins, 0, 0, 1e9),
      bestChain: intOr(rgS.bestChain, 0, 0, 1e9),
      cursesSeen: {}
    };
    var csS = objOr(rgS.cursesSeen);
    if (csS) for (k in csS) if (ownKey(csS, k)) d.rogue.cursesSeen[k] = 1;
  }
  var duS = objOr(s.duel);
  if (duS) d.duel = {
    plays: intOr(duS.plays, 0, 0, 1e9),
    p1wins: intOr(duS.p1wins, 0, 0, 1e9),
    p2wins: intOr(duS.p2wins, 0, 0, 1e9)
  };
  /* 间隔重复排程（r17 新增维度）：词条必须为对象，st 夹取 0-4（SRS_STAGE_MAX），
     due 夹取时间戳量级——脏条目丢弃而不是让排程队列在随机位置引爆。
     旧档无 srs 字段 → 保持 defaultSave 的空对象，旧玩家首次作答自动入学（向后兼容）。
     （r21 清洗逻辑重构进 cleanSrsMap，flat 与词书桶共用） */
  d.srs = cleanSrsMap(s.srs);

  /* ---------- r21 多词书分桶存档 ---------- */
  var abSrc = (typeof s.activeBook === 'string') ? s.activeBook : '';
  d.activeBook = (WORD_BOOK_IDS.indexOf(abSrc) >= 0) ? abSrc : 'cet4';
  var epS2 = objOr(s.examPlan);
  d.examPlan = {
    date: (epS2 && typeof epS2.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(epS2.date)) ? epS2.date : '',
    book: (epS2 && typeof epS2.book === 'string' && WORD_BOOK_IDS.indexOf(epS2.book) >= 0) ? epS2.book : ''
  };
  var cbS2 = objOr(s.customBook);
  if (cbS2 && typeof cbS2.name === 'string') {
    var cbWords = [];
    var cbSrc = arrOr(cbS2.words) || [];
    for (i = 0; i < cbSrc.length && cbWords.length < CUSTOM_BOOK_MAX; i++) {
      var cbp = arrOr(cbSrc[i]);
      if (cbp && cbp.length >= 2 && typeof cbp[0] === 'string' && typeof cbp[1] === 'string') cbWords.push([cbp[0], cbp[1]]);
    }
    d.customBook = cbWords.length ? { name: cbS2.name.slice(0, 40), words: cbWords } : null;
  } else d.customBook = null;
  var caS2 = objOr(s.castle);
  d.castle = { wins: caS2 ? intOr(caS2.wins, 0, 0, 1e9) : 0 };

  /* bookBins：词书桶清洗（只收注册表内的词书 id，脏桶丢弃）。
     hasBins = 源档带 bookBins 字段 → 多词书档形态；否则按旧档平移拆桶。 */
  var hasBins = !!objOr(s.bookBins);
  var binsSrc = objOr(s.bookBins) || {};
  var bins = {};
  WORD_BOOK_IDS.forEach(function (bid) {
    var b = objOr(binsSrc[bid]);
    bins[bid] = {
      srs: cleanSrsMap(b && b.srs),
      mastery: cleanMasteryMap(b && b.mastery),
      wrongBook: cleanWrongBookMap(b && b.wrongBook),
      confuse: cleanConfuseMap(b && b.confuse)
    };
  });

  /* 迁移矩阵 ·「多词书档」形态：
     形态 A（旧档/单书档，无 bookBins 字段）：flat srs/mastery/wrongBook/confuse
       按 WORD_BOOK_OF（words.js 词→词书归属）逐词平移拆桶——cet4 词 → cet4 桶、
       cet6 词 → cet6 桶、不在任何内置词书的词（自定义词库词）→ custom 桶；
       非激活书的词从 flat 摘除（flat 只留激活书词，回写时才不会串桶）。
     形态 B（多词书档，有 bookBins）：flat 四表仍是「当前词书」的活映射（向后兼容：
       旧版本游戏读新档仍能拿到当前词书的进度），flat 非空时以 flat 为准回写激活桶。
     终态：d.srs/mastery/wrongBook/confuse 与 d.bookBins[active].xxx 同源（同一组对象）。 */
  var BOOK_FIELDS = ['srs', 'mastery', 'wrongBook', 'confuse'];
  var bookOfWord = (typeof WORD_BOOK_OF !== 'undefined') ? WORD_BOOK_OF : {};
  var act = (WORD_BOOK_IDS.indexOf(d.activeBook) >= 0) ? d.activeBook : 'cet4';
  /* 激活词书可用性兜底：预留槽（kaoyan/ielts/toefl）与未导入的自定义书不可激活 */
  var actHasWords = false;
  try {
    var actBook = (typeof WORD_BOOKS !== 'undefined') ? WORD_BOOKS.filter(function (b) { return b.id === act; })[0] : null;
    if (act === 'custom') actHasWords = !!(d.customBook && d.customBook.words.length);
    else actHasWords = !!(actBook && actBook.lists && actBook.lists.length);
  } catch (e) { actHasWords = act === 'cet4' || act === 'cet6'; }
  if (!actHasWords) act = 'cet4';
  d.activeBook = act;
  if (!hasBins) {
    BOOK_FIELDS.forEach(function (f) {
      var flat = d[f];
      for (var w in flat) {
        if (!ownKey(flat, w)) continue;
        var bid = bookOfWord[w] || 'custom';
        if (WORD_BOOK_IDS.indexOf(bid) < 0) bid = 'custom';
        bins[bid][f][w] = flat[w];
        /* 非激活书的词平移进桶并从 flat 摘除——flat 必须只剩激活书的词，
           否则 bins[act] 回写时会把别书词一起装进激活桶（S20-A 迁移断言钉住） */
        if (bid !== act) delete flat[w];
      }
    });
  }
  BOOK_FIELDS.forEach(function (f) {
    var flat = d[f], any = false;
    for (var w in flat) { if (ownKey(flat, w)) { any = true; break; } }
    if (any) bins[act][f] = flat;   /* flat 是当前词书的活映射，永远以它为准 */
    d[f] = bins[act][f];
  });
  d.bookBins = bins;
  return d;
}

var persistTimer = null;   /* 先于 save 初始化声明：启动迁移里的 persist() 不与其竞争 */
var save = loadSave();
/* 一次性迁移：默认只保留选择题（可在设置里重新开启拼写题） */
if (!save.settings.choiceOnlyMigrated) {
  save.settings.qtypes.spell = false;
  save.settings.choiceOnlyMigrated = true;
  persist();
}
/* 一次性迁移：默认只保留"看中文释义选英文单词"一种题型 */
if (!save.settings.c2eOnlyMigrated) {
  save.settings.qtypes.c2e = true;
  save.settings.qtypes.e2c = false;
  save.settings.qtypes.listen = false;
  save.settings.qtypes.spell = false;
  save.settings.c2eOnlyMigrated = true;
  persist();
}
/* 一次性迁移：默认关闭背景音乐（可在设置里重新开启） */
if (!save.settings.bgmOffMigrated) {
  save.settings.bgm = false;
  save.settings.bgmOffMigrated = true;
  persist();
}
/* persist 全量序列化：每题会触发 2-4 次（resolve/killMonster/endRun…），大词库自定义
   词表会让 stringify 变成每题数百毫秒的主线程停顿。200ms 防抖合并同批写入；
   防抖期间页面被切走/关闭则立即落盘（visibilitychange/pagehide），丢档窗口为零。
   需要「写盘必须先于下一步」的场合（清档/导入前）用 persistCancel 撤销挂起写入。 */
function persistNow() {
  persistTimer = null;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {}
}
function persist() {
  if (persistTimer) return;
  persistTimer = setTimeout(persistNow, 200);
}
function persistCancel() { if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; } }
function persistFlush() { if (persistTimer) { clearTimeout(persistTimer); persistNow(); } }
document.addEventListener('visibilitychange', function () { if (document.hidden) persistFlush(); });
window.addEventListener('pagehide', persistFlush);

/* ========================= 音效（WebAudio 合成，无需素材） ========================= */
var Sfx = {
  ctx: null,
  ensure: function () {
    if (!save.settings.sound) return null;
    try {
      if (!this.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    } catch (e) { return null; }
  },
  tone: function (f, dur, type, delay, vol) {
    var c = this.ensure(); if (!c) return;
    try {
      var o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine'; o.frequency.value = f;
      var t = c.currentTime + (delay || 0);
      g.gain.setValueAtTime(vol || 0.1, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  },
  correct: function (combo) {
    var s = Math.pow(2, Math.min(combo || 0, 12) / 12);   // 连击越高音调越高
    this.tone(523 * s, .1); this.tone(659 * s, .1, 'sine', .08); this.tone(784 * s, .18, 'sine', .16);
  },
  wrong:   function () { this.tone(220, .22, 'sawtooth', 0, .07); this.tone(150, .3, 'sawtooth', .1, .07); },
  kill:    function () { this.tone(392, .09); this.tone(523, .09, 'triangle', .07); this.tone(659, .09, 'triangle', .14); this.tone(880, .22, 'triangle', .21); },
  hurt:    function () { this.tone(180, .18, 'square', 0, .06); this.tone(110, .25, 'square', .1, .06); },
  coin:    function () { this.tone(1318, .08, 'square', 0, .04); },
  boss:    function () { this.tone(110, .4, 'sawtooth', 0, .09); this.tone(98, .5, 'sawtooth', .28, .09); },
  levelup: function () { this.tone(523, .1); this.tone(587, .1, 'triangle', .09); this.tone(659, .1, 'triangle', .18); this.tone(880, .28, 'triangle', .27); }
};

/* ========================= 背景音乐（WebAudio 程序合成 8-bit 循环） ========================= */
var BGM = {
  playing: false, timer: null, step: 0, nextT: 0, ctx: null, mode: 'normal',
  MEL: {
    normal: [69,0,76,0,74,0,72,0,69,0,72,74,76,0,74,0,69,0,76,0,79,0,76,0,74,72,69,0,72,0,74,0],
    boss:   [65,0,68,65,70,0,68,0,65,0,63,0,61,0,63,0,65,0,68,65,70,72,70,68,65,63,61,0,63,0,63,0]
  },
  ensure: function () {
    try {
      if (!this.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    } catch (e) { return null; }
  },
  note: function (midi, t, dur, type, vol) {
    try {
      var c = this.ctx, o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + dur + 0.05);
    } catch (e) {}
  },
  start: function (mode) {
    if (!save.settings.bgm) return;
    var c = this.ensure(); if (!c) return;
    this.mode = mode || 'normal';
    if (this.playing) return;
    this.playing = true; this.step = 0; this.nextT = c.currentTime + 0.15;
    var self = this;
    this.timer = setInterval(function () { self.sched(); }, 120);
  },
  sched: function () {
    if (!this.ctx) return;
    var c = this.ctx;
    /* 页面休眠/切后台后重新对齐时间轴，避免一次性补弹大量过期音符 */
    if (this.nextT < c.currentTime) this.nextT = c.currentTime + 0.1;
    var spb = this.mode === 'boss' ? 0.26 : 0.31;
    while (this.nextT < c.currentTime + 0.35) {
      var s = this.step;
      var mel = this.MEL[this.mode] || this.MEL.normal;
      if (mel[s]) this.note(mel[s], this.nextT, spb * 0.85, 'triangle', 0.05);
      if (s % 4 === 0) {
        var bass = this.mode === 'boss'
          ? ((Math.floor(s / 4) % 2 === 0) ? 41 : 38)
          : ((Math.floor(s / 4) % 2 === 0) ? 45 : 40);
        this.note(bass, this.nextT, spb * 1.7, 'square', 0.028);
      }
      this.step = (s + 1) % 32;
      this.nextT += spb;
    }
  },
  stop: function () {
    this.playing = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }
};

/* ========================= 发音（系统 TTS） ========================= */
var TTS = {
  ok: false, voice: null,
  init: function () {
    if (!('speechSynthesis' in window)) return;
    var self = this;
    var pick = function () {
      var vs = window.speechSynthesis.getVoices();
      if (!vs.length) return;
      var v = null;
      vs.forEach(function (x) {
        var lang = x.lang || '';
        if (!v && /^en[-_]/i.test(lang)) v = x;
        if (/en[-_]us/i.test(lang)) v = x;
      });
      if (v) { self.voice = v; self.ok = true; }
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
    setTimeout(pick, 600);
  },
  speak: function (word, force) {
    if (!this.ok || !this.voice) return;
    if (!force && !save.settings.autoplay) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(word);
      u.voice = this.voice; u.lang = 'en-US';
      u.rate = save.settings.rate || 0.9;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  },
  /* r21 例句朗读：按钮触发的整句朗读（语速比全局稍慢，听读闭环的「听」侧）。
     与 speak 的差异：无视自动发音开关（用户显式点按）、语速固定偏慢档。
     不支持环境（无 speechSynthesis / 无英文语音）由 TTS.ok=false 统一隐藏按钮。 */
  speakText: function (text) {
    if (!this.ok || !this.voice || !text) return;
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(String(text));
      u.voice = this.voice; u.lang = 'en-US';
      u.rate = Math.max(0.5, Math.min(0.85, (save.settings.rate || 0.9) - 0.1));
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
};

/* ========================= 语音跟读识别（Web Speech） ========================= */
var Rec = {
  ok: !!(window.SpeechRecognition || window.webkitSpeechRecognition),
  listening: false,
  sess: null,   /* hold() 会话：{ rec, done }，holdStop 时收音 */
  start: function (word, cb) {
    if (!this.ok) { cb('unsupported'); return; }
    try {
      var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      var r = new SR();
      r.lang = 'en-US';
      r.interimResults = false;
      r.maxAlternatives = 3;
      var done = false;
      var to = setTimeout(function () {
        if (!done) { done = true; try { r.stop(); } catch (e) {} cb('timeout'); }
      }, 5000);
      r.onresult = function (e) {
        if (done) return;
        done = true; clearTimeout(to);
        var alts = [];
        try { for (var i = 0; i < e.results[0].length; i++) alts.push(e.results[0][i].transcript); } catch (err) {}
        var said = alts.join(' ').toLowerCase().replace(/[^a-z]/g, '');
        var target = word.toLowerCase().replace(/[^a-z]/g, '');
        cb(said.indexOf(target) >= 0 ? 'ok' : 'no', alts[0] || '');
      };
      r.onerror = function () { if (!done) { done = true; clearTimeout(to); cb('err'); } };
      r.onend = function () { if (!done) { done = true; clearTimeout(to); cb('no'); } };
      r.start();
    } catch (e) { cb('err'); }
  },
  /* 按住说话（听写挑战·口语跟读）：pointerdown 调 hold 开始收音，pointerup 调 holdStop 收尾；
     识别结果/出错/收尾都会且只会回调一次。res: 'ok'|'no'|'err'|'unsupported'，
     'err'=识别服务不可用/无权限（计入连续失败），'no'=没听清/不像 */
  hold: function (word, cb) {
    if (!this.ok) { cb('unsupported', '', 0); return null; }
    var self = this;
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var r = new SR();
    r.lang = 'en-US';
    r.interimResults = false;
    r.maxAlternatives = 3;
    var sess = { rec: r, done: false };
    this.sess = sess;
    var finish = function (res, heard, sim) {
      if (sess.done) return;
      sess.done = true;
      if (self.sess === sess) self.sess = null;
      clearTimeout(to);
      try { r.onresult = null; r.onerror = null; r.onend = null; } catch (e) {}
      cb(res, heard || '', sim || 0);
    };
    var to = setTimeout(function () { try { r.stop(); } catch (e) {} }, 6000);   /* 保险：单次最长 6 秒 */
    r.onresult = function (e) {
      var alts = [];
      try { for (var i = 0; i < e.results[0].length; i++) alts.push(e.results[0][i].transcript); } catch (err) {}
      var best = speakBestMatch(word, alts);
      finish(best.contains || best.sim >= 0.8 ? 'ok' : 'no', best.heard, best.sim);
    };
    r.onerror = function (e) {
      var err = (e && e.error) || '';
      finish(err === 'no-speech' || err === 'aborted' ? 'no' : 'err', '', 0);
    };
    r.onend = function () { finish('no', '', 0); };
    try { r.start(); } catch (e) { finish('err', '', 0); }
    return sess;
  },
  holdStop: function () {
    var s = this.sess;
    if (s && !s.done) { try { s.rec.stop(); } catch (e) {} }   /* 最终结果随后经 onresult/onend 到达 */
  }
};

/* ---------- 跟读判分：识别文本归一化（小写/去标点数字空格）+ 编辑距离相似度 ---------- */
function speakNorm(s) {
  return String(s || '').toLowerCase().replace(/[^a-z]/g, '');
}
function levDist(a, b) {
  if (a === b) return 0;
  var m = a.length, n = b.length;
  if (!m || !n) return m + n;
  var prev = [], cur = [], i, j, tmp;
  for (j = 0; j <= n; j++) prev[j] = j;
  for (i = 1; i <= m; i++) {
    cur[0] = i;
    for (j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
    }
    tmp = prev; prev = cur; cur = tmp;
  }
  return prev[n];
}
/* 在识别候选（含多个 alternatives）里取与目标词最像的一个：
   含目标词直接判 1（识别常带 "a"/"the" 等赘词），否则编辑距离相似度 ≥0.8 判过 */
function speakBestMatch(word, alts) {
  var target = speakNorm(word);
  var best = { heard: '', sim: 0, contains: false };
  (alts && alts.length ? alts : ['']).forEach(function (alt) {
    var norm = speakNorm(alt);
    var contains = !!target && norm.indexOf(target) >= 0;
    var sim = contains ? 1 : (target && norm ? 1 - levDist(norm, target) / Math.max(norm.length, target.length) : 0);
    if (sim >= best.sim) best = { heard: String(alt || '').trim().slice(0, 40), sim: sim, contains: contains };
  });
  return best;
}

/* ========================= 游戏内容常量 ========================= */
var DIFFS = {
  easy:   { sec: 20, hp: 40, dmg: 4, name: '轻松' },
  normal: { sec: 14, hp: 30, dmg: 6, name: '标准' },
  hard:   { sec: 10, hp: 24, dmg: 8, name: '挑战' }
};

/* 记忆提示：图像 + 词根拆解 + 同根词家族 */
function memoOf(w) {
  var emoji = (typeof EMOJI_OF !== 'undefined' && EMOJI_OF[w]) ? EMOJI_OF[w] : '';
  var code = wordCode(w);
  var fam = wordFamily(w).slice(0, 3).map(function (x) { return x.w; });
  return { emoji: emoji, code: code, fam: fam };
}

var TYPE_LABEL = {
  c2e: '🇨🇳 选出对应的英文',
  e2c: '🇬🇧 选出正确的中文释义',
  spell: '🔤 根据释义拼出单词',
  listen: '👂 听发音，选出单词'
};

var MONSTERS = [
  ['👻', '小幽灵'], ['🧟', '僵尸'], ['👹', '小恶魔'], ['👾', '外星怪'],
  ['🦇', '蝙蝠怪'], ['🐺', '野狼'], ['🍄', '蘑菇怪'], ['🦂', '毒蝎'],
  ['🐙', '章鱼怪'], ['🧛', '吸血鬼'], ['🐍', '大蛇'], ['🕷️', '毒蜘蛛']
];
var BOSSES = [
  ['🐉', '炎龙 BOSS'], ['🐲', '暗黑龙 BOSS'], ['👿', '魔王 BOSS'],
  ['🦖', '暴龙 BOSS'], ['🐋', '深渊巨鲸 BOSS']
];
var THEMES = [
  ['theme-forest',  '迷雾森林', ['🌲', '🍂', '🍄', '✨'],
    ['树影婆娑，远处传来单词怪的低语…', '苔藓石碑上刻着古老的词汇咒文。', '雾越来越浓了，握紧你的剑！']],
  ['theme-desert',  '荒芜沙漠', ['🌵', '🦴', '☀️', '🐍'],
    ['烈日当空，沙丘后藏着潜伏的怪物。', '风沙中若隐若现的是古老废墟…', '骆驼的骸骨指向绿洲的方向。']],
  ['theme-snow',    '极寒冰原', ['❄️', '⛄', '🌨️', '🌊'],
    ['寒风刺骨，呵气成霜。', '冰面之下，有什么在游动…', '极光在天边静静舞动。']],
  ['theme-volcano', '熔岩火山', ['🌋', '🔥', '💀', '🪨'],
    ['大地在颤抖，熔岩在沸腾。', '灰烬漫天，小心脚下！', '龙息的灼热扑面而来。']],
  ['theme-castle',  '魔王城堡', ['🏰', '👑', '⚡', '🕯️'],
    ['魔王城堡的大门缓缓开启…', '王座厅传来阴森的回响。', '最终的决战，就在眼前！']]
];

/* Boss 随机词缀（前 4 条为挑战码 v1 兼容位，勿改顺序；新词缀只能追加在后。
   v2 编码容量：下标 i 的混合值 i*12+11，14 条最大 13*12+11=167 < 256，无需再扩格式） */
var BOSS_MODS = {
  haste: { icon: '⏱️', name: '时间压缩', desc: '答题时间 -25%' },
  rage:  { icon: '💢', name: '狂暴',     desc: '它的攻击伤害 +3' },
  thorn: { icon: '🌵', name: '荆棘',     desc: '答错额外受 1 点伤害' },
  drain: { icon: '🧲', name: '汲取',     desc: '你答错时它会回血' },
  freeze:{ icon: '🥶', name: '时停',     desc: '开题瞬间偷走你 4 秒' },
  greed: { icon: '💰', name: '贪婪',     desc: '金币 +50%，但你每答 1 题敌军压境 +2%' },
  ward:  { icon: '🪨', name: '石肤',     desc: '怪物有石肤护盾，抵挡第一次伤害' },
  silence:{ icon: '🔕', name: '沉默',    desc: '记忆提示与提示卡被封印' },
  tide:  { icon: '🌊', name: '狂潮',     desc: '敌军攻势每答 1 题 +1%（最多 +15%）' },
  molt:  { icon: '🧟', name: '不死',     desc: '每只怪第一次被击倒时会以 1 血爬起来' },
  famine:{ icon: '🥀', name: '贫瘠',     desc: '本场金币收益减半' },
  curse: { icon: '🎭', name: '诅咒',     desc: '连击封顶 3 连（热浪与爆发全部失效）' },
  fog:   { icon: '🌫️', name: '迷雾',     desc: '开题前 2 秒选项隐于迷雾，雾散才能看清' },
  hex:   { icon: '🔮', name: '妖印',     desc: '蓄力一击被封印，只能靠答题输出' }
};
/* 新遭遇的词缀记入档案（成就「词缀图鉴」用） */
function markModSeen(m) {
  if (!m) return;
  if (!save.modsSeen) save.modsSeen = {};
  if (!save.modsSeen[m]) { save.modsSeen[m] = 1; persist(); }
}

/* 宠物 */
var PETS = [
  { id: 'owl',    icon: '🦉', name: '睿智猫头鹰', desc: '所有答题时间 +15%',       price: 220 },
  { id: 'dragon', icon: '🐉', name: '黄金幼龙',   desc: '金币获取 +15%',           price: 260 },
  { id: 'fairy',  icon: '🧚', name: '治疗妖精',   desc: '每关开始回复 3 点生命',   price: 240 },
  { id: 'turtle', icon: '🐢', name: '不变玄龟',   desc: '受到的伤害 -1（至少 1 点）', price: 280 }
];
function petById(id) {
  var f = null;
  PETS.forEach(function (p) { if (p.id === id) f = p; });
  return f;
}

/* 掌握度升级后的间隔（分钟），答错立即到期 */
var IV_MIN = [0, 5, 30, 12 * 60, 48 * 60, 7 * 24 * 60];

var SHOP_ITEMS = [
  { id: 'potion',   icon: '🧱', name: '工兵抢修', desc: '敌军压境值 -25%', price: 30 },
  { id: 'shield',   icon: '🛡️', name: '护盾',     desc: '抵挡敌军的下一次攻势', price: 40 },
  { id: 'hourglass',icon: '⏳', name: '沙漏',     desc: '下一关每题时间 +3 秒', price: 35 },
  { id: 'hint',     icon: '💡', name: '提示卡 ×3', desc: '排除两个错误选项', price: 45 }
];

var UPGRADES = [
  { id: 'hp',    icon: '🏰', name: '城墙加固', desc: '敌军攻势 -8% / 级',   max: 5, base: 60 },
  { id: 'time',  icon: '⏱️', name: '从容思考', desc: '每题时限 +2 秒 / 级',  max: 3, base: 50 },
  { id: 'shield',icon: '🛡️', name: '开场护盾', desc: '每局开局护盾 ×1 / 级', max: 2, base: 80 },
  { id: 'coin',  icon: '🪙', name: '财富祝福', desc: '金币获取 +20% / 级',   max: 5, base: 70 }
];
function upgradeCost(u) {
  return Math.round(u.base * Math.pow(1.7, save.upgrades[u.id] || 0));
}

/* ========================= 每日任务 ========================= */
var TASK_DEFS = [
  { id: 'q_correct',  icon: '✏️', txt: '答对 20 道题',        goal: 20, reward: 30 },
  { id: 'spell_ok',   icon: '🔤', txt: '拼写题答对 5 次',      goal: 5,  reward: 25 },
  { id: 'listen_ok',  icon: '👂', txt: '听音题答对 3 次',      goal: 3,  reward: 25 },
  { id: 'boss_kill',  icon: '🐉', txt: '击败 1 个 BOSS',       goal: 1,  reward: 40 },
  { id: 'kill_total', icon: '⚔️', txt: '击杀 15 只怪物',       goal: 15, reward: 25 },
  { id: 'combo_hit',  icon: '🔥', txt: '达成 8 连击',          goal: 8,  reward: 30 },
  { id: 'run_any',    icon: '🏁', txt: '完成 1 局游戏',        goal: 1,  reward: 20 },
  { id: 'review_done',icon: '📖', txt: '完成 1 次复习模式',    goal: 1,  reward: 25 },
  { id: 'new_words',  icon: '🌱', txt: '遇到 8 个新单词',      goal: 8,  reward: 30 },
  { id: 'lab_ok',     icon: '🧪', txt: '词根合成实验室答对 5 题',  goal: 5,  reward: 20 },
  { id: 'exp_kill',   icon: '🚀', txt: '每日远征击破 10 名敌军', goal: 10, reward: 35 }
];
function taskDef(id) {
  var f = null;
  TASK_DEFS.forEach(function (d) { if (d.id === id) f = d; });
  return f;
}

/* 日期种子随机（同一天所有玩家任务一致） */
function hashStr(s) {
  var h = 2166136261;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function seededShuffle(arr, rng) {
  var a = arr.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(rng() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function ensureDaily() {
  var today = new Date().toDateString();
  if (save.daily.date === today && save.daily.tasks.length) return;
  var rng = mulberry32(hashStr(today + '|wq'));
  var picks = seededShuffle(TASK_DEFS.map(function (d, i) { return i; }), rng).slice(0, 3);
  save.daily = {
    date: today,
    tasks: picks.map(function (i) {
      return { id: TASK_DEFS[i].id, goal: TASK_DEFS[i].goal, prog: 0, done: false, claimed: false };
    })
  };
  persist();
}
function bumpTask(id, n) {
  ensureDaily();
  save.daily.tasks.forEach(function (t) {
    if (t.id === id && !t.claimed) {
      t.prog = Math.min(t.goal, t.prog + (n || 1));
      if (t.prog >= t.goal && !t.done) { t.done = true; toast('📅 任务完成：' + (taskDef(id) || {}).txt); }
    }
  });
}
function setTask(id, v) {
  ensureDaily();
  save.daily.tasks.forEach(function (t) {
    if (t.id === id && !t.claimed && v > t.prog) {
      t.prog = Math.min(t.goal, v);
      if (t.prog >= t.goal && !t.done) { t.done = true; toast('📅 任务完成：' + (taskDef(id) || {}).txt); }
    }
  });
}
function renderDaily() {
  ensureDaily();
  var html = '';
  save.daily.tasks.forEach(function (t, i) {
    var def = taskDef(t.id); if (!def) return;
    var pct = Math.min(100, Math.round(t.prog / t.goal * 100));
    var right = t.claimed ? '<span class="task-done">✅ 已领取</span>'
      : (t.done ? '<button class="btn btn-tiny btn-primary btn-claim" data-i="' + i + '">领取 +' + def.reward + '</button>'
      : '<span class="task-count">' + t.prog + '/' + t.goal + '</span>');
    html += '<div class="task-row"><span>' + def.icon + '</span><span class="task-txt">' + def.txt +
      '</span><div class="task-bar"><div class="task-fill" style="width:' + pct + '%"></div></div>' + right + '</div>';
  });
  $('daily-tasks').innerHTML = html;
}
function claimDaily(i) {
  var t = save.daily.tasks[i];
  if (!t || t.claimed || !t.done) return;
  var def = taskDef(t.id);
  t.claimed = true;
  save.coins += def.reward;
  save.stats.dailyDone++;
  Sfx.coin();
  toast('📅 领取奖励：+' + def.reward + ' 🪙');
  checkAch(); persist(); renderDaily(); refreshHome();
}

/* ========================= 成就 ========================= */
var ACH = [
  ['first_blood', '🗡️', '初试锋芒', '击杀第一只单词怪'],
  ['boss1',       '🐉', '屠龙勇士', '击败一个 BOSS'],
  ['stage10',     '🧭', '远征者',   '抵达第 10 关'],
  ['endless50',   '👑', '无尽霸主', '无尽模式击杀 50 只'],
  ['combo10',     '🔥', '连击大师', '达成 10 连击'],
  ['combo20',     '⚡', '势不可挡', '达成 20 连击'],
  ['perfect',     '💎', '完美一局', '单局 10 题以上零失误'],
  ['master50',    '📚', '小词典',   '掌握 50 个单词'],
  ['master200',   '🎓', '词汇大师', '掌握 200 个单词'],
  ['spell50',     '🔤', '拼写行家', '拼写题累计答对 50 次'],
  ['listen30',    '👂', '金耳朵',   '听音题累计答对 30 次'],
  ['streak3',     '📅', '三日之约', '连续打卡 3 天'],
  ['streak7',     '🏅', '七日之约', '连续打卡 7 天'],
  ['rich',        '🪙', '小金库',   '同时持有 500 金币'],
  ['daily5',      '📋', '日课达人', '完成 5 个每日任务'],
  ['pet1',        '🐣', '宠物之家', '获得一只宠物'],
  ['lv5',         '⭐', '崭露头角', '玩家等级达到 Lv.5'],
  ['talent5',     '✨', '天赋异禀', '累计学习 5 级天赋'],
  ['poison_set',  '☠️', '投毒新手', '第一次发出挑战码'],
  ['poison_win',  '🗡️', '毒池生还', '通关一次噩梦毒池'],
  ['pack1',       '🧩', '主题挑战者', '主题挑战包通过第 1 关'],
  ['packs3',      '🎒', '包罗万象', '完成 3 个不同的主题挑战包'],
  ['exp1',        '🚀', '远征先锋', '通关一次每日远征'],
  ['lab30',       '🧪', '词根炼金师', '词根合成实验室累计答对 30 题'],
  ['mod_all',     '👁️', '词缀图鉴', '遭遇过全部 ' + Object.keys(BOSS_MODS).length + ' 种 BOSS 词缀'],
  ['rogue1',      '🎲', '词魂出征', '完成一局词魂肉鸽'],
  ['rogue_win',   '👑', '词魂加冕', '通关词魂肉鸽（击败第 6 关 BOSS）'],
  ['rogue_chain', '🔗', '连锁法师', '单局词根连锁 5 次'],
  ['rogue_curse', '📜', '诅咒图鉴', '遭遇过 6 种不同的全局诅咒'],
  ['duel1',       '🤝', '棋逢对手', '完成一局双人热座对决'],
  ['duel_win',    '🏆', '对决之王', '在双人热座对决中累计取胜 3 次']
];
function masteredCount() {
  var n = 0;
  for (var w in save.mastery) { if (save.mastery[w].lv >= 5) n++; }
  return n;
}
function unlockAch(id) {
  if (save.ach[id]) return;
  save.ach[id] = 1;
  save.coins += 20;
  ACH.forEach(function (a) {
    if (a[0] === id) toast('🏆 成就解锁：' + a[1] + ' ' + a[2] + '  +20🪙');
  });
  Confetti.burst(36);
  persist();
}
function checkAch() {
  if (save.stats.kills >= 1) unlockAch('first_blood');
  if (save.stats.bosses >= 1) unlockAch('boss1');
  if (save.best.adventure >= 10) unlockAch('stage10');
  if (save.best.endless >= 50) unlockAch('endless50');
  if (save.stats.maxCombo >= 10) unlockAch('combo10');
  if (save.stats.maxCombo >= 20) unlockAch('combo20');
  if (save.stats.perfects >= 1) unlockAch('perfect');
  var mc = masteredCount();
  if (mc >= 50) unlockAch('master50');
  if (mc >= 200) unlockAch('master200');
  if (save.stats.spellOk >= 50) unlockAch('spell50');
  if (save.stats.listenOk >= 30) unlockAch('listen30');
  if (save.streak.count >= 3) unlockAch('streak3');
  if (save.streak.count >= 7) unlockAch('streak7');
  if (save.coins >= 500) unlockAch('rich');
  if (save.stats.dailyDone >= 5) unlockAch('daily5');
  if (Object.keys(save.pets).length >= 1) unlockAch('pet1');
  if (save.level >= 5) unlockAch('lv5');
  if (talentRankSum() >= 5) unlockAch('talent5');
  /* 发过挑战码即算布毒（含修复前只写 poisonIssued 未入战绩日志的旧存档） */
  if ((save.poisonLog || []).some(function (e) { return e.role === 'set'; }) || save.poisonIssued) unlockAch('poison_set');
  if ((save.poisonLog || []).some(function (e) { return e.role === 'play' && e.win; })) unlockAch('poison_win');
  if ((save.stats.packDone || 0) >= 1) unlockAch('pack1');
  if (Object.keys(save.stats.packDoneMap || {}).length >= 3) unlockAch('packs3');
  if ((save.stats.expWins || 0) >= 1) unlockAch('exp1');
  if ((save.stats.labOk || 0) >= 30) unlockAch('lab30');
  if (Object.keys(save.modsSeen || {}).length >= Object.keys(BOSS_MODS).length) unlockAch('mod_all');
  if (save.rogue && (save.rogue.runs || 0) >= 1) unlockAch('rogue1');
  if (save.rogue && (save.rogue.wins || 0) >= 1) unlockAch('rogue_win');
  if (save.rogue && (save.rogue.bestChain || 0) >= 5) unlockAch('rogue_chain');
  if (save.rogue && Object.keys(save.rogue.cursesSeen || {}).length >= 6) unlockAch('rogue_curse');
  if (save.duel && (save.duel.plays || 0) >= 1) unlockAch('duel1');
  if (save.duel && ((save.duel.p1wins || 0) + (save.duel.p2wins || 0)) >= 3) unlockAch('duel_win');
}

/* ========================= 玩家等级 & 天赋 =========================
   经验来自所有出题模式（答对/击杀/通关），升级 +1 天赋点；
   天赋为永久被动，各模式通用，写入 save.talents（旧存档缺字段自动取默认） */
var TALENTS = [
  { id: 'vigor',   icon: '🛡️', name: '钢铁城墙', desc: '敌军攻势 -5% / 级', max: 3 },
  { id: 'calm',    icon: '⏳', name: '从容不迫', desc: '每题答题时间 +1 秒 / 级', max: 2 },
  { id: 'magnet',  icon: '🪙', name: '财富磁石', desc: '金币获取 +10% / 级', max: 3 },
  { id: 'medic',   icon: '🧰', name: '战地抢修', desc: '每关开始压境值 -3% / 级', max: 2 },
  { id: 'soul',    icon: '🔥', name: '连击之魂', desc: '答对击退敌军的效果 +10% / 级', max: 2 },
  { id: 'sage',    icon: '💡', name: '智者启示', desc: '每局开局自带提示卡 +1 / 级', max: 2 },
  { id: 'will',    icon: '🕯️', name: '不灭意志', desc: '城破时续命一次：压境回落到 70%', max: 1 },
  { id: 'scholar', icon: '📖', name: '学者天赋', desc: '获得经验 +20% / 级', max: 3 },
  { id: 'focus',   icon: '🎯', name: '缓兵之计', desc: '复仇怪兽延后 2 题 / 级', max: 2 },
  { id: 'slayer',  icon: '🐉', name: '屠龙蓄能', desc: '击败 BOSS 金币 +25% / 级', max: 2 },
  { id: 'smite',   icon: '⚡', name: '蓄雷一击', desc: '每答对 6 题，下一击伤害翻倍', max: 1 },
  { id: 'haggle',  icon: '🧾', name: '行囊议价', desc: '商店补给价格 -15% / 级', max: 2 }
];
function talentLv(id) { return (save.talents && save.talents[id]) || 0; }
function xpNeed(lv) { return 60 + (lv - 1) * 45; }
function addXp(n) {
  save.xp += Math.round(n * (1 + 0.2 * talentLv('scholar')));
  /* 脏档防御：xp/level 异常（导入巨数 xp / level 为 0 或 NaN）曾让本循环迭代数亿次
     冻结主线程——表现为「玩着玩着突然白屏卡死」。夹取 + 500 次上限，超限直接归零 xp。 */
  if (!(save.level >= 1)) save.level = 1;
  if (!(typeof save.xp === 'number' && isFinite(save.xp))) save.xp = 0;
  var up = false, guard = 0;
  while (save.xp >= xpNeed(save.level) && guard++ < 500) {
    save.xp -= xpNeed(save.level);
    save.level++;
    save.talentPts++;
    up = true;
  }
  if (save.xp >= xpNeed(save.level)) save.xp = 0;
  if (up) {
    toast('⭐ 等级提升！Lv.' + save.level + ' · 获得 1 天赋点（主界面「✨ 天赋」加点）');
    fxScreenVignette(false);   /* r15：升级出场统一——金白一闪与彩带/升级音同一时刻，曲线全站同源 */
    Confetti.burst(50);
    Sfx.levelup();
  }
}
function talentRankSum() {
  var n = 0;
  TALENTS.forEach(function (t) { n += talentLv(t.id); });
  return n;
}
function openTalent() {
  showScreen('scr-talent');
  renderTalent();
}
function renderTalent() {
  $('talent-lv').textContent = save.level;
  $('talent-pts').textContent = save.talentPts;
  var need = xpNeed(save.level);
  $('talent-xp-text').textContent = save.xp + ' / ' + need + ' EXP';
  $('xp-fill').style.width = Math.min(100, save.xp / need * 100) + '%';
  var html = '';
  TALENTS.forEach(function (t) {
    var lv = talentLv(t.id);
    var maxed = lv >= t.max;
    html += '<div class="talent-item' + (maxed ? ' maxed' : '') + '">' +
      '<div class="talent-icon">' + t.icon + '</div>' +
      '<div class="talent-name">' + t.name + '</div>' +
      '<div class="talent-rank">' + '◆'.repeat(lv) + '◇'.repeat(t.max - lv) + '</div>' +
      '<div class="talent-desc">' + t.desc + '</div>' +
      '<button class="btn btn-tiny btn-primary talent-buy" data-t="' + t.id + '"' +
      (maxed || save.talentPts <= 0 ? ' disabled' : '') + '>' +
      (maxed ? '已满级' : (lv > 0 ? '升一级' : '解锁')) + '</button></div>';
  });
  $('talent-grid').innerHTML = html;
}
function buyTalent(id) {
  var t = null;
  TALENTS.forEach(function (x) { if (x.id === id) t = x; });
  if (!t) return;
  var lv = talentLv(id);
  if (lv >= t.max || save.talentPts <= 0) return;
  save.talentPts--;
  save.talents[id] = lv + 1;
  Sfx.levelup();
  toast('✨ ' + t.name + ' ' + (lv + 1 > 1 ? 'Lv.' + (lv + 1) : '解锁') + '！');
  persist();
  renderTalent();
  refreshHome();
}
function openAch() {
  showScreen('scr-ach');
  var n = 0;
  var html = '';
  ACH.forEach(function (a) {
    var got = !!save.ach[a[0]];
    if (got) n++;
    html += '<div class="ach-item' + (got ? '' : ' locked') + '"><div class="ach-icon">' + a[1] +
      '</div><div class="ach-name">' + a[2] + '</div><div class="ach-desc">' + a[3] +
      '</div>' + (got ? '' : '<div class="ach-lock">🔒 未解锁</div>') + '</div>';
  });
  $('ach-grid').innerHTML = html;
  $('ach-count').textContent = n + ' / ' + ACH.length;
}

/* ========================= 全局提示 Toast ========================= */
var toastQ = [], toastBusy = false;
function toast(msg) {
  toastQ.push(msg);
  pumpToast();
}
function pumpToast() {
  if (toastBusy || !toastQ.length) return;
  toastBusy = true;
  var m = toastQ.shift();
  var d = document.createElement('div');
  d.className = 'toast';
  d.textContent = m;
  $('toast-wrap').appendChild(d);
  setTimeout(function () {
    d.classList.add('out');
    setTimeout(function () { d.remove(); toastBusy = false; pumpToast(); }, 320);
  }, 2300);
}

/* ========================= 彩带粒子（Canvas） ========================= */
var Confetti = {
  cv: null, ctx: null, parts: [], raf: null,
  COLORS: ['#ffd166', '#7c5cff', '#3ddc84', '#ff5d73', '#7ce8ff', '#ffe9a8', '#ff9a5d'],
  ensure: function () {
    if (!this.cv) {
      this.cv = document.createElement('canvas');
      this.cv.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:250;';
      document.body.appendChild(this.cv);
    }
    if (!this.ctx) this.ctx = this.cv.getContext('2d');   /* release 后复用时重新取 context */
    this.cv.width = window.innerWidth;
    this.cv.height = window.innerHeight;
  },
  burst: function (n, ox, oy) {
    try {
      this.ensure();
      var W = this.cv.width, H = this.cv.height;
      var at = (ox !== undefined && oy !== undefined);
      var spread = at ? 60 : 120;
      for (var i = 0; i < (n || 60); i++) {
        this.parts.push({
          x: at ? ox : W / 2 + (Math.random() - 0.5) * spread,
          y: at ? oy : H * 0.35,
          vx: (Math.random() - 0.5) * (at ? 11 : 16),
          vy: -(4 + Math.random() * (at ? 7 : 9)),
          g: 0.35,
          s: 5 + Math.random() * 7,
          c: this.COLORS[Math.floor(Math.random() * this.COLORS.length)],
          r: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 0.3,
          life: (at ? 45 : 70) + Math.random() * 50
        });
      }
      if (!this.raf) this.loop();
    } catch (e) {}
  },
  loop: function () {
    var self = this;
    this.raf = requestAnimationFrame(function () { self.loop(); });
    var c = this.ctx;
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    this.parts = this.parts.filter(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += p.g;
      p.r += p.vr; p.life--;
      if (p.life <= 0 || p.y > self.cv.height + 20) return false;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.r);
      c.fillStyle = p.c;
      c.globalAlpha = Math.min(1, p.life / 30);
      c.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6);
      c.restore();
      return true;
    });
    if (!this.parts.length) {
      cancelAnimationFrame(this.raf);
      this.raf = null;
      this.release();
    }
  },
  /* 空闲即释放全屏 backing store：fixed canvas 的宽高属性归零后，
     浏览器可回收这块大画布内存，长玩期间不再常驻一份全屏位图 */
  release: function () {
    try {
      if (this.cv) { this.cv.width = 0; this.cv.height = 0; }
      if (this.ctx) this.ctx = null;
    } catch (e) {}
  }
};

/* ========================= 背景分层视差（r18） =========================
   主页/战斗各两层景深：远层 .bg-far（大色块光晕，位移小）+ 近层 .deco-layer
   （漂浮 emoji，位移大且反向）——指针水平/垂直位置映射为两层 transform，
   只写 translate3d（合成层），全程零 layout 读取。
   懒渲染三重约束：
   1) 只在主页/战斗屏激活时跟随（其余屏 track 直接 stop）；
   2) rAF 循环按需启停：指针停 1.6s 或缓动收敛即停表，不养常驻循环；
   3) prefers-reduced-motion 直接不绑定。
   触屏不跟（拖动语义是滚动），手机端由既有 deco floatUp 动画提供氛围。 */
var Parallax = {
  raf: 0, tx: 0, ty: 0, cx: 0, cy: 0, idleTo: 0,
  far: null, near: null,
  bind: function () {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    } catch (e) { return; }
    var self = this;
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      self.track(e.clientX, e.clientY);
    }, { passive: true });
  },
  /* 当前激活屏的两层元素；都不在就返回 false（track 会顺手停表） */
  pick: function () {
    var home = $('scr-home'), bat = $('scr-battle');
    if (home && home.classList.contains('active')) {
      this.far = $('home-bg-far'); this.near = $('home-deco'); return true;
    }
    if (bat && bat.classList.contains('active')) {
      this.far = $('battle-bg-far'); this.near = $('battle-deco'); return true;
    }
    return false;
  },
  track: function (x, y) {
    if (!this.pick()) { this.stop(); return; }
    var w = window.innerWidth || 1, h = window.innerHeight || 1;
    this.tx = x / w - 0.5;
    this.ty = y / h - 0.5;
    if (!this.raf) this.loop();
    var self = this;
    if (this.idleTo) clearTimeout(this.idleTo);
    this.idleTo = setTimeout(function () { self.stop(); }, 1600);
  },
  loop: function () {
    var self = this;
    this.raf = requestAnimationFrame(function () { self.loop(); });
    /* 缓动追踪：当前值向目标值收敛（8%/帧），指针停住后自然滑向静止再停表 */
    this.cx += (this.tx - this.cx) * 0.08;
    this.cy += (this.ty - this.cy) * 0.08;
    if (this.far) this.far.style.transform = 'translate3d(' + (this.cx * -20).toFixed(2) + 'px,' + (this.cy * -14).toFixed(2) + 'px,0)';
    if (this.near) this.near.style.transform = 'translate3d(' + (this.cx * 26).toFixed(2) + 'px,' + (this.cy * 18).toFixed(2) + 'px,0)';
    if (Math.abs(this.tx - this.cx) < 0.001 && Math.abs(this.ty - this.cy) < 0.001) this.settle();
  },
  settle: function () {
    var self = this;
    if (!this.idleTo) this.idleTo = setTimeout(function () { self.stop(); }, 400);
  },
  stop: function () {
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    if (this.idleTo) { clearTimeout(this.idleTo); this.idleTo = 0; }
  }
};

function shakeApp(small) {
  var a = $('app');
  var cls = small ? 'shake-sm' : 'shake';
  a.classList.remove('shake', 'shake-sm');
  void a.offsetWidth;
  a.classList.add(cls);
  setTimeout(function () { a.classList.remove(cls); }, small ? 260 : 450);
}

/* ========================= 战斗视觉表现（怪物形象化 / 城防受击 / 蓄力一击） =========================
   原则：canvas 只在怪物刷新/受击时重绘一帧静态光环，动效全交给 CSS（transform/opacity），
   不新增常驻 rAF 循环，保证答题循环 60fps 与可作理性。 */

/* 词性 → 光环：金=名词盾环 / 红=动词火环 / 紫=形容词星芒 / 青=副词电弧 / 灰=其它尘埃环 */
var POS_AURA = {
  n:    { c: '#ffd166', kind: 'hex' },
  v:    { c: '#ff5d73', kind: 'flame' },
  adj:  { c: '#b48bff', kind: 'star' },
  adv:  { c: '#7ce8ff', kind: 'bolt' },
  prep: { c: '#8df0c2', kind: 'dust' },
  conj: { c: '#8df0c2', kind: 'dust' },
  pron: { c: '#8df0c2', kind: 'dust' }
};

function hexRing(c, cx, cy, R) {
  var i, a;
  c.beginPath();
  for (i = 0; i <= 6; i++) {
    a = i / 6 * Math.PI * 2 - Math.PI / 2;
    if (i === 0) c.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    else c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
  }
  c.stroke();
  for (i = 0; i < 6; i++) {
    a = i / 6 * Math.PI * 2 - Math.PI / 2;
    c.beginPath();
    c.arc(cx + Math.cos(a) * R * 1.14, cy + Math.sin(a) * R * 1.14, Math.max(1.5, R * 0.055), 0, Math.PI * 2);
    c.fillStyle = c.strokeStyle;
    c.fill();
  }
}
function flameRing(c, cx, cy, R, col, n) {
  c.fillStyle = col;
  for (var i = 0; i < n; i++) {
    var a0 = i / n * Math.PI * 2;
    var half = Math.PI / n * 0.62;
    c.beginPath();
    c.moveTo(cx + Math.cos(a0 - half) * R, cy + Math.sin(a0 - half) * R);
    c.lineTo(cx + Math.cos(a0) * R * 1.2, cy + Math.sin(a0) * R * 1.2);
    c.lineTo(cx + Math.cos(a0 + half) * R, cy + Math.sin(a0 + half) * R);
    c.closePath();
    c.fill();
  }
  c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
}
function starRing(c, cx, cy, R, col) {
  c.fillStyle = col;
  for (var i = 0; i < 8; i++) {
    var a0 = i / 8 * Math.PI * 2 - Math.PI / 2;
    var L = (i % 2 === 0) ? 1.22 : 1.08;
    var half = (i % 2 === 0) ? 0.14 : 0.1;
    c.beginPath();
    c.moveTo(cx + Math.cos(a0 - half) * R, cy + Math.sin(a0 - half) * R);
    c.lineTo(cx + Math.cos(a0) * R * L, cy + Math.sin(a0) * R * L);
    c.lineTo(cx + Math.cos(a0 + half) * R, cy + Math.sin(a0 + half) * R);
    c.closePath();
    c.fill();
  }
  c.setLineDash([2, 7]);
  c.beginPath(); c.arc(cx, cy, R * 0.86, 0, Math.PI * 2); c.stroke();
  c.setLineDash([]);
}
function boltRing(c, cx, cy, R, col) {
  var seg = Math.PI * 0.44;
  for (var i = 0; i < 3; i++) {
    var a0 = i * (Math.PI * 2 / 3) - Math.PI / 2;
    c.beginPath();
    c.arc(cx, cy, R, a0, a0 + seg);
    c.stroke();
    c.beginPath();
    for (var s = 0; s <= 5; s++) {
      var aa = a0 + (s / 5) * seg;
      var rr = R * (s % 2 === 0 ? 1.14 : 0.9);
      if (s === 0) c.moveTo(cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr);
      else c.lineTo(cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr);
    }
    c.stroke();
  }
}
function dustRing(c, cx, cy, R, col) {
  c.fillStyle = col;
  for (var i = 0; i < 12; i++) {
    var a = i / 12 * Math.PI * 2;
    c.beginPath();
    c.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, Math.max(1.5, R * 0.05), 0, Math.PI * 2);
    c.fill();
  }
}

/* 当前怪物的形象参数（由出题词的词性/掌握度 + 怪物血量决定） */
function monsterTraitOpts() {
  if (!run || !run.monster) return null;
  var word = run.q ? run.q.word : null;
  return {
    boss: run.monster.boss,
    hp: run.monster.hp,
    pos: word ? posOf(word.m) : '',
    lv: word ? ((save.mastery[word.w] || {}).lv || 0) : 0
  };
}

function paintMonsterVisual(o) {
  var cv = $('monster-aura'), emoji = $('monster-emoji');
  if (!cv || !emoji) return;
  if (!o) { cv.width = 0; hideMonsterPos(); return; }
  var F = parseFloat(getComputedStyle(emoji).fontSize) || 64;
  var S = Math.round(F * (o.boss ? 2.5 : 2.1));
  var dpr = Math.min(2, window.devicePixelRatio || 1);
  /* 尺寸未变就复用同一 backing store：每题重设 width/height 会反复分配/释放
     一块新画布内存，长玩期间给渲染进程持续施压 */
  var W = Math.round(S * dpr);
  if (cv.width !== W || cv.height !== W) {
    cv.style.width = S + 'px';
    cv.style.height = S + 'px';
    cv.width = W;
    cv.height = W;
  }
  var c = cv.getContext('2d');
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, S, S);
  var cx = S / 2, cy = S / 2, R = S * 0.44;
  var aura = o.boss ? null : (POS_AURA[o.pos] || null);
  var col = o.boss ? '#ff5d73' : (aura ? aura.c : 'rgba(255,255,255,.55)');
  var alpha = o.lv >= 4 ? 0.5 : (o.lv <= 1 ? 1 : 0.8);
  c.globalAlpha = alpha;
  c.strokeStyle = col;
  c.lineWidth = Math.max(2, S * 0.032);
  c.lineCap = 'round';
  var kind = o.boss ? 'boss' : (aura ? aura.kind : 'dust');
  if (kind === 'boss') { flameRing(c, cx, cy, R, '#ff5d73', 14); c.strokeStyle = '#ffd166'; flameRing(c, cx, cy, R * 0.78, '#ffd166', 9); }
  else if (kind === 'hex') hexRing(c, cx, cy, R);
  else if (kind === 'flame') flameRing(c, cx, cy, R, col, 12);
  else if (kind === 'star') starRing(c, cx, cy, R, col);
  else if (kind === 'bolt') boltRing(c, cx, cy, R, col);
  else dustRing(c, cx, cy, R, col);
  /* 危险红晕：新词 / 弱项（lv≤1），提醒玩家这题别大意 */
  if (!o.boss && o.lv <= 1) {
    c.globalAlpha = 0.4;
    c.strokeStyle = '#ff5d73';
    c.setLineDash([4, 6]);
    c.beginPath(); c.arc(cx, cy, R * 1.18, 0, Math.PI * 2); c.stroke();
    c.setLineDash([]);
  }
  /* 难度之角：血量越厚角越多（2 血 2 角，3+ 血 4 角） */
  c.globalAlpha = alpha;
  var horns = o.hp >= 3 ? 4 : (o.hp === 2 ? 2 : 0);
  for (var h = 0; h < horns; h++) {
    var ang = -Math.PI / 2 + (h < 2 ? (h === 0 ? -0.5 : 0.5) : (h === 2 ? -0.95 : 0.95));
    var bx = cx + Math.cos(ang) * R * 0.9, by = cy + Math.sin(ang) * R * 0.9;
    var tx = cx + Math.cos(ang) * R * 1.26, ty = cy + Math.sin(ang) * R * 1.26;
    var px = Math.cos(ang + Math.PI / 2) * S * 0.05;
    var py = Math.sin(ang + Math.PI / 2) * S * 0.05;
    c.beginPath();
    c.moveTo(bx + px, by + py);
    c.lineTo(tx, ty);
    c.lineTo(bx - px, by - py);
    c.closePath();
    c.fillStyle = o.boss ? '#ffd166' : col;
    c.fill();
  }
  c.globalAlpha = 1;
  /* 词性文字徽标：光环颜色的文字冗余——色弱（尤其红绿/金红难分）与读屏用户
     不用记「金=名词、红=动词…」的图例也能拿到词性；BOSS 红环非词性信息，不标 */
  paintMonsterPos(o);
}

/* 词性徽标：文字 = 冗余信号本体，颜色 = 与光环同色的辅助线索 */
var POS_TXT = { n: '名词', v: '动词', adj: '形容词', adv: '副词', prep: '虚词', conj: '虚词', pron: '虚词' };
function paintMonsterPos(o) {
  var el = $('monster-pos');
  if (!el) return;
  var aura = (!o.boss && POS_AURA[o.pos]) || null;
  if (aura && POS_TXT[o.pos]) {
    el.textContent = POS_TXT[o.pos];
    el.style.borderColor = aura.c;
    el.style.color = aura.c;
    el.hidden = false;
  } else {
    el.hidden = true;
  }
}
function hideMonsterPos() {
  var el = $('monster-pos');
  if (el) el.hidden = true;
}

/* 答完题后亮出词根符文（答题前显示会泄题底，答完展示帮助记忆） */
function revealRune(word) {
  var el = $('monster-rune');
  if (!el || !word) return;
  var p = parseCode(word.w);
  var bits = [];
  var pos = posOf(word.m);
  if (pos) bits.push(pos + '.');
  if (p && p.roots.length) {
    var r0 = p.roots[0], mean = codeRootMean(r0);
    bits.push(r0 + (mean ? '(' + mean + ')' : ''));
  }
  if (!bits.length) { el.hidden = true; return; }
  el.textContent = '🪶 ' + bits.join(' · ');
  el.hidden = false;
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
}

/* ---------- 单词城堡成长线（r21） ----------
   守城成功次数累计 → 城堡 5 级视觉成长（纯 CSS 档位类 clv-1..5，主页/战斗/结算/
   分享卡同步展示；门槛与外观说明见玩法说明页「单词城堡」段）。 */
var CASTLE_LV_WINS = [0, 5, 15, 35, 70];   /* 各级守城成功次数门槛（累计） */
function castleLevel() {
  var w = (save.castle && save.castle.wins) || 0;
  var lv = 1;
  for (var i = CASTLE_LV_WINS.length - 1; i >= 0; i--) {
    if (w >= CASTLE_LV_WINS[i]) { lv = i + 1; break; }
  }
  return lv;
}
function castleWinsAdd(n) {
  save.castle = save.castle || { wins: 0 };
  var before = castleLevel();
  save.castle.wins = Math.min(1e9, (save.castle.wins | 0) + (n || 1));
  var after = castleLevel();
  if (after > before) {
    toast('🏰 城堡升到 Lv.' + after + '！城墙愈发雄伟（见「❓ 玩法说明」单词城堡段）');
    Confetti.burst(60);
  }
  persist();
  return after;
}
/* 守城成功记账：每次「完整守城成功」（冒险/远征/肉鸽/词境/主题包通关，reason=done）
   +1；无尽挑战无通关终局不计（口径写入帮助页）。 */
function castleRecordWin(runData, reason) {
  if (reason !== 'done') return;
  var m = runData.mode;
  if (m === 'adventure' || m === 'expedition') castleWinsAdd(1);
}
/* 战斗页城堡档位视觉：pressure-castle-wrap 挂 clv-1..5（CSS 渐进外观） */
function applyCastleVisual() {
  var wrap = $('pressure-castle-wrap');
  if (!wrap) return;
  var lv = castleLevel();
  for (var i = 1; i <= 5; i++) wrap.classList.toggle('clv-' + i, i === lv);
}

/* ---------- 城防受击：裂纹分档 + 火光烟雾 + 火花 ---------- */
var castleSmokeOn = false;
function updateCastleViz() {
  if (!run || !(run.mode === 'adventure' || run.mode === 'endless' || run.mode === 'expedition')) return;
  var wrap = $('pressure-wrap'), cw = $('castle-fx');
  if (!wrap || !cw) return;
  var p = run.pressure;
  wrap.classList.toggle('dmg-1', p >= 30 && p < 60);
  wrap.classList.toggle('dmg-2', p >= 60 && p < 85);
  wrap.classList.toggle('dmg-3', p >= 85);
  if (p >= 70 && !castleSmokeOn) {
    castleSmokeOn = true;
    ['💨', '🔥', '💨'].forEach(function (em, i) {
      var s = document.createElement('span');
      s.className = 'castle-smoke';
      s.textContent = em;
      s.style.animationDelay = (i * 0.6) + 's';
      cw.appendChild(s);
    });
  } else if (p < 40 && castleSmokeOn) {
    castleSmokeOn = false;
    Array.prototype.forEach.call(cw.querySelectorAll('.castle-smoke'), function (n) { n.remove(); });
  }
}
function castleHitFx() {
  var wrap = $('pressure-castle-wrap'), cw = $('castle-fx');
  if (!wrap || !cw) return;
  wrap.classList.remove('castle-hit');
  void wrap.offsetWidth;
  wrap.classList.add('castle-hit');
  setTimeout(function () { wrap.classList.remove('castle-hit'); }, 500);
  for (var i = 0; i < 2; i++) {
    var s = document.createElement('span');
    s.className = 'castle-spark';
    s.textContent = i ? '✨' : '💥';
    s.style.left = (6 + Math.random() * 26) + 'px';
    s.style.animationDelay = (i * 0.09) + 's';
    cw.appendChild(s);
    (function (node) { setTimeout(function () { node.remove(); }, 750); })(s);
  }
}

/* ---------- 通用小特效：斩击弧 / 白闪 / 红晕 / 冲击环 ---------- */
function monsterCenter() {
  var m = $('monster-emoji');
  if (!m) return null;
  var r = m.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
}
function fxAt(cls, x, y, life) {
  var d = document.createElement('div');
  d.className = cls;
  d.style.left = x + 'px';
  d.style.top = y + 'px';
  $('fx-layer').appendChild(d);
  setTimeout(function () { d.remove(); }, life || 500);
}
function slashAtMonster() {
  var p = monsterCenter();
  if (!p) return;
  var d = document.createElement('div');
  d.className = 'fx-slash';
  d.style.left = (p.x - 45) + 'px';
  d.style.top = (p.y - 45) + 'px';
  $('fx-layer').appendChild(d);
  setTimeout(function () { d.remove(); }, 420);
}
function ringAtMonster(gold) {
  var p = monsterCenter();
  if (!p) return;
  var d = document.createElement('div');
  d.className = 'fx-ring' + (gold ? ' gold' : '');
  d.style.left = (p.x - 30) + 'px';
  d.style.top = (p.y - 30) + 'px';
  $('fx-layer').appendChild(d);
  setTimeout(function () { d.remove(); }, 560);
}
function fxScreenVignette(bad) {
  var d = document.createElement('div');
  d.className = bad ? 'fx-vignette' : 'fx-flash';
  $('fx-layer').appendChild(d);
  setTimeout(function () { d.remove(); }, 460);
}
function killBurstFx() {
  var p = monsterCenter();
  if (p) Confetti.burst(26, p.x, p.y);
  ringAtMonster(true);
  shakeApp(true);
}

/* ---------- 答对金色粒子迸发（r18）：每次答对在怪物位置炸开一簇金色光点 ----------
   性能约束：位置只读一次（monsterCenter 的 getBoundingClientRect 结果整簇复用），
   每粒只有创建/移除各一次 DOM 写，动画全程只动 transform/opacity（合成层，单帧
   预算内完成，零 layout thrash）；连击档位越高簇越大。reduced-motion 直接跳过。 */
function goldBurstFx() {
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  } catch (e) {}
  var p = monsterCenter();
  var layer = $('fx-layer');
  if (!p || !layer) return;
  var heat = (run && run._comboHeat) || 0;
  var n = 10 + heat * 2;
  for (var i = 0; i < n; i++) {
    var s = document.createElement('span');
    s.className = 'fx-gold';
    var ang = (i / n) * Math.PI * 2 + Math.random() * 0.6;
    var dist = 26 + Math.random() * (34 + heat * 6);
    s.style.left = p.x + 'px';
    s.style.top = p.y + 'px';
    s.style.setProperty('--dx', Math.round(Math.cos(ang) * dist) + 'px');
    s.style.setProperty('--dy', Math.round(Math.sin(ang) * dist - 12) + 'px');
    s.style.setProperty('--sz', (4 + Math.random() * 5).toFixed(1) + 'px');
    s.style.animationDuration = (0.5 + Math.random() * 0.22).toFixed(2) + 's';
    layer.appendChild(s);
    (function (node) { setTimeout(function () { node.remove(); }, 780); })(s);
  }
}

/* ---------- BOSS 受击表情帧（r18）：受击一拍换成苦脸，430ms 后回正 ----------
   帧切换是显式状态机：monster-emoji 挂 .hit-face 期间显示 BOSS_HIT_FACE 变体，
   e2e 按类名+textContent 断言；换怪/死亡/新出场由各自的 className/textContent
   重置兜底，回正定时器再用 textContent 身份比对防误写。 */
var BOSS_HIT_FACE = { '🐉': '😵', '🐲': '😵‍💫', '👿': '😖', '🦖': '🥴', '🐋': '😵' };
var hitFaceTimer = 0;
function monsterHitFaceFx() {
  if (hitFaceTimer) { clearTimeout(hitFaceTimer); hitFaceTimer = 0; }
  var me = $('monster-emoji');
  if (!me || !run || !run.monster || !run.monster.boss) return;
  var face = BOSS_HIT_FACE[run.monster.emoji];
  if (!face) return;
  me.classList.add('hit-face');
  me.textContent = face;
  hitFaceTimer = setTimeout(function () {
    hitFaceTimer = 0;
    var cur = $('monster-emoji');
    if (!cur || !run || !run.monster) return;
    if (cur.textContent !== face) return;   /* 已换怪：新怪的脸不回写 */
    cur.textContent = run.monster.emoji;
    cur.classList.remove('hit-face');
  }, 430);
}

/* ---------- 蓄力一击：答题时点击怪物（或 ⚡ 按钮），约 1 秒蓄满自动释放 ----------
   规则：每题限一次；伤害最多打到 1 血（不抢答题循环的击杀）；残血改为震慑击退压境。
   天赋联动：蓄雷一击 smite 伤害翻倍 / 连击之魂 soul 增强震慑 / 屠龙蓄能 slayer 对 BOSS 加金币。 */
var chargeSt = null;
function canCharge() {
  return !!(run && run.q && !run.q.locked && !run.ended && combatLike() &&
    $('memcard').hidden && $('banner').hidden &&
    !hasMod('hex') &&   /* 妖印词缀：蓄力一击被封印 */
    !run.q.chargeUsed && (!chargeSt || !chargeSt.active));
}
function cancelCharge() {
  if (chargeSt) {
    clearTimeout(chargeSt.to);
    if (chargeSt.ring) chargeSt.ring.remove();
    chargeSt = null;
  }
  var fig = $('monster-figure');
  if (fig) fig.classList.remove('charging');
}
function tryStartCharge() {
  if (!run || !run.q || run.q.locked || run.ended) return;
  if (hasMod('hex')) {   /* 妖印词缀：给出一次提示，不弹窗轰炸 */
    if (!run.q.hexToasted) { run.q.hexToasted = 1; toast('🔮 妖印词缀：蓄力一击被封印！'); }
    return;
  }
  if (!canCharge()) return;
  cancelCharge();
  var fig = $('monster-figure');
  var ring = document.createElement('div');
  ring.className = 'charge-ring';
  fig.appendChild(ring);
  fig.classList.add('charging');
  var q = run.q, seq = runEpoch;
  chargeSt = {
    q: q, epoch: seq, ring: ring, active: true,
    to: setTimeout(function () {
      var st = chargeSt;
      cancelCharge();
      if (!st || !run || run.ended || runEpoch !== seq || run.q !== q || q.locked) return;
      releaseCharge(q);
    }, 900)
  };
  Sfx.tone(280, .1, 'sine', 0, .045);
  Sfx.tone(430, .25, 'sine', .12, .045);
}
function releaseCharge(q) {
  q.chargeUsed = true;
  $('btn-charge').hidden = true;
  var m = run.monster;
  if (!m) return;
  var smite = talentLv('smite') > 0;
  var dmg = smite ? 2 : 1;
  fxScreenVignette(false);
  slashAtMonster();
  var mon = $('monster-emoji');
  mon.classList.remove('hit');
  void mon.offsetWidth;
  mon.classList.add('hit');
  monsterHitFaceFx();             /* 蓄力一击也走 BOSS 受击表情帧（r18） */
  goldBurstFx();
  Sfx.tone(760, .14, 'square', 0, .07);
  Sfx.tone(980, .18, 'triangle', .06, .07);
  if (m.shield > 0) {
    m.shield--;
    fx('⚡ 蓄力一击击碎了石肤护盾！', 'good', 25, 22);
  } else if (m.hp > 1) {
    m.hp = Math.max(1, m.hp - dmg);
    fx('⚡ 蓄力一击 -' + dmg + (m.hp === 1 ? '·残血！' : ''), 'good', 25, 24);
    if (smite) fx('⚡⚡ 蓄雷强化 ×2', 'good', 25, 12);
  } else {
    var knock = Math.round(6 * (1 + 0.1 * talentLv('soul')));
    if (m.boss && talentLv('slayer')) {
      var g = 8 * talentLv('slayer');
      save.coins += g;
      run.coinsEarned += g;
      fx('🐉 屠龙蓄能 +' + g + '🪙', 'good', 30, 40);
    }
    addPressure(-knock);
    fx('⚡ 震慑！敌军压境 -' + knock + '%', 'good', 25, 24);
  }
  updateHUD();
  paintMonsterVisual(monsterTraitOpts());
}

/* ========================= 词汇密码（词根词缀拆解） ========================= */
var CODE_PREFIX = [
  ['inter', '之间'], ['trans', '横过'], ['under', '不足'], ['over', '过度'],
  ['anti', '反对'], ['auto', '自动'], ['sub', '下面'], ['dis', '分开/不'],
  ['com', '共同'], ['con', '共同'], ['pre', '预先'], ['pro', '向前'],
  ['im', '进入/不'], ['in', '进入/不'], ['ex', '向外'], ['re', '再次'],
  ['de', '向下/去除'], ['mis', '错误'], ['un', '不'], ['en', '使…'], ['bi', '双']
];
var CODE_ROOT = [
  ['spect', '看'], ['struct', '建造'], ['scrip', '写'], ['graph', '写/记录'],
  ['phon', '声音'], ['bio', '生命'], ['geo', '地球'], ['meter', '测量'],
  ['scope', '观察'], ['press', '压'], ['port', '携带'], ['dict', '说'],
  ['ject', '投掷'], ['duct', '引导'], ['tract', '拉'], ['form', '形状'],
  ['vis', '看'], ['vid', '看'], ['aud', '听'], ['mit', '送'], ['miss', '送'],
  ['fer', '带来'], ['cede', '走/让'], ['ceed', '走'], ['cur', '跑'],
  ['vert', '转'], ['rupt', '破裂'], ['sist', '站立'], ['tain', '持有'],
  ['cap', '抓/取'], ['pos', '放置'], ['pel', '推'], ['ven', '来'],
  ['loc', '地方'], ['nat', '出生'], ['temp', '时间'], ['termin', '终点'],
  ['lect', '选/收集'], ['text', '编织'], ['sens', '感觉'], ['sent', '感觉'],
  ['mem', '记忆'], ['ped', '脚'], ['man', '手'], ['cord', '心'], ['cent', '百'],
  ['ann', '年'], ['morph', '形态'], ['path', '感情'], ['psych', '心理'],
  ['lum', '光'], ['luc', '光'], ['grav', '重'], ['vac', '空'], ['volv', '转'],
  ['viv', '活'], ['vit', '生命'], ['corp', '身体'], ['gener', '产生'],
  ['greg', '群'], ['jud', '判断'], ['leg', '法律'], ['migr', '迁移'],
  ['min', '小'], ['nov', '新'], ['oper', '工作'], ['opt', '选择'],
  ['ord', '顺序'], ['pend', '悬挂'], ['pet', '寻求'], ['pict', '画'],
  ['pon', '放置'], ['popul', '人民'], ['punct', '刺'], ['reg', '统治'],
  ['rot', '转'], ['sci', '知道'], ['sect', '切'], ['sequ', '跟随'],
  ['sert', '放置'], ['serv', '保持'], ['sign', '标记'], ['simil', '相似'],
  ['soc', '社会'], ['sol', '太阳/单独'], ['son', '声音'], ['spir', '呼吸'],
  ['tact', '触摸'], ['tech', '技术'], ['terr', '大地'], ['test', '见证'],
  ['therm', '热'], ['tom', '切'], ['tox', '毒'], ['turb', '扰乱'],
  ['uni', '一'], ['urb', '城市'], ['val', '价值'], ['var', '变化'],
  ['ver', '真实'], ['verb', '词语'], ['vers', '转'], ['vic', '征服'],
  ['vinc', '征服'], ['voc', '喊/声音'], ['vol', '意愿'], ['vor', '吃'],
  ['tele', '远'], ['gram', '写/记录'], ['writ', '写'], ['photo', '光/照相'], ['hydro', '水']
];
var CODE_SUFFIX = [
  ['ation', '名词后缀'], ['ition', '名词后缀'], ['ment', '名词后缀'],
  ['ness', '名词后缀'], ['able', '能…的'], ['ible', '能…的'],
  ['ful', '充满…的'], ['less', '无…的'], ['ive', '…性的'], ['ous', '…多的'],
  ['al', '…的'], ['ic', '…的'], ['ly', '…地'], ['er', '…者'], ['or', '…者'],
  ['ist', '…的人'], ['ism', '主义'], ['ify', '使…化'], ['ize', '使…化']
];
/* ---------- r20 扩容合并：words.js 的词根词缀扩展库（CODE_*_EXT）并入基础清单 ----------
   R20 新增 249 条拉丁/希腊词根 + 11 前缀 + 15 后缀（数据工程在 words.js，每条带
   词源释义与经「词典命中 + 真实拆解」校验的典型词例）。words.js 加载失败（部署漏传/
   离线半更新）时回退基础清单，词汇密码照常可用——与 buildEnc 同款容错纪律。 */
var CODE_MERGED = null;
function codeDict() {
  if (CODE_MERGED) return CODE_MERGED;
  var extR = (typeof CODE_ROOT_EXT !== 'undefined') ? CODE_ROOT_EXT : [];
  var extP = (typeof CODE_PREFIX_EXT !== 'undefined') ? CODE_PREFIX_EXT : [];
  var extS = (typeof CODE_SUFFIX_EXT !== 'undefined') ? CODE_SUFFIX_EXT : [];
  CODE_MERGED = {
    roots: CODE_ROOT.concat(extR),
    prefixes: CODE_PREFIX.concat(extP),
    suffixes: CODE_SUFFIX.concat(extS)
  };
  return CODE_MERGED;
}
/* 词根释义查表（合并清单：基础 + 扩容），符文/实验室/词族共用 */
function codeRootMean(root) {
  var D = codeDict();
  for (var i = 0; i < D.roots.length; i++) {
    if (D.roots[i][0] === root) return D.roots[i][1];
  }
  return '';
}
function parseOnce(w, usePrefix) {
  try {
    var D = codeDict();
    var rest = w, segs = [], matched = 0, roots = [];
    if (usePrefix) {
      var prefs = D.prefixes.slice().sort(function (a, b) { return b[0].length - a[0].length; });
      for (var i = 0; i < prefs.length; i++) {
        if (rest.length >= prefs[i][0].length + 2 && rest.indexOf(prefs[i][0]) === 0) {
          segs.push({ pos: -1, t: prefs[i][0] + '-(' + prefs[i][1] + ')' });
          matched += prefs[i][0].length;
          rest = rest.slice(prefs[i][0].length);
          break;
        }
      }
    }
    var sufs = D.suffixes.slice().sort(function (a, b) { return b[0].length - a[0].length; });
    var sufSeg = null;
    for (var j = 0; j < sufs.length; j++) {
      var L = rest.length - sufs[j][0].length;
      if (L >= 2 && rest.lastIndexOf(sufs[j][0]) === rest.length - sufs[j][0].length) {
        sufSeg = { pos: 99, t: '-' + sufs[j][0] + '(' + sufs[j][1] + ')' };
        matched += sufs[j][0].length;
        rest = rest.slice(0, L);
        break;
      }
    }
    var hits = [];
    var rlist = D.roots.slice().sort(function (a, b) { return b[0].length - a[0].length; });
    for (var k = 0; k < rlist.length && hits.length < 2; k++) {
      var r = rlist[k];
      var at = rest.indexOf(r[0]);
      while (at >= 0) {
        var overlap = hits.some(function (h) { return at < h.end && at + r[0].length > h.start; });
        if (!overlap) {
          hits.push({ start: at, end: at + r[0].length, pos: at, t: r[0] + '(' + r[1] + ')' });
          roots.push(r[0]);
          matched += r[0].length;
          break;
        }
        at = rest.indexOf(r[0], at + 1);
      }
    }
    hits.forEach(function (h) { segs.push(h); });
    if (sufSeg) segs.push(sufSeg);
    segs.sort(function (a, b) { return a.pos - b.pos; });
    var hasRoot = hits.length > 0;
    if (!hasRoot && segs.length < 2) return null;
    if (matched < w.length * 0.5) return null;
    return { text: segs.map(function (s) { return s.t; }).join(' + '), roots: roots, matched: matched };
  } catch (e) { return null; }
}
/* 双解析择优：避免把 mission 误拆成 mis+sion 而丢掉词根 miss */
var codeMemo = {};
function parseCode(w) {
  if (w in codeMemo) return codeMemo[w];
  var a = parseOnce(w, true);
  var b = parseOnce(w, false);
  var score = function (p) { return p ? p.matched + p.roots.length * 0.5 : -1; };
  codeMemo[w] = score(b) > score(a) ? b : a;
  return codeMemo[w];
}
function wordCode(w) {
  var p = parseCode(w);
  return p ? p.text : '';
}

/* 同根词家族：共享词根的其它单词（记忆卡片里展示，举一反三） */
var familyMemo = {};
function wordFamily(w) {
  if (w in familyMemo) return familyMemo[w];
  var mine = parseCode(w);
  var fam = [];
  if (mine && mine.roots.length) {
    var myRoots = {};
    mine.roots.forEach(function (r) { myRoots[r] = 1; });
    for (var i = 0; i < ALL_WORDS.length && fam.length < 3; i++) {
      var it = ALL_WORDS[i];
      if (it.w === w) continue;
      var p = parseCode(it.w);
      if (!p) continue;
      var share = p.roots.some(function (r) { return myRoots[r]; });
      if (share) fam.push(it);
    }
  }
  familyMemo[w] = fam;
  return fam;
}

/* ========================= 词景（emoji 场景联想，r17 新增维度） =========================
   双通道记忆（语言+图像）：给具象词配 2-3 个 emoji 组成的「词景」小场景。
   · SCENE_CATS：≥6 类具象词（动物/食物/天气/动作/场所/情绪/自然/人物）的显式
     映射表——主体元素是词本体的图像，环境元素补出场景感；hook 是该类词的
     联想提示一句话（记忆画像用）。纯 emoji 组合，零新依赖。
   · EMOJI_OF 里没有显式映射的词：按释义关键词归类，主体沿用 EMOJI_OF 单 emoji
     + 类别氛围元素组成 2 元素词景（sceneOf）。
   · 懒渲染：sceneOf 按需调用 + memo（不预热全库），题面/词详情/结算三词卡各取所需，
     一次一次词只算一次，不卡帧。 */
var SCENE_CATS = [
  { id: 'animal', name: '动物', hook: '把这个词放进它出没的野外一幕',
    words: { bat: '🦇🌙', insect: '🐛🍃', germ: '🦠🔬', bacteria: '🦠🧫', hawk: '🦅🪶', beast: '🦁🌾',
      mammal: '🐬🌊', cattle: '🐄🌾', livestock: '🐄🚜', herd: '🐘🌾', prey: '🦎🎯', wing: '🪽🌤️',
      claw: '🐾🪵', swarm: '🐝🌪️', fossil: '🦴🪨', marsh: '🐸🌾' } },
  { id: 'food', name: '食物', hook: '想象它出现在餐桌上的一角',
    words: { snack: '🍬🛋️', beverage: '🥤🧊', cocktail: '🍹🍋', barbecue: '🍖🔥', feast: '🍽️🥂',
      banquet: '🍽️🏮', cereal: '🌾🥣', grain: '🌾🌾', crop: '🌾🚜', herb: '🌿🍲', appetite: '🍽️😋' } },
  { id: 'weather', name: '天气', hook: '想象窗外这种天色正在发生',
    words: { hurricane: '🌪️🌊', blizzard: '❄️🌨️', drought: '🏜️☀️', flood: '🌊🏚️', thunder: '⛈️🌩️',
      lightning: '⚡🌩️', hail: '🌨️🧊', breeze: '🍃😊', temperature: '🌡️🌤️',
      climate: '🌦️🌍', tide: '🌊🌙' } },
  { id: 'action', name: '动作', hook: '在脑海里把动作演一遍',
    words: { leap: '🏃💨', crawl: '🧎🐜', dive: '🤿🌊', toss: '🤾🏀', grasp: '✊🤏', chop: '🪓🪵',
      carve: '🗿🔨', construct: '🏗️🏗️', destroy: '💥🧱', repair: '🔧⚙️', mend: '🧵🪡', weave: '🧶🪡',
      calculate: '🧮✏️', weigh: '⚖️📦', decide: '🤔💭', yell: '🗣️📢', whisper: '🤫💬', sigh: '😮‍💨💭',
      bite: '😋🍎', chew: '😋🥩', float: '🛟🌊', slide: '🛝💨', slip: '🍌🤸', spin: '🌀🎠',
      rotate: '🔄⚙️', swing: '🌳🧒', sway: '🌿🍃', tremble: '😰💥', charge: '⚔️🐎', rush: '🏃⏰',
      wander: '🚶🗺️', roam: '🚶🌾', glance: '👀⚡', grin: '😀🦷', frown: '😠💢', yawn: '🥱😪',
      shrug: '🤷💬', kneel: '🧎🙏', punch: '👊💥', grip: '✊💪', snatch: '🖐️💨', hurl: '🏋️💨',
      spill: '🥛💦', splash: '💦🌊', spray: '🚿💨', boil: '♨️🍲', roast: '🍗🔥', slice: '🔪🍞',
      stir: '🥄☕', whip: '🥣💨', swallow: '😮💧', hammer: '🔨🔩' } },
  { id: 'place', name: '场所', hook: '把自己放进这个场所走一圈',
    words: { castle: '🏰🚩', palace: '🏛️👑', tower: '🗼☁️', temple: '🛕🕯️', church: '⛪🕯️',
      cathedral: '⛪🚪', chapel: '⛪🕯️', monument: '🗿🌸', statue: '🗿🕊️', gallery: '🖼️🎨',
      tunnel: '🕳️🚇', campus: '🏫🎓', kindergarten: '🧒🧸', nursery: '🍼🧸', suburb: '🏘️🌳',
      workshop: '🏭🔧', stadium: '🏟️⚽', harbor: '⚓🚢', canal: '🛳️💧', beach: '🏖️⛱️',
      coast: '🏖️🌊', cliff: '⛰️🐦', canyon: '🏞️🌉', cave: '🕳️🦇', meadow: '🌼🦋', jungle: '🌴🐒',
      court: '⚖️🏛️', lounge: '🛋️☕', lobby: '🏨🚪', balcony: '🌆🪴', attic: '🪜📦',
      basement: '🪜🔦', dock: '⚓📦', cabin: '🛖🌲', mansion: '🏡🌳', shed: '🛠️🏚️',
      orchard: '🍎🌳' } },
  { id: 'emotion', name: '情绪', hook: '回忆一次这种情绪袭来的瞬间',
    words: { hatred: '😡💢', sorrow: '😢💧', grief: '😢🥀', terror: '😱💥', panic: '😰💨',
      misery: '😭🌧️', laughter: '😂🤣', weep: '😭💧', nightmare: '😈🌙', anxiety: '😰🌀',
      envy: '😒💚', disgust: '🤢👎', affection: '🥰💗', passion: '🔥💗', sympathy: '🤗💗',
      enthusiasm: '🔥🎉', optimism: '🌅💪', outrage: '😡⚡', content: '😌☕', calm: '🧘💧' } },
  { id: 'nature', name: '自然', hook: '想象这片自然景象就在眼前',
    words: { volcano: '🌋🔥', wave: '🌊🏖️', dawn: '🌅🌄', horizon: '🌅🚶',
      stream: '🏞️💧', peninsula: '🗺️🌊', plateau: '🏔️🌫️', peak: '⛰️❄️', summit: '🚩⛰️',
      slope: '⛷️📐', glacier: '🧊🏔️', reservoir: '💧🏞️', swamp: '🐊🌿', timber: '🪵🌲',
      solar: '☀️🔋', lunar: '🌙🔭', planet: '🪐🌌', universe: '🌌✨', galaxy: '🌌🌠' } },
  { id: 'people', name: '人物', hook: '想象这个人正在做的那件事',
    words: { emperor: '👑🏯', prince: '🤴🏰', princess: '👸🏰', warrior: '⚔️🛡️', soldier: '🪖🎖️',
      troop: '🪖🚩', pirate: '🏴‍☠️⚓', thief: '🥷🌙', burglar: '🥷🔐', bandit: '🥷🌵',
      spy: '🕵️🕶️', dentist: '🦷🪥', physician: '👨‍⚕️🩺', surgeon: '👨‍⚕️🔪', professor: '👨‍🏫📚',
      engineer: '👨‍🔧📐', mechanic: '🔧🚗', carpenter: '🪚🪵', merchant: '💼📦',
      chauffeur: '🚕🧑‍✈️', bachelor: '🎓💍', millionaire: '💰🏦', infant: '👶🍼',
      bride: '👰💍', guardian: '🛡️🧒', monarch: '👑🏛️', aristocrat: '🎩🥂' } }
];
/* 显式映射之外的 EMOJI_OF 词按释义关键词归类，补一枚氛围元素成 2 元素词景 */
var SCENE_MEAN_MATCH = [
  ['animal', /兽|鸟|鱼|虫|象|狮|虎|牛|羊|马|狗|猫|鲸|鲨|豚|蛙|蛇|鹿|兔|鼠|蜂|蝶|蚁|鹰|鸦|鸽|鸡|鸭|猪|狼|狐|熊|蟹|虾|贝|昆虫|哺乳|牲畜|野兽|兽群|翅膀|爪|巢|猎物|蝙蝠/],
  ['food', /食物|饭|餐|菜|肉|面包|米|面|糖|果|蔬|饮|茶|咖啡|酒|奶|油|盐|粮|零食|膳|谷|宴|烧烤|胃口|食欲|药剂|维生素|疫苗|药物|剂量|胶囊|毒药/],
  ['weather', /天气|气候|雨|雪|风|雷|电|雾|霜|冰|晴|云|虹|风暴|洪水|干旱|潮汐|波浪|温度|太阳|月亮|黎明|地平线/],
  ['emotion', /情绪|感情|高兴|快乐|悲伤|愤怒|害怕|恐惧|惊慌|喜|忧|焦虑|兴奋|满意|骄傲|羞|嫉妒|羡慕|孤独|绝望|乐观|紧张|放松|平静|热情|冷漠|憎恨|悲痛|恐慌|痛苦|笑|哭|噩梦|同情|厌恶|喜爱|满足|智慧|记忆|回忆/],
  ['place', /场所|馆|厅|房|室|院|园|场|店|站|校|教堂|宫殿|城堡|塔|桥|街|市|村|镇|监狱|医院|银行|旅馆|剧院|博物馆|图书馆|工厂|农场|庙|廊|郊区|宿舍|地下室|阳台|阁楼|码头|船舱|宅邸|小屋|棚|法院|校园|城市|家庭/],
  ['nature', /自然|星空|宇宙|行星|银河|宇宙的|月球的|丛|林|木|花|草|根|茎|芽|农业|庄稼|木材|运河|小溪/],
  ['people', /人$|者|师|家|员|士|官|王|后|子|匠|商|医|徒|犯|敌|友|伴|侣|童|婴儿|青少年|皇帝|王子|公主|战士|士兵|部队|海盗|小偷|夜贼|强盗|间谍|律师|陪审|教授|工程师|技工|木匠|司机|学士|百万富翁|新娘|双胞胎|同伴|伙伴|同志|贵族|君主|监护人|人质/],
  ['action', /^v\./]
];
var SCENE_AMBIENT = {
  animal: ['🌿', '🌾', '🌳', '🏞️'], food: ['🍽️', '🥢', '🧺'], weather: ['☁️', '🌤️', '🌈'],
  action: ['💨', '✨'], place: ['🚪', '🕯️', '🪑'], emotion: ['💭', '💫'],
  nature: ['🏞️', '✨'], people: ['💬', '🚶'], object: ['✨', '💡']
};
var sceneMemo = {};
function sceneCatOf(w, mean) {
  for (var i = 0; i < SCENE_CATS.length; i++) {
    if (SCENE_CATS[i].words[w]) return SCENE_CATS[i];
  }
  var m = mean || MEANING_OF[w] || '';
  for (var j = 0; j < SCENE_MEAN_MATCH.length; j++) {
    if (SCENE_MEAN_MATCH[j][1].test(m)) return { id: SCENE_MEAN_MATCH[j][0], name: '', words: {}, hook: '' };
  }
  return null;
}
/* 词景：2-3 个 emoji 组合（显式映射优先；EMOJI_OF 词按类补氛围元素）。无景返回 '' */
function sceneOf(w) {
  if (w in sceneMemo) return sceneMemo[w];
  var out = '';
  for (var i = 0; i < SCENE_CATS.length; i++) {
    if (SCENE_CATS[i].words[w]) { out = SCENE_CATS[i].words[w]; break; }
  }
  if (!out && typeof EMOJI_OF !== 'undefined' && EMOJI_OF[w]) {
    var cat = sceneCatOf(w);
    var amb = (SCENE_AMBIENT[cat && cat.id] || SCENE_AMBIENT.object);
    out = EMOJI_OF[w] + amb[hashStr(w) % amb.length];
  }
  sceneMemo[w] = out;
  return out;
}
function sceneHookOf(w) {
  var cat = sceneCatOf(w);
  return (cat && cat.hook) || '';
}

/* ---------- 简易音节拆分（无词根词的记忆画像兜底） ----------
   元音组（含元音字母组合 aa-uy）按「最大 onset 原则」切分：组间辅音簇尽量划给
   下一音节，但下一音节开头必须是英语合法 onset（辅音簇白名单），否则回退少留一个。
   结尾「辅音+e」且 e 独立成组时按不发音并入前一音节（make/house 判回单音节）。
   拆分覆盖全部字母、近似即可——展示时标注「约」。 */
var SYL_ONSETS = ['bl', 'br', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gr', 'pl', 'pr', 'sc', 'sk', 'sl',
  'sm', 'sn', 'sp', 'st', 'tr', 'tw', 'sw', 'ch', 'sh', 'th', 'ph', 'wh', 'ck', 'qu', 'str', 'spr',
  'scr', 'spl', 'shr', 'thr', 'squ', 'sch', 'gn', 'kn', 'wr', 'dw'];
function sylLegalOnset(c) {
  if (c.length <= 1) return true;
  return SYL_ONSETS.indexOf(c) >= 0;
}
/* y 的元音性：词首、或紧邻其它元音字母时是半元音/辅音（yes/beyond/royal），
   其余（词尾、辅音之间）是元音（study/deny/happy） */
function sylIsVowelAt(s, i) {
  var c = s[i];
  if ('aeiou'.indexOf(c) >= 0) return true;
  if (c !== 'y' || i === 0) return false;
  var prevV = i > 0 && 'aeiou'.indexOf(s[i - 1]) >= 0;
  var nextV = i + 1 < s.length && 'aeiou'.indexOf(s[i + 1]) >= 0;
  return !prevV && !nextV;
}
function syllablesOf(w) {
  var s = String(w || '').toLowerCase();
  if (!/^[a-z]{3,}$/.test(s)) return '';
  var groups = [], i = 0;
  while (i < s.length) {
    if (sylIsVowelAt(s, i)) {
      var j = i;
      while (j < s.length && sylIsVowelAt(s, j)) j++;
      groups.push([i, j]);
      i = j;
    } else i++;
  }
  /* 相邻元音组合并（ea/oo/ai/ue/ua… 双元音字母算一个韵腹；合并后总长 ≤2，避免 eyo 连环并） */
  var merged = [];
  for (var g = 0; g < groups.length; g++) {
    var mg = merged[merged.length - 1];
    if (merged.length && mg[1] === groups[g][0] && groups[g][1] - groups[g][0] === 1 &&
        groups[g][1] - mg[0] <= 2) {
      mg[1] = groups[g][1];
    } else merged.push(groups[g].slice());
  }
  /* 结尾不发音 e：独立成组的结尾 e 且前面只隔一个辅音 → 并回前一音节（覆盖显示不丢字母） */
  var last = merged[merged.length - 1];
  if (merged.length >= 2 && last[1] === s.length && last[1] - last[0] === 1 && s[last[0]] === 'e') {
    var gapL = last[0] - merged[merged.length - 2][1];
    if (gapL === 1) {
      merged[merged.length - 2][1] = last[1];
      merged.pop();
    }
  }
  if (merged.length < 2) return '';   /* 单音节无需拆 */
  var cuts = [];
  for (var g2 = 0; g2 < merged.length - 1; g2++) {
    var gs = merged[g2][1], ge = merged[g2 + 1][0];
    /* 最长合法 onset 优先：从簇首向后试，第一个合法前缀即 onset（单辅音恒合法，必有解） */
    var k = gs, onsetLen = 1;
    while (k < ge) {
      if (sylLegalOnset(s.slice(k, ge))) { onsetLen = ge - k; break; }
      k++;
    }
    cuts.push(Math.max(gs, ge - onsetLen));
  }
  var parts = [], prev = 0;
  cuts.forEach(function (c) { parts.push(s.slice(prev, c)); prev = c; });
  parts.push(s.slice(prev));
  return parts.join('·');
}

/* ---------- 例句填空（记忆画像）：按词性套模板挖空目标词 ----------
   零语料依赖：模板给出语法框架，空位留给目标词，配首字母提示展开与揭晓。 */
var CLOZE_TPL = {
  v: ['We decided to ____ before it was too late.', 'Can you ____ this for me?', 'She managed to ____ in the end.', 'They plan to ____ every morning.'],
  n: ['The report mentioned the ____ in detail.', 'He wrote the ____ in his notebook.', 'Have you ever seen a ____ like this?', 'There was a ____ near the old house.'],
  adj: ['The result was quite ____.', 'Everyone felt ____ about it.', 'It may sound ____, but it works.'],
  adv: ['She finished the work ____.', 'He answered the question ____ .'],
  any: ['Try to use “____” in a sentence of your own.']
};
function clozeOf(w) {
  var pos = posOf(MEANING_OF[w] || '');
  var bank = CLOZE_TPL[pos] || CLOZE_TPL.any;
  return bank[hashStr(w) % bank.length];
}

/* ========================= 每日学习计划 ========================= */
function dateKey(d) {
  var x = d || new Date();
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}
function logAnswer(ok) {
  var k = dateKey();
  var lg = save.dailyLog[k] || (save.dailyLog[k] = { a: 0, c: 0 });
  lg.a++;
  if (ok) lg.c++;
  /* dailyLog 按天只增不减：超过 120 天裁掉最旧 key，防长玩档案膨胀 */
  var keys = Object.keys(save.dailyLog);
  if (keys.length > 120) {
    keys.sort();
    keys.slice(0, keys.length - 120).forEach(function (old) { delete save.dailyLog[old]; });
  }
}
function ensurePlanDay() {
  var t = new Date().toDateString();
  if (save.planDay.date !== t) {
    save.planDay = { date: t, done: 0, total: 0, complete: false };
  }
}
function countDue() {
  var now = Date.now(), n = 0;
  for (var w in save.mastery) {
    var m = save.mastery[w];
    if (m.seen > 0 && m.lv < 5 && m.due && m.due <= now) n++;
  }
  return n;
}
function buildPlanPool(ids, unitCtx) {
  var pool = buildPool(ids);
  var now = Date.now();
  var due = pool.filter(function (x) {
    var m = save.mastery[x.w];
    return m && m.seen > 0 && m.lv < 5 && m.due && m.due <= now;
  }).sort(function (a, b) { return save.mastery[a.w].due - save.mastery[b.w].due; }).slice(0, 12);
  var seenSet = {};
  due.forEach(function (x) { seenSet[x.w] = 1; });
  var fresh = [];
  /* r21 新词目标：考试倒计时生效且目标书=当前书时用考试排程量，否则用设置页目标 */
  var newN = planNewTarget();
  /* 单元模式：新词严格按当前单元顺序推进；
     非单元模式（r21）：按真题词频加权排序——前期 T1 高频新词优先进入计划 */
  var src = (unitCtx && unitCtx.words.length) ? unitCtx.words
    : pool.slice().sort(function (a, b) { return freqWeight(b.w) - freqWeight(a.w); });
  src.forEach(function (x) {
    if (fresh.length < newN && !save.mastery[x.w] && !seenSet[x.w]) fresh.push(x);
    seenSet[x.w] = seenSet[x.w] || (!save.mastery[x.w] ? 1 : seenSet[x.w]);
  });
  /* 单元新词不够时从全库补足 */
  for (var i = 0; i < pool.length && fresh.length < newN; i++) {
    var x2 = pool[i];
    if (!save.mastery[x2.w] && !seenSet[x2.w]) { fresh.push(x2); seenSet[x2.w] = 1; }
  }
  var all = due.concat(fresh);
  if (all.length < 4) all = buildReviewPool(ids);
  return shuffle(all);
}
function renderPlan() {
  ensurePlanDay();
  var card = $('plan-card');
  var dueN = Math.min(countDue(), 12);
  var target = planNewTarget();
  var pct = save.planDay.total ? Math.min(1, save.planDay.done / save.planDay.total) : 0;
  if (save.planDay.complete) pct = 1;
  $('plan-ring').style.strokeDashoffset = (182.2 * (1 - pct)).toFixed(1);
  $('plan-ring-text').textContent = Math.round(pct * 100) + '%';
  /* r21：考试倒计时生效时计划描述带来源标注 */
  var examOn = examPlanActive();
  $('plan-desc').textContent = save.planDay.complete
    ? '✅ 今日计划已完成，明天再来！'
    : (examOn ? '📅 考试排程：复习 ' + dueN + ' 个到期词 + 学 ' + target + ' 个新词'
    : '复习 ' + dueN + ' 个到期词 + 学 ' + target + ' 个新词');
  var btn = $('btn-plan');
  if (save.planDay.complete) {
    card.classList.add('done');
    btn.textContent = '💪 再练一局';
  } else {
    card.classList.remove('done');
    btn.textContent = save.planDay.done > 0 ? '▶ 继续计划 (' + save.planDay.done + '/' + save.planDay.total + ')' : '▶ 开始计划';
  }
}
function startPlan() {
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];
  startRun('plan', ids, 'normal');
}

/* ========================= 考试倒计时计划（r21） =========================
   设置页选考试日期 + 目标词书 → 自动排每日新学量：
     剩余词数 / 剩余天数 = 基准量，当日总量 = 新词 + SRS 到期量（复习优先，
     总量超上限时新词让位）；主页徽章 D-N；完成度进记忆报告新板块。
   dateStr 时间旅行：window.__wqDateOverride 供 e2e/unit 注入『今天』，
   排程函数全部经由 examTodayStr() 取当日——测试不污染真实时钟。 */
var __wqDateOverride = null;   /* 'YYYY-MM-DD' 字符串；null = 用真实时钟 */
function examTodayStr() {
  if (typeof window !== 'undefined' && window.__wqDateOverride && /^\d{4}-\d{2}-\d{2}$/.test(window.__wqDateOverride)) {
    return window.__wqDateOverride;
  }
  return dateKey(new Date());
}
function examDateOk(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ''); }
/* 'YYYY-MM-DD' → 本地当日 0 点（不走 UTC 解析，避免时区偏移吃掉一天） */
function examDateParse(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!m) return null;
  var d = new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d.getTime()) ? null : d;
}
/* 剩余天数：考试日=0；未设置=-1；已过期=-2 */
function examDaysLeft(todayStr) {
  var ep = save.examPlan || {};
  if (!examDateOk(ep.date)) return -1;
  var today = examDateParse(todayStr || examTodayStr());
  var dday = examDateParse(ep.date);
  if (!today || !dday) return -1;
  var diff = Math.round((dday - today) / 864e5);
  return diff;
}
/* 目标词书剩余词数：总词数 − 已学（该词书桶内 seen>0） */
function examRemainingWords(bookId) {
  var bid = wordBookReady(bookId) ? bookId : activeBookId();
  var total = 0, learned = 0;
  var mMap = bookMasteryMap(bid);
  allBookLists(bid).forEach(function (l) {
    total += l.words.length;
    l.words.forEach(function (p) { var m = mMap[p[0]]; if (m && m.seen > 0) learned++; });
  });
  return { total: total, learned: learned, remain: Math.max(0, total - learned) };
}
/* 考试计划是否在生效：有日期、未过期、且目标书=当前激活词书 */
function examPlanActive() {
  var ep = save.examPlan || {};
  if (!examDateOk(ep.date)) return false;
  if (examDaysLeft() <= 0) return false;
  return (ep.book || activeBookId()) === activeBookId();
}
/* 每日新学量：ceil(剩余词/剩余天数)，夹取 [0, 50]；
   考试日/已过期 → 0（考前清零）；当日总量随 SRS 到期动态调整（复习优先） */
var EXAM_NEW_CAP = 50;      /* 单日新学上限（健康梯度） */
var EXAM_TOTAL_CAP = 60;    /* 当日计划总量上限：到期复习优先，新词让位 */
function examDailyNew() {
  var ep = save.examPlan || {};
  var days = examDaysLeft();
  var dueN = srsCountToday();
  if (!examDateOk(ep.date) || days <= 0) {
    return { days: days, newN: 0, dueN: dueN, total: dueN, remain: 0, learned: 0, totalWords: 0 };
  }
  var r = examRemainingWords(ep.book || activeBookId());
  var newN = r.remain > 0 ? Math.max(1, Math.min(EXAM_NEW_CAP, Math.ceil(r.remain / days))) : 0;
  var total = newN + dueN;
  if (total > EXAM_TOTAL_CAP) { newN = Math.max(0, EXAM_TOTAL_CAP - dueN); total = newN + dueN; }
  return { days: days, newN: newN, dueN: dueN, total: total, remain: r.remain, learned: r.learned, totalWords: r.total };
}
/* 今日计划的新词目标：考试排程生效时用排程量，否则用设置页目标 */
function planNewTarget() {
  if (examPlanActive()) return examDailyNew().newN;
  return save.plan.target || 10;
}
/* 主页 D-N 徽章：无日期/已过期隐藏（空态），考试日显示「今天考试」 */
function renderExamBadge() {
  var el = $('exam-badge');
  if (!el) return;
  var ep = save.examPlan || {};
  var days = examDaysLeft();
  if (!examDateOk(ep.date) || days < 0) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  el.textContent = days > 0 ? ('📅 考试 D-' + days) : '📅 今天考试！';
}
/* 记忆报告 · 考试倒计时板块 */
function renderExamReport() {
  var el = $('mr-exam');
  if (!el) return;
  var ep = save.examPlan || {};
  if (!examDateOk(ep.date)) {
    el.innerHTML = '<p class="hint">尚未设置考试日期——设置页「📅 考试倒计时」选日期与目标词书后，这里会给出每日新学排程与完成度。</p>';
    return;
  }
  var d = examDailyNew();
  var days = examDaysLeft();
  var pct = d.totalWords ? Math.round(d.learned / d.totalWords * 100) : 0;
  var chips = [];
  chips.push('📚 目标词书 ' + wordBookName(ep.book || activeBookId()));
  chips.push('🗓 ' + ep.date);
  if (days > 0) chips.push('⏳ 剩余 ' + days + ' 天');
  else if (days === 0) chips.push('🔔 今天考试！');
  else chips.push('✅ 考试已结束');
  chips.push('📖 剩余 ' + d.remain + ' / ' + d.totalWords + ' 词');
  if (days > 0) {
    chips.push('📈 每日新学 ' + d.newN + ' 词');
    chips.push('🧠 今日到期 ' + d.dueN + ' 词');
    chips.push('🎯 今日总量 ' + d.total);
  }
  chips.push('🏁 总完成度 ' + pct + '%');
  el.innerHTML =
    '<div class="mr-exam-chips">' + chips.map(function (c) { return '<span class="chip">' + c + '</span>'; }).join('') + '</div>' +
    '<div class="mr-exam-bar"><i style="width:' + pct + '%"></i></div>' +
    (days > 0 && d.totalWords
      ? '<p class="hint">按剩余天数均摊：每天新学 ' + d.newN + ' 词即可在考前学完本词书（已学 ' + d.learned + ' 词）；到期复习自动并入当日计划。</p>'
      : '');
}

/* ========================= 记忆配对 ========================= */
var match = null;
var matchTimer = null;
function stopMatchTimer() {
  if (matchTimer) { clearInterval(matchTimer); matchTimer = null; }
}

function openMatch() {
  if (!buildEnc()) { showLoadFail(); return; }
  showScreen('scr-match');
  startMatch();
}
function startMatch() {
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  var pool = buildPool(ids);
  if (pool.length < 4) pool = buildPool(['cet4']);
  /* 优先低掌握 / 到期词 */
  var now = Date.now();
  var scored = pool.map(function (x) {
    var m = save.mastery[x.w];
    var s = !m ? -2 : (5 - m.lv) * -1 + (m.due && m.due <= now ? -2 : 0);
    return { x: x, s: s + Math.random() };
  }).sort(function (a, b) { return a.s - b.s; });
  var picks = scored.slice(0, 8).map(function (o) { return o.x; });

  var cards = [];
  picks.forEach(function (p) {
    cards.push({ key: p.w, text: p.w, kind: 'w', open: false, done: false });
    cards.push({ key: p.w, text: p.m, kind: 'm', open: false, done: false });
  });
  cards = shuffle(cards);
  match = { cards: cards, openIdx: [], matched: 0, moves: 0, lock: false, t0: Date.now(), finished: false, total: picks.length };
  /* r15 遗留清零：计时器 1s 才走第一拍——不立即重置的话，续局开头 ~1 秒里
     #match-time 残留上一局的时长（比如上局打了 40 秒，新局先显示「⏱ 40 秒」） */
  $('match-time').textContent = '⏱ 0 秒';
  renderMatch();
  if (matchTimer) { clearInterval(matchTimer); matchTimer = null; }
  matchTimer = setInterval(function () {
    if (!match || match.finished) return;
    $('match-time').textContent = '⏱ ' + Math.floor((Date.now() - match.t0) / 1000) + ' 秒';
  }, 1000);
}
function renderMatch() {
  var grid = $('match-grid');
  /* 整列重建会替换全部卡面 DOM：先记住焦点卡的位置，重建后还回去——否则键盘用户
     每翻一张卡（Enter 或点击）焦点都掉回 BODY，要从第 1 张卡重新 Tab（遗留池 r13） */
  var prevIdx = -1;
  var prev = document.activeElement;
  if (prev && prev.classList && prev.classList.contains('mcard') && grid.contains(prev)) {
    prevIdx = Array.prototype.indexOf.call(grid.children, prev);
  }
  grid.innerHTML = '';
  match.cards.forEach(function (c, i) {
    var d = document.createElement('div');
    d.className = 'mcard' + (c.open ? ' open' : '') + (c.done ? ' done' : '');
    /* 键盘可达：卡面是 div 点击翻牌，补焦点语义（Enter/Space 的翻牌路径在 bindMatchDrag）；
       已配对的卡不可再操作，退出 Tab 序避免空焦点停靠 */
    d.tabIndex = c.done ? -1 : 0;
    d.setAttribute('role', 'button');
    d.setAttribute('aria-label', '第 ' + (i + 1) + ' 张卡，翻牌配对');
    d.innerHTML = '<div class="mcard-inner">' +
      '<div class="mcard-face mcard-back">🎴</div>' +
      '<div class="mcard-face mcard-front' + (c.kind === 'm' ? ' meaning' : '') + '">' + c.text + '</div>' +
      '</div>';
    grid.appendChild(d);
  });
  /* 焦点还原：原卡还在 Tab 序（未配对）就回原位；原卡已配对则顺移到下一张可用卡。
     仅在配对屏处于激活态时执行，避免换屏/重开时抢走别处的焦点 */
  if (prevIdx >= 0 && $('scr-match').classList.contains('active')) {
    var nodes = grid.querySelectorAll('.mcard');
    for (var k = 0; k < nodes.length; k++) {
      var cand = nodes[(prevIdx + k) % nodes.length];
      if (cand.tabIndex >= 0) { try { cand.focus(); } catch (e) {} break; }
    }
  } else if ($('scr-match').classList.contains('active') && document.activeElement === document.body && !match.finished) {
    /* 触屏首发即拖拽配对等场景：重建前焦点本就在 BODY，无「原卡」可还原——
       把锚点落到第一张可用卡，键盘/切换焦点不悬空（r14 焦点管理专项） */
    var nodes2 = grid.querySelectorAll('.mcard');
    for (var k2 = 0; k2 < nodes2.length; k2++) {
      if (nodes2[k2].tabIndex >= 0) { try { nodes2[k2].focus(); } catch (e) {} break; }
    }
  }
  $('match-moves').textContent = '👟 步数 ' + match.moves;
  $('match-pairs').textContent = '🧩 ' + match.matched + '/' + match.total + ' 对';
}
/* 配对成功共享逻辑（点击翻转与拖拽撞击共用；掌握度 seen++ 语义与原版一致） */
function matchPairSuccess(a, b) {
  a.done = b.done = true;
  a.open = b.open = false;
  match.matched++;
  save.mastery[a.key] ? save.mastery[a.key].seen++ : (save.mastery[a.key] = { lv: 0, seen: 1, ok: 0, wrong: 0, last: Date.now(), due: 0, wrongStreak: 0 });
  Sfx.correct(2 + match.matched);
  TTS.speak(a.key, true);
  persist();
  guardPairFocusOnce();
  if (match.matched >= match.total) finishMatch();
}
function onMatchCard(i) {
  if (!match || match.lock || match.finished) return;
  var c = match.cards[i];
  if (c.open || c.done) return;
  c.open = true;
  match.openIdx.push(i);
  if (match.openIdx.length === 2) {
    match.moves++;
    var a = match.cards[match.openIdx[0]], b = match.cards[match.openIdx[1]];
    if (a.key === b.key && a.kind !== b.kind) {
      match.openIdx = [];
      matchPairSuccess(a, b);
    } else {
      match.lock = true;
      Sfx.tone(200, .12, 'sine', 0, .05);
      setTimeout(function () {
        if (!match) return;
        a.open = false; b.open = false;
        match.openIdx = [];
        match.lock = false;
        /* 换屏后旧回调不再触碰隐藏屏 DOM（状态照常清理，防锁死） */
        if ($('scr-match').classList.contains('active')) renderMatch();
      }, 750);
    }
  }
  renderMatch();
}

/* ---------- 记忆配对：拖拽撞击配对（点击翻牌仍可用） ----------
   pointerdown 记牌 → 移动超 8px 视为拖拽（浮起跟手幽灵卡）→
   松手落在另一张卡上：同词异类 = 直接配对成功；否则亮出对方 0.75s 弹回。 */
var matchDrag = null;
function matchDragTargetAt(x, y, self) {
  var nodes = $('match-grid').querySelectorAll('.mcard');
  for (var k = 0; k < nodes.length; k++) {
    var r = nodes[k].getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return k === self ? -1 : k;
  }
  return -1;
}
function tryDragPair(i, t) {
  if (!match || match.finished) return;
  var a = match.cards[i], b = match.cards[t];
  if (!a || !b || a.done || b.done || a === b) return;
  if (a.key === b.key && a.kind !== b.kind) {
    match.moves++;
    matchPairSuccess(a, b);
    var el = $('match-grid').children[t];
    if (el) {
      var r = el.getBoundingClientRect();
      Confetti.burst(14, r.left + r.width / 2, r.top + r.height / 2);
    }
    renderMatch();
  } else {
    match.moves++;
    match.lock = true;
    Sfx.tone(200, .12, 'sine', 0, .05);
    b.open = true;
    renderMatch();
    setTimeout(function () {
      if (!match) return;
      b.open = false;
      /* 目标牌若原本经点击翻开（在 openIdx 里），翻回时同步清掉，避免 openIdx 残留幽灵牌 */
      var oi = match.openIdx.indexOf(t);
      if (oi >= 0) match.openIdx.splice(oi, 1);
      match.lock = false;
      if ($('scr-match').classList.contains('active')) renderMatch();
    }, 750);
  }
}
function bindMatchDrag() {
  var grid = $('match-grid');
  if (!grid) return;
  grid.addEventListener('pointerdown', function (e) {
    if (!match || match.finished || match.lock) return;
    var el = e.target.closest('.mcard');
    if (!el) return;
    var i = Array.prototype.indexOf.call(grid.querySelectorAll('.mcard'), el);
    if (i < 0) return;
    var c = match.cards[i];
    if (c.open || c.done) return;
    matchDrag = { i: i, x0: e.clientX, y0: e.clientY, moved: false, ghost: null, pid: e.pointerId };
    try { el.setPointerCapture(e.pointerId); } catch (err) {}
  });
  grid.addEventListener('pointermove', function (e) {
    var st = matchDrag;
    if (!st || e.pointerId !== st.pid) return;
    if (!st.moved && Math.abs(e.clientX - st.x0) + Math.abs(e.clientY - st.y0) < 8) return;
    if (!st.moved) {
      st.moved = true;
      var src = grid.children[st.i];
      if (src) src.classList.add('drag-src');
      var g = document.createElement('div');
      g.className = 'mcard-ghost' + (match.cards[st.i].kind === 'm' ? ' meaning' : '');
      g.textContent = match.cards[st.i].text;
      document.body.appendChild(g);
      st.ghost = g;
    }
    if (st.ghost) {
      st.ghost.style.left = (e.clientX - 42) + 'px';
      st.ghost.style.top = (e.clientY - 32) + 'px';
    }
    var t = matchDragTargetAt(e.clientX, e.clientY, st.i);
    for (var k = 0; k < grid.children.length; k++) {
      grid.children[k].classList.toggle('drop-hint', k === t);
    }
  });
  grid.addEventListener('pointerup', function (e) { matchDragFinish(e, false); });
  grid.addEventListener('pointercancel', function (e) { matchDragFinish(e, true); });
  /* 键盘等效路径：焦点在卡片上时 Enter/Space = 点击翻牌（pointer 系事件不响应键盘） */
  grid.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var el = e.target.closest ? e.target.closest('.mcard') : null;
    if (!el) return;
    e.preventDefault();
    var i = Array.prototype.indexOf.call(grid.querySelectorAll('.mcard'), el);
    if (i >= 0) onMatchCard(i);
  });
}
function matchDragFinish(e, cancelled) {
  var st = matchDrag;
  if (!st || e.pointerId !== st.pid) return;
  matchDrag = null;
  var grid = $('match-grid');
  for (var k = 0; k < grid.children.length; k++) {
    grid.children[k].classList.remove('drop-hint', 'drag-src');
  }
  if (st.ghost) st.ghost.remove();
  if (cancelled || !st.moved) {
    if (!cancelled) onMatchCard(st.i);   /* 没怎么动 = 点击翻牌 */
    return;
  }
  var t = matchDragTargetAt(e.clientX, e.clientY, st.i);
  if (t >= 0) tryDragPair(st.i, t);
}
/* 拖拽兜底清理：息屏/切后台时部分浏览器不派发 pointerup/pointercancel，
   ghost 节点（position:fixed）会永久挂在 body 上随长玩累积 */
function matchDragAbort() {
  if (!matchDrag) return;
  var st = matchDrag;
  matchDrag = null;
  if (st.ghost) { try { st.ghost.remove(); } catch (e) {} }
  var grid = $('match-grid');
  if (grid) {
    for (var k = 0; k < grid.children.length; k++) grid.children[k].classList.remove('drop-hint', 'drag-src');
  }
}
document.addEventListener('visibilitychange', function () { if (document.hidden) matchDragAbort(); });
window.addEventListener('pagehide', matchDragAbort);
/* 配对成功后的焦点保卫（r14 遗留池·触屏特有）：
   触屏上事件序是 pointerup → 兼容 mousedown——pointerup 里配对成功并 renderMatch
   重建卡面后，浏览器补发的兼容 mousedown 落在重建 DOM 之外（.done 卡带
   pointer-events:none 被命中测试穿透，落到 #match-grid），其「把焦点移向目标」的
   默认行为会把 renderMatch 刚恢复回可用卡上的焦点抹到 BODY——混合设备
   （触屏+键盘）的键盘锚点就此丢失。桌面鼠标路径 mousedown 先于 pointerup 发生，
   该补发 mousedown 不存在；守卫只拦「配对成功后紧跟的那一次 mousedown」，
   下一次交互的 pointerdown 即解除，不改变任何既有行为。 */
var pairFocusGuard = false;
function guardPairFocusOnce() {
  var grid = $('match-grid');
  if (!grid || pairFocusGuard) return;
  pairFocusGuard = true;
  var eat = function (e) { e.preventDefault(); disarm(); };
  var disarm = function () {
    if (!pairFocusGuard) return;
    pairFocusGuard = false;
    grid.removeEventListener('mousedown', eat, true);
    grid.removeEventListener('pointerdown', disarm, true);
  };
  grid.addEventListener('mousedown', eat, true);
  grid.addEventListener('pointerdown', disarm, true);
}
function finishMatch() {
  match.finished = true;
  stopMatchTimer();
  var secs = Math.floor((Date.now() - match.t0) / 1000);
  var coins = match.total * 3 + Math.max(0, 80 - secs);
  save.coins += coins;
  checkAch();
  persist();
  Sfx.levelup();
  Confetti.burst(80);
  toast('🃏 配对完成！' + match.moves + ' 步 / ' + secs + ' 秒，奖励 🪙' + coins);
  $('match-time').textContent = '⏱ ' + secs + ' 秒';
  /* 收官焦点锚点：全部卡已 done（tabIndex=-1），renderMatch 无卡可还原焦点——
     显式交给面板内主行动按钮「再来一局」，触屏（守卫拦下补发 mousedown）与桌面
     都落在可交互元素上，Enter 直接续局（r14 焦点管理专项） */
  try { $('btn-match-restart').focus({ preventScroll: true }); } catch (e) { try { $('btn-match-restart').focus(); } catch (e2) {} }
}

/* ========================= 词根合成实验室 =========================
   用「词汇密码」的拆解数据出题，10 题一轮，两种题型随机混合：
   🔍 拆解题：给出单词+释义，选出它真正的词根（只练拆解，不写学习进度）
   ⚗️ 合成题：给出前缀+词根(+后缀)零件，选出由这些零件组成的单词——
      本质是一次「看拆解认词」的复习，按作答结果写入 SRS（updateMastery）。
   答对得金币与 EXP，连对有加成，10 题全对另有全对大奖。 */
var lab = null;
var LAB_TOTAL = 10;
var labPoolMemo = null;
function labPool() {   /* 有拆解结果、有释义的内置词 */
  if (labPoolMemo) return labPoolMemo;
  labPoolMemo = [];
  ALL_WORDS.forEach(function (it) {
    var m = MEANING_OF[it.w];
    if (!m) return;
    var p = parseCode(it.w);
    if (p && p.roots.length && p.roots.length <= 2) labPoolMemo.push({ w: it.w, m: m, p: p });
  });
  return labPoolMemo;
}
function labRootMean(root) {
  return codeRootMean(root);
}
function labQuestion() {
  var pool = labPool();
  var it = pool[Math.floor(Math.random() * pool.length)];
  var root = it.p.roots[0];
  var q = { w: it.w, m: it.m, p: it.p, root: root, rootMean: labRootMean(root), locked: false };
  if (Math.random() < 0.5) {
    q.kind = 'split';
    var opts = [{ t: root, mean: q.rootMean, ok: true }];
    var guard = 0;
    var rootPool = codeDict().roots;   /* r20：扩容词根并入拆解挑战干扰项池 */
    while (opts.length < 4 && guard++ < 300) {
      var r2 = rnd(rootPool);
      if (r2[0] === root || opts.some(function (o) { return o.t === r2[0]; })) continue;
      opts.push({ t: r2[0], mean: r2[1], ok: false });
    }
    shuffle(opts);
    q.options = opts;
  } else {
    q.kind = 'merge';
    var opts2 = [{ w: it.w, ok: true }];
    var guard2 = 0;
    while (opts2.length < 4 && guard2++ < 400) {
      var w2 = pool[Math.floor(Math.random() * pool.length)];
      if (w2.w === it.w || opts2.some(function (o) { return o.w === w2.w; })) continue;
      /* 干扰项不能含正确答案的词根，否则「零件组成」无从排除 */
      var clash = w2.p.roots.some(function (r) { return it.p.roots.indexOf(r) >= 0; });
      if (clash) continue;
      opts2.push({ w: w2.w, ok: false });
    }
    shuffle(opts2);
    q.options = opts2;
  }
  for (var i = 0; i < q.options.length; i++) { if (q.options[i].ok) q.answer = i; }
  return q;
}
function openLab() {
  if (!buildEnc()) { showLoadFail(); return; }
  showScreen('scr-lab');
  $('lab-play').hidden = true;
  $('lab-done').hidden = true;
  $('lab-intro').hidden = false;
  $('btn-lab-start').hidden = false;
}
function startLab() {
  lab = { round: 0, ok: 0, streak: 0, maxStreak: 0, score: 0, coins: 0, q: null, locked: false };
  $('lab-intro').hidden = true;
  $('lab-done').hidden = true;
  $('lab-play').hidden = false;
  $('btn-lab-start').hidden = true;
  labNext();
}
function labNext() {
  if (!lab) return;
  if (lab.round >= LAB_TOTAL) { labFinish(); return; }
  lab.q = labQuestion();
  lab.locked = false;
  var q = lab.q;
  $('lab-round').textContent = '🧪 第 ' + (lab.round + 1) + '/' + LAB_TOTAL + ' 题';
  $('lab-streak').textContent = '🔥 连对 ' + lab.streak;
  $('lab-ok').textContent = '✅ 答对 ' + lab.ok;
  $('lab-score').textContent = lab.score + ' 分';
  $('lab-feedback').hidden = true;
  $('btn-lab-next').hidden = true;
  $('lab-opts').innerHTML = '';
  $('lab-opts').className = 'q-options lab-opts';
  $('lab-kind').textContent = q.kind === 'split' ? '🔍 拆解挑战：这个词里藏着哪个词根？' : '⚗️ 合成挑战：哪位单词由这些零件组成？';
  if (q.kind === 'split') {
    $('lab-word').hidden = false;
    $('lab-word').textContent = q.w;
    $('lab-mean').hidden = false;
    $('lab-mean').textContent = q.m;
    $('lab-pieces').hidden = true;
  } else {
    $('lab-word').hidden = true;   /* 合成题：单词就是答案，不能先亮出来 */
    $('lab-word').textContent = '';
    $('lab-mean').hidden = true;
    $('lab-mean').textContent = '';
    $('lab-pieces').hidden = false;
    $('lab-pieces').textContent = '🧩 ' + q.p.text;
  }
  q.options.forEach(function (opt, i) {
    var b = document.createElement('button');
    b.className = 'q-opt';
    b.dataset.i = String(i);
    b.innerHTML = '<i class="key-num">' + (i + 1) + '</i>' + (q.kind === 'split' ? opt.t + ' · ' + opt.mean : opt.w);
    $('lab-opts').appendChild(b);
  });
}
function labAnswer(i) {
  if (!lab || lab.locked || !lab.q) return;
  lab.locked = true;
  var q = lab.q;
  var ok = i === q.answer;
  save.stats.labN = (save.stats.labN || 0) + 1;
  var btns = $('lab-opts').children;
  var fb = '';
  if (ok) {
    lab.ok++;
    lab.streak++;
    lab.maxStreak = Math.max(lab.maxStreak, lab.streak);
    save.stats.labOk = (save.stats.labOk || 0) + 1;
    var gain = 3 + (lab.streak % 5 === 0 ? 5 : 0);   /* 连对每满 5 额外 +5🪙 */
    save.coins += gain;
    lab.coins += gain;
    lab.score += 10 + lab.streak * 2;
    addXp(2);
    bumpTask('lab_ok');
    btns[q.answer].classList.add('correct');
    Sfx.correct(lab.streak);
    Sfx.coin();
    fb = '✅ 拆对了！<b>' + q.w + '</b> = ' + q.p.text + '<br>' + q.m + '　🪙+' + gain;
    if (q.kind === 'merge') updateMastery(q.w, true, false);   /* 合成题：认出了这个词，写入 SRS */
  } else {
    lab.streak = 0;
    btns[i].classList.add('wrong');
    btns[q.answer].classList.add('correct');
    Sfx.wrong();
    fb = '❌ 正确答案是 <b>' + (q.kind === 'split' ? q.root + '（' + q.rootMean + '）' : q.w) + '</b><br><b>' + q.w + '</b> = ' + q.p.text + '<br>' + q.m;
    if (q.kind === 'merge') updateMastery(q.w, false, false);
  }
  if (typeof TTS !== 'undefined') TTS.speak(q.w, false);   /* 揭底时读一遍，听音强化 */
  $('lab-streak').textContent = '🔥 连对 ' + lab.streak;
  $('lab-ok').textContent = '✅ 答对 ' + lab.ok;
  $('lab-score').textContent = lab.score + ' 分';
  $('lab-feedback').innerHTML = fb;
  $('lab-feedback').hidden = false;
  $('btn-lab-next').hidden = false;
  $('btn-lab-next').textContent = lab.round + 1 >= LAB_TOTAL ? '🏁 查看成绩' : '➡️ 下一题';
  persist();
  checkAch();
}
function labFinish() {
  var perfect = lab.ok >= LAB_TOTAL;
  var bonus = 0;
  if (perfect) {
    bonus = 20;
    save.coins += bonus;
    lab.coins += bonus;
    lab.score += 50;
    Confetti.burst(80);
    Sfx.levelup();
  }
  $('lab-play').hidden = true;
  $('lab-done').hidden = false;
  $('lab-done-text').innerHTML = '本轮 ' + lab.ok + '/' + LAB_TOTAL + ' 题答对 · 最高连对 ' + lab.maxStreak +
    '<br>获得 🪙' + lab.coins + (perfect ? '　🏆 全对大奖 🪙' + bonus + ' +50 分！' : '') +
    '<br><span class="hint">合成题的作答已写入学习进度（间隔重复照常调度）</span>';
  persist();
}
function labNextOrFinish() {
  if (!lab) return;
  lab.round++;
  labNext();
}

/* ========================= 搭配挑战（r21 高频短语搭配包） =========================
   10 题一轮：高频搭配挖空（介词 / 名词）四选一。头词（词典锚定词）的作答统一
   走 updateMastery → 掌握度 + 间隔重复照常调度；答错另记入错题本。
   collocations.js 未加载（部署漏传/离线半更新）时入口隐藏、模式安全降级。 */
var coll = null;
var COLL_TOTAL = 10;
var collPoolMemo = null;
function collPool() {
  if (typeof COLLOCATIONS === 'undefined' || !COLLOCATIONS || !COLLOCATIONS.length) return [];
  if (!collPoolMemo) {
    collPoolMemo = COLLOCATIONS.filter(function (c) {
      return c && c.length === 6 && (c[1] === 'p' || c[1] === 'n') &&
        typeof c[2] === 'string' && c[2].indexOf('____') >= 0 &&
        typeof c[3] === 'string' && meaningOfAny(c[0]);
    });
  }
  return collPoolMemo;
}
function collBuildQ(item) {
  var opts = shuffle([item[3]].concat(String(item[4]).split('|'))).slice(0, 4);
  return { item: item, opts: opts, answer: opts.indexOf(item[3]) };
}
function openColl() {
  if (!buildEnc()) { showLoadFail(); return; }
  if (!collPool().length) { toast('搭配词包未就绪（collocations.js 未加载）'); return; }
  showScreen('scr-coll');
  startColl();
}
function startColl() {
  var pool = shuffle(collPool()).slice(0, COLL_TOTAL);
  coll = { qs: pool.map(collBuildQ), idx: 0, ok: 0, coins: 0, locked: false };
  $('coll-intro').hidden = true;
  $('coll-play').hidden = false;
  $('coll-done').hidden = true;
  renderCollQ();
}
function renderCollQ() {
  var q = coll.qs[coll.idx];
  coll.locked = false;
  $('coll-round').textContent = '🔗 第 ' + (coll.idx + 1) + '/' + COLL_TOTAL + ' 题';
  $('coll-ok').textContent = '✅ 答对 ' + coll.ok;
  $('coll-kind').textContent = q.item[1] === 'p' ? '🧩 介词搭配' : '🧩 名词搭配';
  $('coll-sent').innerHTML = q.item[2].replace('____', '<b class="coll-blank">____</b>');
  /* 提示只给头词与释义——整句中文翻译留到揭晓时展示，防名词答案提前泄露 */
  $('coll-hint').textContent = '🔍 关键词：' + q.item[0] + '　' + meaningOfAny(q.item[0]);
  var opts = $('coll-opts');
  opts.innerHTML = '';
  q.opts.forEach(function (opt, i) {
    var b = document.createElement('button');
    b.className = 'q-opt';
    b.dataset.i = String(i);
    b.innerHTML = '<i class="key-num">' + (i + 1) + '</i>' + opt;
    opts.appendChild(b);
  });
  $('coll-feedback').hidden = true;
  $('coll-feedback').innerHTML = '';
  $('btn-coll-next').hidden = true;
}
function collAnswer(i) {
  if (!coll || coll.locked || !coll.qs[coll.idx]) return;
  coll.locked = true;
  var q = coll.qs[coll.idx];
  var ok = i === q.answer;
  var full = q.item[2].replace('____', '<b class="coll-ans">' + q.item[3] + '</b>');
  var btns = $('coll-opts').children;
  var fb = '';
  if (ok) {
    coll.ok++;
    var gain = 3;
    save.coins += gain;
    coll.coins += gain;
    addXp(2);
    btns[q.answer].classList.add('correct');
    Sfx.correct(coll.ok);
    Sfx.coin();
    fb = '✅ 答对了！' + full + '<br>🪙+' + gain;
    updateMastery(q.item[0], true, false);
  } else {
    btns[i].classList.add('wrong');
    btns[q.answer].classList.add('correct');
    Sfx.wrong();
    /* 答错入错题本（错次累计）并可入 SRS（updateMastery → srsReview 降档即时到期） */
    var wb = save.wrongBook[q.item[0]] || (save.wrongBook[q.item[0]] = { n: 0, t: 0 });
    wb.n++;
    wb.t = Date.now();
    fb = '❌ 正确答案：<b>' + q.item[3] + '</b>　' + full + '<br>' + q.item[5] +
      '<br><span class="hint">已按「' + q.item[0] + '」记入错题本与间隔重复</span>';
    updateMastery(q.item[0], false, false);
  }
  if (typeof TTS !== 'undefined') TTS.speak(q.item[0], false);
  $('coll-ok').textContent = '✅ 答对 ' + coll.ok;
  $('coll-feedback').innerHTML = fb;
  $('coll-feedback').hidden = false;
  $('btn-coll-next').hidden = false;
  $('btn-coll-next').textContent = coll.idx + 1 >= coll.qs.length ? '🏁 查看成绩' : '➡️ 下一题';
  persist();
  checkAch();
}
function collNextOrFinish() {
  if (!coll) return;
  coll.idx++;
  if (coll.idx >= coll.qs.length) { collFinish(); return; }
  renderCollQ();
}
function collFinish() {
  var perfect = coll.ok >= coll.qs.length;
  var bonus = 0;
  if (perfect) {
    bonus = 20;
    save.coins += bonus;
    coll.coins += bonus;
    Confetti.burst(80);
    Sfx.levelup();
  }
  $('coll-play').hidden = true;
  $('coll-done').hidden = false;
  $('coll-done-text').innerHTML = '本轮 ' + coll.ok + '/' + coll.qs.length + ' 题答对 · 获得 🪙' + coll.coins +
    (perfect ? '　🏆 全对大奖 🪙' + bonus + '！' : '') +
    '<br><span class="hint">搭配挑战的作答按头词写入掌握度与间隔重复；答错的词已进错题本，可在「📕 错题本」发起强化训练。</span>';
  bumpTask('review_done');
  persist();
  checkAch();
}
function collExit() {
  coll = null;
  showScreen('scr-home');
  refreshHome();
}

/* ========================= 学习统计图表（Canvas） ========================= */
function drawStats() {
  var cv = $('stats-canvas');
  if (!cv) return;
  var dpr = window.devicePixelRatio || 1;
  var W = cv.clientWidth || 500, H = 260;
  cv.width = W * dpr; cv.height = H * dpr;
  var c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  c.font = '10px sans-serif';

  /* 顶：12 周学习热力图 */
  c.fillStyle = 'rgba(255,255,255,.5)';
  c.fillText('学习热力图（近 12 周）', 10, 12);
  var cell = Math.min(12, Math.floor((W - 80) / 12) - 2);
  var gap = 2;
  var levels = ['rgba(255,255,255,.08)', 'rgba(124,92,255,.35)', 'rgba(124,92,255,.6)', '#7c5cff', '#a48bff'];
  for (var wk = 0; wk < 12; wk++) {
    for (var dw = 0; dw < 7; dw++) {
      var offsetDays = (11 - wk) * 7 + (6 - dw);
      var day = new Date(Date.now() - offsetDays * 864e5);
      var a = (save.dailyLog[dateKey(day)] || { a: 0 }).a;
      var li = a === 0 ? 0 : (a < 6 ? 1 : (a < 16 ? 2 : (a < 31 ? 3 : 4)));
      c.fillStyle = levels[li];
      c.fillRect(10 + wk * (cell + gap), 20 + dw * (cell + gap), cell, cell);
      if (offsetDays === 0) {
        c.strokeStyle = '#3ddc84';
        c.lineWidth = 1.5;
        c.strokeRect(9.5 + wk * (cell + gap), 19.5 + dw * (cell + gap), cell + 1, cell + 1);
      }
    }
  }
  var lx = 10 + 12 * (cell + gap) + 4;
  ['少', '', '', '', '多'].forEach(function (t, li) {
    c.fillStyle = levels[li];
    c.fillRect(lx, 22 + li * (cell + gap), cell * 0.7, cell * 0.7);
    if (t) { c.fillStyle = 'rgba(255,255,255,.45)'; c.fillText(t, lx + cell * 0.7 + 3, 22 + li * (cell + gap) + cell * 0.65); }
  });

  /* 下左：近 7 天答题柱状图 */
  var yTop = 130;
  var days = [], maxA = 1;
  for (var i = 6; i >= 0; i--) {
    var d = new Date(Date.now() - i * 864e5);
    var lg = save.dailyLog[dateKey(d)] || { a: 0, c: 0 };
    days.push({ d: d, lg: lg });
    maxA = Math.max(maxA, lg.a);
  }
  var bw = Math.max(6, Math.floor(W * 0.5 / 7) - 5), gap2 = 5, x0 = 10;
  c.fillStyle = 'rgba(255,255,255,.5)';
  c.fillText('近 7 天答题', x0, yTop);
  days.forEach(function (day, idx) {
    var h = day.lg.a ? Math.max(3, day.lg.a / maxA * 76) : 2;
    var x = x0 + idx * (bw + gap2);
    c.fillStyle = idx === 6 ? '#3ddc84' : (day.lg.a ? '#7c5cff' : 'rgba(255,255,255,.12)');
    c.fillRect(x, yTop + 88 - h, bw, h);
    var wd = '日一二三四五六'[day.d.getDay()];
    c.fillStyle = idx === 6 ? '#3ddc84' : 'rgba(255,255,255,.4)';
    c.fillText(wd, x - 1, yTop + 102);
    if (day.lg.a) {
      c.fillStyle = 'rgba(255,255,255,.7)';
      c.fillText(day.lg.a, x - 3, yTop + 88 - h - 3);
    }
  });

  /* 下右：掌握度分布环形图 */
  var buckets = [0, 0, 0];
  ALL_WORDS.forEach(function (it) {
    var m = save.mastery[it.w];
    if (!m || m.seen === 0) buckets[0]++;
    else if (m.lv >= 5) buckets[2]++;
    else buckets[1]++;
  });
  var cx = W - 62, cy = yTop + 52, r = 34;
  var colors = ['rgba(255,255,255,.15)', '#7c5cff', '#ffd166'];
  var total = buckets[0] + buckets[1] + buckets[2];
  var ang = -Math.PI / 2;
  buckets.forEach(function (n, bi) {
    if (!n) return;
    var a2 = ang + n / total * Math.PI * 2;
    c.beginPath();
    c.moveTo(cx, cy);
    c.arc(cx, cy, r, ang, a2);
    c.closePath();
    c.fillStyle = colors[bi];
    c.fill();
    ang = a2;
  });
  c.beginPath();
  c.arc(cx, cy, 20, 0, Math.PI * 2);
  c.fillStyle = '#1c1650';
  c.fill();
  c.fillStyle = '#ffd166';
  c.font = 'bold 13px sans-serif';
  c.textAlign = 'center';
  c.fillText(buckets[2], cx, cy + 1);
  c.fillStyle = 'rgba(255,255,255,.55)';
  c.font = '9px sans-serif';
  c.fillText('已掌握', cx, cy + 12);
  c.textAlign = 'left';
  var legend = [['未学习', colors[0]], ['学习中', colors[1]], ['已掌握', colors[2]]];
  legend.forEach(function (l, li) {
    c.fillStyle = l[1];
    c.fillRect(W - 118, yTop + 96 + li * 7 - 46 + li * 7, 8, 8);
    c.fillStyle = 'rgba(255,255,255,.55)';
    c.fillText(l[0] + ' ' + buckets[li], W - 106, yTop + 96 - 40 + li * 14);
  });
  c.fillStyle = 'rgba(255,255,255,.5)';
  c.fillText('掌握度分布', W - 118, yTop);
}

/* ========================= 连击爆发 ========================= */
function comboBurst() {
  var bonus = Math.round((10 + run.combo) * coinMult());
  save.coins += bonus;
  run.coinsEarned += bonus;
  if (run.mode === 'adventure' || run.mode === 'endless' || run.mode === 'expedition') addPressure(-8);
  Sfx.levelup();
  fx('⚡ 勇者爆发！+' + bonus + '🪙 生命+2', 'good', 50, 16);
  /* 连击里程碑（5/10/15…）fx 显示所连单词串（r17）：词汇-成功关联强化——
     streak 太长时展示最近的 5 个，前面以 … 截断 */
  var cw = run.comboWords || [];
  if (cw.length) {
    var chain = cw.slice(-5).join(' · ');
    if (cw.length > 5) chain = '… ' + chain;
    fx('🔗 ' + run.combo + ' 连击：' + chain, 'combo-chain', 50, 10);
  }
  /* 全屏金色冲击波从战场中心扩散 */
  var d = document.createElement('div');
  d.className = 'fx-ring gold center-burst';
  $('fx-layer').appendChild(d);
  setTimeout(function () { d.remove(); }, 560);
  var bf = document.querySelector('.battlefield');
  if (bf) {
    bf.classList.remove('flash');
    void bf.offsetWidth;
    bf.classList.add('flash');
    setTimeout(function () { bf.classList.remove('flash'); }, 550);
  }
}

/* ========================= 掌握度 & 打卡 ========================= */
function getM(w) {
  return save.mastery[w] || (save.mastery[w] = { lv: 0, seen: 0, ok: 0, wrong: 0, last: 0, due: 0, wrongStreak: 0 });
}
function updateMastery(w, ok, retried) {
  var m = getM(w);
  m.seen++; m.last = Date.now();
  if (m.ease === undefined) m.ease = 2.0;
  if (ok) {
    m.ok++; m.lv = Math.min(5, m.lv + 1);
    /* 一次答对 → 间隔系数变长；重考后才答对 → 不加长 */
    if (!retried) m.ease = Math.min(2.8, m.ease + 0.05);
    m.due = Date.now() + IV_MIN[m.lv] * 60000 * m.ease;
    m.wrongStreak = 0;
  } else {
    m.wrong++; m.lv = Math.max(0, m.lv - 1);
    m.ease = Math.max(1.2, m.ease - 0.25);
    m.due = Date.now();
    m.wrongStreak = (m.wrongStreak || 0) + 1;
  }
  /* 间隔重复排程（r17）：生词/错题按记忆档位排程——所有模式的作答统一走这里，
     与掌握度共用同一条判定链，进度完全互通 */
  srsReview(w, ok);
}
function bumpToday() {
  var st = save.streak;
  var today = new Date().toDateString();
  if (st.last !== today) {
    var yest = new Date(Date.now() - 864e5).toDateString();
    st.count = (st.last === yest) ? st.count + 1 : 1;
    st.last = today; st.todayCount = 0;
  }
  st.todayCount++;
}

/* ========================= 间隔重复排程（SM-2 lite 简化，r17 新增维度） =========================
   单词可记忆性的首位杠杆：生词/错题按记忆档位 新词→1天→3天→7天→成熟 排程。
   · srsReview(w, ok)：作答写档的唯一入口（updateMastery 统一调用，全模式互通）——
     答对晋升一档并按日阶梯排下次到期；答错降档且立即到期（今日重学）。
   · srsDueList()/srsCountToday()：主页「今日待复习」入口与复习会话词队列。
     「今日」边界 = 今天 23:59:59.999（明天才到期的词不进今天的仪式）。
   · 落盘：与 persist() 防抖合并，每答一题最多一次 stringify。 */
var SRS_SESSION_MAX = 20;   /* 单次复习会话词量上限（最逾期的优先） */
var SRS_TIERS = ['新词', '1 天', '3 天', '7 天', '成熟'];
function srsTierName(st) {
  return SRS_TIERS[Math.max(0, Math.min(SRS_STAGE_MAX, st | 0))];
}
function srsGet(w) {
  if (!save.srs || typeof save.srs !== 'object') save.srs = {};   /* 旧档/直改档保险 */
  return save.srs[w] || (save.srs[w] = { st: 0, due: 0, ok: 0, wrong: 0, t: 0 });
}
function srsReview(w, ok) {
  /* r20 调度算法分流：设置页『调度算法』= fsrs 时走 FSRS 简化版，默认 SM-2 lite */
  if (save.settings && save.settings.scheduler === 'fsrs') { fsrsReview(w, ok); return; }
  var e = srsGet(w);
  var pre = e.st | 0;
  if (ok) {
    /* 答对晋升：新词→1天→3天→7天→成熟；成熟档答对维持成熟（SM-2 lite 固定 30 天回归） */
    e.st = Math.min(SRS_STAGE_MAX, pre + 1);
    e.ok = (e.ok || 0) + 1;
    e.due = Date.now() + SRS_INTERVAL_DAYS[Math.min(pre, SRS_STAGE_MAX - 1)] * 864e5;
  } else {
    /* 答错降档：退一档（新词维持新词），并立即到期——错题当天进复习队列 */
    e.st = Math.max(0, pre - 1);
    e.wrong = (e.wrong || 0) + 1;
    e.due = Date.now();
  }
  e.t = Date.now();
  persist();
}

/* ========================= FSRS 简化版调度（r20 记忆科学二期，可选算法） =========================
   双参数建模：D 难度（1-10，越大越难）+ S 稳定性（天，可提取性随时间衰减、S 越大忘得越慢）。
   · 到期：due = now + S 天（S 即当前记忆痕迹的预期寿命）；
   · 答对：S 按难度拉长——S' = S × (1.15 + 0.05×(10−D))（越简单涨越快），封顶 365 天；
     D 微降 0.5（答对说明比预估容易）；st 档位 +1（显示语义与 SM-2 一致）。
   · 答错：D 上调 +1.5，S 重置为再学习稳定性（0.5~3 天，越难越短）；due=now 今日重学；
     st 档位 −1（与 SM-2 同款降档）。
   · 老档平滑迁移：首次切到 FSRS 后逐词「懒派生」——从 st/due 推出 D（档位越高越容易）
     与 S（剩余到期天数；全新生词给初始 D=6 / S=1.2 天），不一次性重写全库；
   · 切回 SM-2：st/due/ok/wrong/t 原样保留继续用，d/s 字段留存（sanitize 白名单放行），
     再次切 FSRS 时从既有 d/s 续跑、不重派生——双向切换零丢失。 */
var FSRS_S_MAX = 365;
function fsrsRound1(x) { return Math.round(x * 10) / 10; }
function fsrsMult(d) { return 1.15 + 0.05 * (10 - d); }
function fsrsDerive(e) {
  var st = Math.max(0, Math.min(SRS_STAGE_MAX, e.st | 0));
  if (!e.ok && !e.wrong && !(e.due > 0)) {
    e.d = 6;                                   /* 全新生词：初始难度 */
    e.s = 1.2;                                 /* 全新生词：初始稳定性（天） */
  } else {
    e.d = Math.max(1, Math.min(10, 7 - st));   /* 档位越高越容易 */
    e.s = (e.due > Date.now()) ? Math.max(0.5, fsrsRound1((e.due - Date.now()) / 864e5)) : 0.5;
  }
}
function fsrsReview(w, ok) {
  var e = srsGet(w);
  var pre = e.st | 0;
  if (e.d === undefined || e.s === undefined) fsrsDerive(e);   /* 首次 FSRS 作答：从 st/due 懒派生 */
  e.t = Date.now();
  if (ok) {
    e.ok = (e.ok || 0) + 1;
    e.s = Math.min(FSRS_S_MAX, fsrsRound1(e.s * fsrsMult(e.d)));   /* 答对按难度拉长稳定性 */
    e.d = Math.max(1, fsrsRound1(e.d - 0.5));                       /* 答对：难度微降 */
    e.st = Math.min(SRS_STAGE_MAX, pre + 1);
    e.due = Date.now() + Math.max(1, Math.round(e.s * 864e5));      /* 可提取性随 S 衰减 → 到期 */
  } else {
    e.wrong = (e.wrong || 0) + 1;
    e.d = Math.min(10, fsrsRound1(e.d + 1.5));                      /* 答错：难度上调 */
    e.s = fsrsRound1(Math.max(0.5, Math.min(3, 0.5 + (10 - e.d) * 0.15)));  /* S 重置为再学习稳定性 */
    e.st = Math.max(0, pre - 1);
    e.due = Date.now();
  }
  persist();
}
function srsEndOfToday() {
  var d = new Date();
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}
/* 今日待复习队列：due ≤ 今天结束 的词按最逾期优先排序，单次会话截取前 SRS_SESSION_MAX 个。
   释义经 meaningOfAny 取值——自定义词库的词（不在 MEANING_OF）也能进队列 */
function srsDueList() {
  var bound = srsEndOfToday(), out = [];
  var srsMap = save.srs || {};
  for (var w in srsMap) {
    if (!ownKey(srsMap, w)) continue;
    var e = srsMap[w];
    if (!e || typeof e !== 'object') continue;
    var mm = meaningOfAny(w);
    /* 注意不能写 (e.due | 0)：时间戳 > 2^31，按位或会溢出成负数把全部到期词滤掉 */
    if (e.due > 0 && e.due <= bound && mm) out.push({ w: w, m: mm, st: e.st | 0, due: e.due });
  }
  out.sort(function (a, b) { return a.due - b.due || (a.w < b.w ? -1 : 1); });
  return out;
}
function srsCountToday() {
  return srsDueList().length;
}
/* 发起今日复习：无到期词时明确空态文案（返回 false，不空开一局） */
function startSrsReview() {
  var queue = srsDueList();
  if (!queue.length) {
    toast('☀️ 今天没有到期待复习的单词——档位排程都在正轨上，去学几个新词吧！');
    return false;
  }
  var n = Math.min(queue.length, SRS_SESSION_MAX);
  var extra = queue.length > n ? '（今日到期 ' + queue.length + ' 词，本次先复习最逾期的 ' + n + ' 词）' : '';
  startRun('srs', (save.lastLists || ['cet4']).filter(function (id) { return !!listById(id); }), 'normal',
    queue.slice(0, n).map(function (x) { return { w: x.w, m: x.m }; }), null, extra);
  return true;
}

/* ========================= 词池 ========================= */
/* r21：allLists = 自定义词书（已导入时）+ 内置词表 + 我的词库（自定义小词库）。
   listById('custom') 因此在 startSrsReview/startPlan/记忆配对等所有默认词表路径可用 */
function allLists() {
  var cb = customBookList();
  var base = WORD_LISTS.concat(save.customLists);
  return cb ? [cb].concat(base) : base;
}
function listById(id) {
  var found = null;
  allLists().some(function (l) { if (l.id === id) { found = l; return true; } });
  return found;
}
function buildPool(listIds) {
  var pool = [];
  listIds.forEach(function (id) {
    var l = listById(id);
    if (l) l.words.forEach(function (p) { pool.push({ w: p[0], m: p[1] }); });
  });
  return pool;
}

/* ========================= 单元制（像背单词书一样按单元推进新词） ========================= */
var UNIT_SIZE = 20;
function unitWords(listId, idx) {
  var l = listById(listId);
  if (!l) return [];
  var arr = l.words.slice(idx * UNIT_SIZE, (idx + 1) * UNIT_SIZE);
  return arr.map(function (p) { return { w: p[0], m: p[1] }; });
}
function unitCount(listId) {
  var l = listById(listId);
  return l ? Math.ceil(l.words.length / UNIT_SIZE) : 0;
}
function unitLearned(listId, idx) {
  return unitWords(listId, idx).filter(function (x) {
    var m = save.mastery[x.w];
    return m && m.seen > 0;
  }).length;
}
/* 当前本局生效的单元上下文（startRun 时解析） */
var setupUnit = { listId: '', mode: 'none', idx: 0 };

function resolveUnitCtx(ids) {
  var primary = null;
  ids.some(function (id) { if (WORD_LISTS.some(function (l) { return l.id === id; })) { primary = id; return true; } });
  if (!primary || save.unitMode === 'none') return { listId: '', mode: 'none', idx: 0, words: [] };
  var idx = save.unitMode === 'auto' ? (save.unit[primary] || 0) : (parseInt(save.unitMode, 10) - 1);
  idx = Math.max(0, Math.min(idx, unitCount(primary) - 1));
  return { listId: primary, mode: save.unitMode, idx: idx, words: unitWords(primary, idx) };
}
/* 单元全部见过 → 自动解锁下一单元 */
function checkUnitAdvance() {
  if (!run || !run.unitCtx || run.unitCtx.mode !== 'auto' || !run.unitCtx.listId) return;
  var listId = run.unitCtx.listId;
  var idx = save.unit[listId] || 0;
  if (idx >= unitCount(listId) - 1) return;
  var words = unitWords(listId, idx);
  var allSeen = words.every(function (x) { var m = save.mastery[x.w]; return m && m.seen > 0; });
  if (allSeen) {
    save.unit[listId] = idx + 1;
    run.unitCtx.idx = idx + 1;
    run.unitCtx.words = unitWords(listId, idx + 1);
    run.unitSet = {};
    run.unitCtx.words.forEach(function (x) { run.unitSet[x.w] = 1; });
    persist();
    toast('📔 Unit ' + (idx + 1) + ' 全部学过！自动进入 Unit ' + (idx + 2));
    Confetti.burst(36);
  }
}
function buildReviewPool(listIds) {
  var all = buildPool(listIds);
  var seen = all.filter(function (x) { var m = save.mastery[x.w]; return m && m.seen > 0 && m.lv < 5; });
  if (seen.length >= 4) return seen;
  var anySeen = all.filter(function (x) { var m = save.mastery[x.w]; return m && m.seen > 0; });
  if (anySeen.length >= 4) return anySeen;
  return all;
}

/* ========================= 词书注册表与分桶（r21 多词书架构） =========================
   词书（wordbook）= 出题与学习进度的顶层容器：内置 cet4/cet6，预留 kaoyan/ielts/toefl
   空槽与 custom 自定义词书槽（words.js WORD_BOOKS 注册表）。
   存档分桶：save.srs/mastery/wrongBook/confuse 是「当前词书」的活映射（全部既有代码
   无感复用），save.bookBins[bookId] 保存各词书的桶——切书 = 存桶 → 换桶。 */
function wordBookById(id) {
  var hit = null;
  try {
    if (typeof WORD_BOOKS !== 'undefined') {
      WORD_BOOKS.some(function (b) { if (b && b.id === id) { hit = b; return true; } return false; });
    }
  } catch (e) {}
  return hit;
}
/* 词书的词表 id 列表：内置书读注册表；custom 书已导入时挂 'custom' 虚拟词表 */
function bookListIds(id) {
  var b = wordBookById(id);
  if (!b) return [];
  if (id === 'custom') return (save.customBook && save.customBook.words && save.customBook.words.length) ? ['custom'] : [];
  return (b.lists || []).slice();
}
/* custom 虚拟词表：把 save.customBook 包装成 WORD_LISTS 同形条目（listById/buildPool 直用） */
function customBookList() {
  if (!save.customBook || !save.customBook.words || !save.customBook.words.length) return null;
  return {
    id: 'custom',
    name: '📖 ' + (save.customBook.name || '自定义词书'),
    desc: '自定义词书 · 设置页导入（' + save.customBook.words.length + ' 词）',
    words: save.customBook.words
  };
}
/* 词书下的全部词表（custom 书经 customBookList 注入；词表缺失安全跳过） */
function allBookLists(id) {
  var out = [];
  bookListIds(id).forEach(function (lid) {
    if (lid === 'custom') { var cb = customBookList(); if (cb) out.push(cb); return; }
    var l = listById(lid);
    if (l) out.push(l);
  });
  return out;
}
function wordBookReady(id) { return allBookLists(id).length > 0; }
function wordBookWordCount(id) {
  var n = 0;
  allBookLists(id).forEach(function (l) { n += l.words.length; });
  return n;
}
function wordBookName(id) {
  var b = wordBookById(id);
  return (b && b.name) || id;
}
function activeBookId() {
  return (save.activeBook && wordBookById(save.activeBook) && wordBookReady(save.activeBook)) ? save.activeBook : 'cet4';
}
function emptyBookBin() { return { srs: {}, mastery: {}, wrongBook: {}, confuse: {} }; }
function bookMasteryMap(bookId) {
  if (bookId === activeBookId()) return save.mastery || {};
  var bin = save.bookBins[bookId];
  return (bin && bin.mastery) ? bin.mastery : {};
}
/* 切换词书：当前词书的活映射存回 bookBins，再加载目标词书的桶。
   学习进度按词书分桶互不串扰；切回时原样恢复（e2e S20-A 全链路验证）。 */
function setActiveBook(id) {
  if (!wordBookById(id) || !wordBookReady(id)) return false;
  if (id === activeBookId()) return true;
  var bin = save.bookBins[activeBookId()] || emptyBookBin();
  save.bookBins[activeBookId()] = bin;
  bin.srs = save.srs; bin.mastery = save.mastery; bin.wrongBook = save.wrongBook; bin.confuse = save.confuse;
  save.activeBook = id;
  var next = save.bookBins[id] || emptyBookBin();
  save.bookBins[id] = next;
  save.srs = next.srs; save.mastery = next.mastery; save.wrongBook = next.wrongBook; save.confuse = next.confuse;
  /* 出战词库选择跨书失效：按新书可用词表重置，防 lastLists 残留旧书词表 id */
  var scope = allBookLists(id).map(function (l) { return l.id; });
  var last = (save.lastLists || []).filter(function (lid) { return scope.indexOf(lid) >= 0; });
  save.lastLists = last.length ? last : scope.slice(0, 1);
  persist();
  return true;
}
/* 当前词书词条数组（图鉴/统计按词书分桶取数用）。
   = 当前词书词表词 ∪ 当前词书桶里有学习进度的词（自定义词库词/经词境等渠道
   学到的跨表词——进度在哪个桶就在哪本书的图鉴里可见，避免「学过的词查不到」） */
function bookWords() {
  var out = [], seen = {};
  allBookLists(activeBookId()).forEach(function (l) {
    l.words.forEach(function (p) {
      if (!seen[p[0]]) { seen[p[0]] = 1; out.push({ w: p[0], m: p[1] }); }
    });
  });
  var mMap = save.mastery || {};
  for (var w in mMap) {
    if (!ownKey(mMap, w) || seen[w]) continue;
    var m = meaningOfAny(w);
    if (m) { seen[w] = 1; out.push({ w: w, m: m }); }
  }
  return out;
}

/* ========================= 主题挑战包（内置词典按主题筛选，主界面可选） =========================
   词池为显式注入（同投毒通道），答题照常走 updateMastery，学习进度与 SRS 完全互通 */
var ROOT_PACK_ROOTS = ['spect', 'port', 'dict', 'ject', 'duct', 'tract', 'form', 'mit', 'miss',
  'fer', 'pos', 'pon', 'sist', 'tain', 'vert', 'vers', 'scrip', 'struct', 'press', 'aud', 'vis', 'vid', 'cur', 'rupt', 'cap'];
var PACK_CAP = 120;    /* 词根家族包上限 */
var PAIR_PACK_PAIRS = 30;  /* 易混淆对包的对数 */

/* 词根家族：同根词按家族聚合（port/spect/dict…一次吃透一串词） */
function buildRootsPack() {
  var fam = {}, seen = {}, n = 0;
  ALL_WORDS.forEach(function (it) {
    if (seen[it.w]) return;
    var p = parseCode(it.w);
    if (!p) return;
    for (var i = 0; i < p.roots.length; i++) {
      if (ROOT_PACK_ROOTS.indexOf(p.roots[i]) >= 0) {
        (fam[p.roots[i]] = fam[p.roots[i]] || []).push(it);
        seen[it.w] = 1;
        n++;
        break;
      }
    }
  });
  /* 按家族规模从大到小聚合排列，学起来成串 */
  var out = [];
  Object.keys(fam).sort(function (a, b) { return fam[b].length - fam[a].length; }).forEach(function (r) {
    fam[r].forEach(function (it) { out.push({ w: it.w, m: it.m }); });
  });
  return out.slice(0, PACK_CAP);
}

/* 易混淆对：形近词（同长度恰 1 位字母不同）+ 变位词（同字母重排）成对打包 */
function confusablePair(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    if (a.charAt(i) !== b.charAt(i)) { diff++; if (diff > 1) return false; }
  }
  return diff === 1;
}
function buildConfusePack() {
  var byLen = {}, ana = {}, picked = [], used = {};
  ALL_WORDS.forEach(function (it) {
    if (!/^[a-z]{4,10}$/.test(it.w)) return;
    (byLen[it.w.length] = byLen[it.w.length] || []).push(it.w);
    var k = it.w.split('').sort().join('');
    (ana[k] = ana[k] || []).push(it.w);
  });
  var pairs = [];
  Object.keys(byLen).forEach(function (L) {
    var arr = byLen[L];
    for (var i = 0; i < arr.length; i++) {
      for (var j = i + 1; j < arr.length; j++) {
        if (confusablePair(arr[i], arr[j])) pairs.push([arr[i], arr[j]]);
      }
    }
  });
  Object.keys(ana).forEach(function (k) {
    if (ana[k].length > 1) pairs.push([ana[k][0], ana[k][1]]);
  });
  for (var i = 0; i < pairs.length && picked.length < PAIR_PACK_PAIRS * 2; i++) {
    [pairs[i][0], pairs[i][1]].forEach(function (w) {
      if (picked.length >= PAIR_PACK_PAIRS * 2 || used[w]) return;
      used[w] = 1;
      picked.push({ w: w, m: MEANING_OF[w] || '' });
    });
  }
  return picked.filter(function (x) { return x.m; });
}

/* 高频核心 / 学术词族：种子词表 × 内置词典取交集（构建器内再过滤一次兜底） */
var CORE_PACK_SEED = ["ability","absorb","access","account","achieve","acquire","adjust","admire","advance","advantage","advice","afford","agree","agriculture","alarm","ancient","announce","annoy","apologize","appear","appetite","apply","appreciate","approach","argue","arrange","arrest","artist","aspect","assess","assist","assume","attach","attempt","attend","attract","audience","authority","available","avoid","awake","award","aware","balance","ban","band","bargain","barrier","beam","behalf","benefit","betray","blame","blend","board","boost","border","bounce","brand","breath","brief","broad","budget","burst","campaign","candidate","capacity","capture","carbon","caution","celebrate","ceremony","chain","challenge","channel","chapter","character","charge","chase","cheat","cherish","chief","cite","climate","coach","collapse","colleague","combine","command","comment","commerce","communicate","compare","compensate","compete","complain","complete","concentrate","concern","conclude","concrete","confidence","confirm","confuse","connect","conquer","consent","consequence","consider","construct","consult","consume","contact","contain","contemporary","contest","context","continue","contract","contrary","contrast","contribute","convention","convince","cooperate","coordinate","corporate","correct","council","crash","credit","crime","crisis","criterion","crowd","crucial","cultivate","curious","current","customer","cycle","damage","debate","debt","decade","decide","decline","decorate","decrease","dedicate","defeat","defend","definite","degree","delay","delegate","delicate","deliver","demand","democracy","demonstrate","dense","deny","depart","depend","deposit","deprive","describe","deserve","desire","detect","develop","devote","diagnose","differ","digital","dilemma","diminish","diplomat","disable","disappear","disaster","discipline","disclose","discount","discover","discuss","disease","dismiss","disorder","display","distance","distinct","distinguish","distribute","diverse","divide","divorce","dominate","dramatic","drift","eager","earn","economic","economy","edition","educate","effect","efficient","effort","elaborate","element","eliminate","embarrass","emerge","emergency","emit","emotion","emphasize","employ","enable","encounter","encourage","endure","engage","engine","enormous","ensure","enterprise","entertain","enthusiasm","entitle","environment","equip","essential","establish","estimate","evaluate","eventually","evidence","evolution","exaggerate","examine","exceed","excellent","exchange","exclude","execute","exhaust","exhibit","exist","expand","expect","expense","experience","experiment","expert","explode","exploit","explore","express","extend","external","extraordinary","fabric","facilitate","factor","faculty","fade","fail","faint","faith","fake","favor","feature","federal","feedback","female","fiber","figure","finance","firm","flexible","flourish","focus","forecast","foreign","forge","formal","fortunate","fossil","foster","frame","fraud","frequent","friction","frontier","frustrate","function","fund","furious","furnish","furthermore","future","gallery","gather","generate","generous","genuine","glance","gloomy","grain","grand","grant","graphic","grasp","grateful","grave","gravity","greed","grief","guarantee","guilt","habit","halt","handle","harbor","harmony","haste","hazard","headline","heal","heap","hesitate","hierarchy","highlight","hinder","hollow","holy","horizon","household","humble","identify","ideology","ignorance","illustrate","imagine","imitate","immense","impact","implement","imply","impose","impress","improve","impulse","increase","incur","independent","indicate","indifferent","individual","industrial","inevitable","infect","infer","influence","infrastructure","inherit","initial","inject","innocent","innovation","input","inquire","insect","insert","inspire","install","instinct","institute","instruct","instrument","insult","insurance","integrate","intellect","intelligent","intend","intense","interact","interfere","internal","interpret","interrupt","interval","intervene","interview","intimate","invade","invest","investigate","invite","involve","isolate","issue","item","jail","jealous","joint","judge","junction","junior","jury","keen","kidnap","label","launch","layer","layout","league","lean","legend","legislation","legitimate","leisure","lens","liable","liberal","liberty","license","linger","link","literal","literature","loan","lobby","locate","logic","lonely","loose","lounge","luxury","magnet","magnificent","maintain","majority","manage","manifest","manipulate","manner","manufacture","margin","marine","mask","massive","mature","mechanism","medal","media","mediate","medium","melt","memorial","mental","mention","merchant","mercy","merge","merit","method","military","minor","miracle","mirror","misery","missile","mission","mobile","mode","moderate","modest","modify","monitor","monopoly","mood","moral","motion","motivate","mount","mourn","municipal","murder","muscle","mutual","mystery","myth","necessary","negative","negotiate","nerve","nervous","network","neutral","normal","notable","notion","nuclear","nurture","obligation","observe","obstacle","obtain","obvious","occupy","occur","offensive","offer","omit","opinion","opponent","opportunity","oppose","option","orbit","orchard","organic","organize","orient","origin","original","ornament","outcome","outline","outrage","outstanding","overcome","overhead","overlook","overturn","overwhelm","owe","ownership","oxygen","pact","panel","parade","paragraph","parallel","parcel","parliament","participate","partner","passion","passive","passport","patent","patience","pattern","pause","peak","penalty","pension","perceive","perform","permanent","permission","permit","persist","personnel","perspective","persuade","pessimistic","petition","phenomenon","philosophy","physical","physician","planet","plausible","plead","plot","poison","policy","polish","politician","pollute","ponder","portion","portrait","portray","positive","possess","possibility","postage","postpone","potential","poverty","practice","praise","precaution","precede","precious","precise","predict","prefer","prejudice","preliminary","premise","premium","prescribe","presence","preserve","prestige","prevail","prevent","previous","prey","primary","prime","primitive","principal","principle","prior","priority","privacy","privilege","probe","procedure","proceed","process","profession","professor","profile","profit","profound","progress","prohibit","project","prolong","prominent","promise","promote","prompt","prone","pronounce","proof","property","proportion","proposal","propose","prospect","prosper","protect","protein","protest","provide","provoke","publish","punctual","punish","purchase","pure","purpose","pursue","quality","quantity","quest","questionnaire","queue","quote","racial","radiate","random","rational","raw","readily","realistic","rebel","receipt","receive","reception","recipe","recite","recognize","recommend","recover","recruit","recycle","refine","reflect","reform","refuge","refuse","region","register","regulate","reign","reinforce","reject","relax","release","relevant","reluctant","rely","remain","remark","remedy","remind","remote","render","renew","rent","repair","replace","reproduce","republic","reputation","request","require","rescue","resemble","reserve","reside","resign","resolve","resort","respective","respond","restore","restrain","restrict","result","resume","retail","retain","retreat","reveal","revenue","reverse","review","revise","revolve","reward","rhythm","ribbon","ridiculous","rigid","rigorous","ritual","rival","robust","rocket","romantic","rotate","rough","route","routine","royal","ruin","rumor","rural","rust","sacrifice","salary","sample","sanction","satellite","satisfy","saturate","savage","scatter","scheme","scope","scout","scramble","script","scrutiny","sculpture","seal","secondary","secret","section","sector","secure","segment","seize","semester","sensation","sequence","series","serious","session","settle","severe","shabby","shade","share","shatter","shelter","shield","shift","shortage","shrink","siege","signal","significant","similar","sincere","sketch","skilled","slave","sleeve","slender","slide","slim","smash","soar","sole","solemn","solid","solution","solve","sophisticated","sore","sorrow","source","span","spare","sphere","spill","spin","spite","splash","split","spoil","sponsor","spontaneous","spouse","stable","staff","stagger","stain","stake","stale","standpoint","statement","status","steady","steep","steer","stem","stern","stiff","stimulate","sting","stir","stock","storage","strategy","stream","stress","strict","strive","studio","stuff","stumble","submit","subordinate","subscribe","subsequent","subsidy","substance","substantial","substitute","subtle","suburb","succeed","sufficient","summit","summon","superb","superior","supplement","support","suppose","suppress","supreme","surge","surplus","surround","survey","survive","suspect","sustain","swallow","swamp","swap","swear","sweat","swell","swift","switch","sword","symbol","sympathy","symptom","syndrome","systematic","tablet","tackle","talent","target","tariff","tease","tedious","temper","temporary","tempt","tenant","tendency","tender","tense","terminal","terminate","terrain","testify","texture","theme","theory","therapy","thereby","thorough","thread","threat","thrive","throne","throughout","tidy","tight","timid","tolerate","torture","toss","tough","toxic","trace","track","tragedy","trait","transaction","transfer","transform","translate","transmit","transparent","transport","trap","trauma","treaty","tremble","trend","trial","tribe","tribute","trigger","trim","triumph","troop","tropic","trust","tunnel","ultimate","unanimous","underestimate","undergo","undergraduate","underlie","underline","undermine","undertake","unemployment","unexpected","unfair","unfold","uniform","unify","union","unique","universal","universe","unprecedented","upgrade","uphold","upset","urban","urge","urgent","usage","utility","utilize","utmost","utter","vacant","valid","valuable","vanish","vapor","variation","variety","various","vary","vast","veil","velocity","venture","verify","versatile","version","vessel","veteran","vibrate","vice","vigorous","violate","violence","virtue","visible","vision","visual","vital","vivid","vocal","void","volcano","volume","voluntary","vote","voyage","wage","warehouse","warfare","warrior","weave","welfare","whereas","whisper","widespread","wisdom","wit","withdraw","withstand","witness","workshop","worship","worth","wound","wrap","wreck","yield","zeal","zone"];
var ACAD_PACK_SEED = ["academic","accumulate","accurate","accusation","acknowledge","adapt","adequate","adjust","adolescent","advocate","aesthetic","affect","allocate","ambiguous","amend","analogy","analyze","ancestor","anticipate","appendix","applicable","arbitrary","architecture","arithmetic","artificial","asset","atmosphere","attorney","authentic","autonomy","avenue","aviation","bachelor","bacteria","ballet","barren","beneath","bias","bibliography","biography","bizarre","boundary","bureaucracy","cabinet","canvas","cathedral","census","certainty","chamber","chaos","circulate","cite","client","collaborate","collapse","collar","commodity","compound","comprise","compulsory","conceive","conception","concise","condense","configuration","confine","conform","confront","congestion","conjunction","consensus","consistency","consolidate","constrain","contemplate","contemporary","contradict","converge","coordinate","cosmic","counsel","counterpart","criterion","crucial","crystal","curriculum","data","declaration","deduce","deficit","degrade","deliberate","denote","deposit","detach","deteriorate","devise","dialect","diameter","dictate","differentiate","diffuse","dimension","discourse","discrete","discrepancy","dissertation","doctrine","document","domain","drawback","eccentric","elaborate","electricity","elegant","elevate","eligible","empirical","enclose","endeavor","enhance","enlighten","enroll","enterprise","entity","epidemic","equivalent","erode","ethnic","exemplify","exert","expedition","explicit","feminine","flaw","flee","fluctuate","formulate","fossil","framework","frontier","fundamental","galaxy","genetic","geology","glacier","gravity","grid","hypothesis","ideology","illuminate","imperial","incentive","inclination","incorporate","inference","ingenious","ingredient","inherent","initiate","innovation","input","intact","integral","junction","laboratory","latitude","legislation","linguistic","literacy","livestock","longitude","magnitude","mammal","manuscript","margin","mathematical","mechanic","mechanism","medieval","metaphor","molecule","momentum","municipal","negative","neutral","nourish","nuclear","objective","oblige","observation","offspring","orbit","organic","overall","overlap","paragraph","parameter","particle","patent","peak","pedal","penetrate","perception","permeate","perpetual","phenomenon","philosopher","plague","plateau","polar","ponder","precision","predominant","preliminary","premise","primitive","probability","procedure","proficiency","profound","prominent","proof","proportion","proposition","prose","protein","prototype","punctual","qualification","quantitative","quotation","radar","radical","random","ratio","rational","recipient","reckon","refute","regime","region","reign","remainder","renaissance","render","reptile","resemblance","resource","resume","revelation","revenue","revolution","rigorous","ritual","rivalry","robot","robust","rural","satellite","scale","scheme","scope","secondary","sector","segment","sensation","sequence","session","shrink","significant","simultaneous","sociology","software","solidarity","spectator","spectrum","spontaneous","stability","steady","stimulus","subsequent","subsidy","substance","substantial","subtle","sufficient","summarize","superficial","supplement","suppress","surface","surgeon","surpass","surplus","susceptible","synthesis","systematic","tactic","tangible","technique","technology","telescope","temporary","tendency","terminal","territory","theft","therapy","thereby","thesis","thrive","transaction","transfer","transparent","transplant","trauma","trigger","ultimate","unanimous","undergraduate","underlying","uniform","unify","unprecedented","urban","utility","utilize","vaccine","valid","variation","vegetation","velocity","venture","verbal","verify","veteran","virtually","visible","visual","voluntary","warehouse","widespread","withdrawal","withstand","workshop","yield"];
var CORE_PACK_CAP = 500;   /* 高频核心包词量上限 */
var ACAD_PACK_CAP = 150;   /* 学术词族包词量上限（且与高频核心包不重复） */

/* 高频核心包：种子表按固定种子洗牌铺开再截取，避免按字母序截断 */
function buildCorePack() {
  var rng = mulberry32(hashStr('wq-core-pack'));
  var pool = [];
  CORE_PACK_SEED.forEach(function (w) {
    var it = MEANING_OF[w] !== undefined ? { w: w, m: MEANING_OF[w] } : null;
    if (it) pool.push(it);
  });
  return seededShuffle(pool, rng).slice(0, CORE_PACK_CAP);
}
/* 学术词族包：排除高频核心包已收录的词，两包不重复 */
function buildAcadPack() {
  var rng = mulberry32(hashStr('wq-acad-pack'));
  var coreSet = {};
  CORE_PACK_SEED.forEach(function (w) { coreSet[w] = 1; });
  var pool = [];
  ACAD_PACK_SEED.forEach(function (w) {
    if (coreSet[w] || MEANING_OF[w] === undefined) return;
    pool.push({ w: w, m: MEANING_OF[w] });
  });
  return seededShuffle(pool, rng).slice(0, ACAD_PACK_CAP);
}

var PACKS = [
  { id: 'roots',   icon: '🧩', name: '词根家族', desc: '同根词集中特训：port / spect / dict / ject…一串一串吃透，附词汇密码拆解', build: buildRootsPack },
  { id: 'confuse', icon: '🔀', name: '易混淆对', desc: '形近词成对出击：band/bend、quiet/quite…专治「看走眼」，干扰项全是它的孪生兄弟', build: buildConfusePack },
  { id: 'core',    icon: '⚡', name: '高频核心 500', desc: '考试最爱考的核心词 500 个（四六级交集高频表）：先混个脸熟，再各个击破', build: buildCorePack },
  { id: 'acad',    icon: '🎓', name: '学术词族', desc: '论文与学术场景高频词 150 个（hypothesis / paradigm / synthesis…），与高频核心包不重复', build: buildAcadPack }
];
function packById(id) {
  var f = null;
  PACKS.forEach(function (p) { if (p.id === id) f = p; });
  return f;
}
function packWords(p) { return p.build(); }

function openPacks() {
  showScreen('scr-packs');
  var html = '';
  PACKS.forEach(function (p) {
    var words = packWords(p);
    var learned = words.filter(function (x) { var m = save.mastery[x.w]; return m && m.seen > 0; }).length;
    html += '<div class="pack-card"><div class="pack-icon">' + p.icon + '</div>' +
      '<div class="pack-info"><div class="pack-name">' + p.name + '</div>' +
      '<div class="pack-desc">' + p.desc + '</div>' +
      '<div class="pack-progress">📚 ' + words.length + ' 词 · 已学 ' + learned + ' · ⭐ 已掌握 ' +
      words.filter(function (x) { var m = save.mastery[x.w]; return m && m.lv >= 5; }).length + '</div></div>' +
      '<button class="btn btn-primary btn-small pack-start" data-p="' + p.id + '">⚔️ 挑战</button></div>';
  });
  $('pack-list').innerHTML = html + '<p class="hint">主题包按主题筛选内置词库，冒险规则照常（BOSS / 商店 / 词缀都在）；学习进度与星级照常累积</p>';
}

function startPackRun(pid) {
  var p = packById(pid);
  if (!p) return;
  var pool = packWords(p);
  if (pool.length < 4) { toast('该主题包词量不足，无法开战'); return; }
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  startRun('adventure', ids, save.lastDiff || 'normal', pool);
  run.unitCtx = null;   /* 主题包以包内词为唯一词池，不受单元制调度 */
  run.unitSet = null;
  run.packId = p.id;
  toast(p.icon + ' 主题挑战「' + p.name + '」开始！');
}

/* ========================= 词魂肉鸽（一局制 roguelike）=========================
   复用冒险战斗引擎（run.mode='adventure' + run.rogue 规则标记，见 startRunCore）：
   · 开局三选一天赋 + 必选一条「全局诅咒」——把 BOSS 词缀放大成整局规则：
     诅咒 id 直接复用 BOSS_MODS 键，activeMod() 对其全局放行，14 条词缀的既有
     战斗钩子（狂潮/石肤/不死/迷雾/妖印/贪婪/贫瘠…）全部自动生效；
     放大部分（时之砂 ×0.7、怒火 ×1.4、荆棘 +2、汲取回血）在各自挂钩处补一条
     run.rogue 分支即可。每条诅咒自带开局补偿（提示卡/护盾）。
   · 一局 6 关：怪量 6→10 逐关递增，第 6 关 BOSS 决战；通关「词魂加冕」，
     城破即终；商店照常营业。
   · 学习数据零损失：出题/判定照常走 updateMastery 与间隔重复。 */
var ROGUE_STAGES = 6;
var ROGUE_TALENTS = [
  { id: 'mage',   icon: '🧙', name: '词根法师', desc: '同词根连锁：本题与上一题共用词根时答对 +8🪙 并累积连锁；每击杀一只怪，下一只怪入场 -1 血（溅射）' },
  { id: 'knight', icon: '🛡️', name: '复仇骑士', desc: '复仇怪倒戈成友军：现身时压境 -10%，其答错不伤城防；复仇词答对金币 ×2' },
  { id: 'ranger', icon: '🏹', name: '听音游侠', desc: '全场只出听音/拼写题（无英文语音时自动全拼写），答对金币 ×2' }
];
var ROGUE_CURSES = {
  haste:  { desc: '整局每题答题时间 ×0.7', boon: { h: 2 }, boonTxt: '开局 +2 提示卡' },
  rage:   { desc: '整局敌军每次攻势伤害 ×1.4', boon: { s: 1 }, boonTxt: '开局 +1 护盾' },
  thorn:  { desc: '整局答错额外压境 +2%', boon: { s: 1 }, boonTxt: '开局 +1 护盾' },
  drain:  { desc: '整局你每答错 1 题，在场怪物回 1 血', boon: { h: 2 }, boonTxt: '开局 +2 提示卡' },
  freeze: { desc: '整局每题开题被偷走 4 秒', boon: { h: 2 }, boonTxt: '开局 +2 提示卡' },
  greed:  { desc: '整局金币 +50%，但每答 1 题压境 +2%', boon: {}, boonTxt: '贪婪本身就是补偿' },
  ward:   { desc: '整局每只怪物都带 1 层石肤护盾', boon: { h: 2 }, boonTxt: '开局 +2 提示卡' },
  silence:{ desc: '整局记忆提示与提示卡封印', boon: { s: 2 }, boonTxt: '开局 +2 护盾' },
  tide:   { desc: '整局敌军攻势每答 1 题 +1%（最多 +15%）', boon: { s: 1 }, boonTxt: '开局 +1 护盾' },
  molt:   { desc: '整局每只怪第一次被击倒都会以 1 血爬起', boon: { s: 1 }, boonTxt: '开局 +1 护盾' },
  famine: { desc: '整局金币收益减半', boon: { h: 2 }, boonTxt: '开局 +2 提示卡' },
  curse:  { desc: '整局连击封顶 3 连', boon: { h: 2 }, boonTxt: '开局 +2 提示卡' },
  fog:    { desc: '整局每题前 2 秒选项隐于迷雾', boon: { s: 1 }, boonTxt: '开局 +1 护盾' },
  hex:    { desc: '整局蓄力一击封印，只能靠答题输出', boon: { s: 1 }, boonTxt: '开局 +1 护盾' }
};
function rogueTalent(id) {
  var f = null;
  ROGUE_TALENTS.forEach(function (t) { if (t.id === id) f = t; });
  return f;
}
var rogueDraft = null;   /* 当前草稿状态：{ phase:'talent'|'curse', talent, curse, talents[], curses[] } */
function rogueCareerHtml() {
  var r = save.rogue || { runs: 0, wins: 0, bestChain: 0, cursesSeen: {} };
  return '<span class="chip">🎲 出征 ' + (r.runs || 0) + '</span>' +
    '<span class="chip">👑 加冕 ' + (r.wins || 0) + '</span>' +
    '<span class="chip">📜 诅咒图鉴 ' + Object.keys(r.cursesSeen || {}).length + '/' + Object.keys(ROGUE_CURSES).length + '</span>' +
    '<span class="chip">🔗 最高连锁 ' + (r.bestChain || 0) + '</span>';
}
function openRogue() {
  if (!buildEnc()) { showLoadFail(); return; }
  rogueDraft = null;
  showScreen('scr-rogue');
  $('rogue-intro').hidden = false;
  $('rogue-draft').hidden = true;
  $('btn-rogue-start').hidden = false;
  $('btn-rogue-start').textContent = '🎲 开启征途';
  $('rogue-career').innerHTML = rogueCareerHtml();
}
function startRogueDraft() {
  if (!buildEnc()) { showLoadFail(); return; }
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  var pool = buildPool(ids);
  if (pool.length < 24) { pool = buildPool(['cet4']); toast('当前词库词量不足，已并入内置 CET-4 词池'); }
  if (pool.length < 24) { toast('词库加载异常，无法开启征途'); return; }
  showScreen('scr-rogue');
  rogueDraft = {
    phase: 'talent', talent: '', curse: '',
    talents: shuffle(ROGUE_TALENTS.map(function (t) { return t.id; })),
    curses: shuffle(Object.keys(ROGUE_CURSES)).slice(0, 3)
  };
  renderRogueDraft();
}
function renderRogueDraft() {
  if (!rogueDraft) return;
  $('rogue-intro').hidden = true;
  $('rogue-draft').hidden = false;
  $('btn-rogue-start').hidden = true;
  var isTalent = rogueDraft.phase === 'talent';
  $('rogue-draft-title').textContent = isTalent ? '🧬 第一步 · 三选一词魂天赋' : '💀 第二步 · 抽签必选一条全局诅咒';
  $('rogue-draft-hint').textContent = isTalent
    ? '点击一张卡片锁定天赋（决定你这一局的玩法形态）'
    : '诅咒无法拒绝，但每条都自带开局补偿——点击接受命运';
  var html = '';
  var list = isTalent ? rogueDraft.talents : rogueDraft.curses;
  list.forEach(function (id) {
    if (isTalent) {
      var t = rogueTalent(id);
      html += '<div class="rogue-card" data-rogue-t="' + id + '" tabindex="0" role="button" aria-label="选择天赋 ' + t.name + '"><div class="rc-icon">' + t.icon + '</div>' +
        '<div class="rc-name">' + t.name + '</div><div class="rc-desc">' + t.desc + '</div></div>';
    } else {
      var m = BOSS_MODS[id] || { icon: '💀', name: id };
      var rc = ROGUE_CURSES[id] || { desc: '', boonTxt: '' };
      html += '<div class="rogue-card curse" data-rogue-c="' + id + '" tabindex="0" role="button" aria-label="接受诅咒 ' + m.name + '"><div class="rc-icon">' + m.icon + '</div>' +
        '<div class="rc-name">' + m.name + '</div><div class="rc-desc">' + rc.desc + '</div>' +
        '<div class="rc-boon">🎁 ' + rc.boonTxt + '</div></div>';
    }
  });
  $('rogue-cards').innerHTML = html;
}
function pickRogueTalent(id) {
  if (!rogueDraft || rogueDraft.phase !== 'talent') return;
  rogueDraft.talent = id;
  Sfx.coin();
  var el = document.querySelector('[data-rogue-t="' + id + '"]');
  if (el) el.classList.add('picked');
  setTimeout(function () {
    if (!rogueDraft) return;
    rogueDraft.phase = 'curse';
    renderRogueDraft();
  }, 280);
}
function pickRogueCurse(id) {
  if (!rogueDraft || rogueDraft.phase !== 'curse') return;
  rogueDraft.curse = id;
  Sfx.boss();
  var el = document.querySelector('[data-rogue-c="' + id + '"]');
  if (el) el.classList.add('picked');
  setTimeout(function () { if (rogueDraft) startRogueRun(); }, 300);
}
function startRogueRun() {
  var d = rogueDraft;
  rogueDraft = null;
  if (!d || !d.talent || !d.curse) return;
  var talent = rogueTalent(d.talent);
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  startRun('adventure', ids, 'normal', null, { talent: d.talent, curse: d.curse });
  if (!run || !run.rogue) return;   /* startRun 失败已由 goHomeSafe 兜底 */
  var rc = ROGUE_CURSES[d.curse] || {};
  if (rc.boon && rc.boon.h) run.hints += rc.boon.h;
  if (rc.boon && rc.boon.s) run.shields += rc.boon.s;
  save.rogue = save.rogue || { runs: 0, wins: 0, bestChain: 0, cursesSeen: {} };
  save.rogue.cursesSeen = save.rogue.cursesSeen || {};
  save.rogue.cursesSeen[d.curse] = 1;
  persist();
  updateHUD();
  var bm = BOSS_MODS[d.curse] || { icon: '💀', name: d.curse };
  showBanner('🎲 词魂征途 · 第 1 关',
    talent.icon + ' 天赋「' + talent.name + '」<br>' + bm.icon + ' 全局诅咒「' + bm.name + '」：' + (rc.desc || '') +
    '<br>🎁 ' + (rc.boonTxt || '') + ' · 6 关连打，第 6 关决战 BOSS',
    function () { nextMonster(); }, 3000);
}

/* ========================= 每日远征（种子化固定关卡） =========================
   词池与词缀由当日日期作种（同每日任务的种子随机思路）——同一天内所有玩家
   遇到同一批词、同一条词缀 schedule，难度自选；第二天自动换一副面孔。
   3 关：迎击 8 只 → 精英 10 只（挂当日词缀 A）→ BOSS 决战（挂当日词缀 B）。
   积分 = 击杀×10 + 答对×2 + 最高连击×5 + 通关 100；当日首通额外奖 80🪙。 */
var EXP_STAGES = [
  { size: 8,  boss: false, mod: -1 },   /* mod: -1=无词缀，0/1=expMods 下标 */
  { size: 10, boss: false, mod: 0 },
  { size: 1,  boss: true,  mod: 1 }
];
function expDayStamp() { return new Date().toDateString(); }
function planExpedition(listIds) {
  var ids = (listIds || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  var rng = mulberry32(hashStr(expDayStamp() + '|expedition'));
  var words = seededShuffle(buildPool(ids), rng).slice(0, 20);
  var mods = seededShuffle(Object.keys(BOSS_MODS), rng);
  return { ids: ids, pool: words, expMods: [mods[0], mods[1]] };
}
function expScore(reason) {
  return run.kills * 10 + run.correct * 2 + run.maxCombo * 5 + (reason === 'done' ? 100 : 0);
}
function expTodayCleared() {
  return !!(save.expedition && save.expedition.clearDate === expDayStamp());
}

/* 加权选词：低掌握 / 没见过 / 到期该复习的优先 */
function pickWord() {
  if ((run.mode === 'plan' || run.mode === 'srs') && run.planQueue && run.planQueue.length) {
    return run.planQueue.shift();
  }
  for (var i = 0; i < run.reinforce.length; i++) {
    if (run.answered >= run.reinforce[i].at) {
      var item = run.reinforce.splice(i, 1)[0];
      run.pendingRevenge = true;
      return { w: item.w, m: item.m };
    }
  }
  /* 单元模式：新词严格按单元顺序推进（像背单词书），学完本单元才回退随机采样 */
  if (run.unitCtx && run.unitCtx.words.length) {
    for (var ui = 0; ui < run.unitCtx.words.length; ui++) {
      var uw = run.unitCtx.words[ui];
      if (!save.mastery[uw.w] && run.recent.indexOf(uw.w) < 0) return uw;
    }
  }
  var pool = run.pool, now = Date.now();
  var best = null, bestScore = -1;
  for (var k = 0; k < 16; k++) {
    var cand = pool[Math.floor(Math.random() * pool.length)];
    if (run.recent.indexOf(cand.w) >= 0) continue;
    var m = save.mastery[cand.w];
    var score;
    if (!m) score = 10 + Math.random() * 2;                 // 没学过的词最优先
    else if (m.lv >= 5) score = Math.random() * 0.8;        // 已掌握的几乎不出
    else score = (5 - m.lv) * 2 + (m.due && m.due <= now ? 1.5 : 0) + (m.wrongStreak ? 1.2 : 0) + Math.random() * 2;
    /* r21 真题词频加权：未吃透的词按 T1→T5 分层加权（前期高频词优先出，
       随 T1 掌握率上升逐步放开低频词）；已掌握词不叠加，保持「几乎不出」 */
    if (!m || m.lv < 5) score += freqWeight(cand.w);
    if (score > bestScore) { bestScore = score; best = cand; }
  }
  if (!best) best = pool[Math.floor(Math.random() * pool.length)];
  return best;
}

/* ========================= 真题词频加权（r21） =========================
   words.js 每个词条带 freq（T1=真题最高频 … T5=低频长难词，口径见 README）。
   出题加权：前期 T1 权重高，随 T1 掌握率上升逐步放开 T4/T5——学习曲线与考试
   词频分布同构（先吃透高频词，再向低频延伸）。
   FREQ_HAS_DATA：words.js 未加载 freq 字段（部署半更新/旧缓存）时全部回退
   中性权重，出题照常可用（同 buildEnc 容错纪律）。 */
var FREQ_HAS_DATA = {};
try {
  if (typeof FREQ_OF !== 'undefined') {
    for (var fwKey in FREQ_OF) if (ownKey(FREQ_OF, fwKey)) FREQ_HAS_DATA[fwKey] = 1;
  }
} catch (e) {}
/* 词频档位（1..5）；无数据/脏值回退中档 3 */
function freqOf(w) {
  var t = (typeof FREQ_OF !== 'undefined') ? FREQ_OF[w] : 0;
  return (t >= 1 && t <= 5) ? t : 3;
}
/* 学习阶段：T1 词的掌握率（lv≥3 视为吃透），0（未起步）→ 1（T1 吃透） */
function freqStage() {
  if (typeof FREQ_OF === 'undefined') return 0;
  var tot = 0, ok = 0;
  for (var w in FREQ_OF) {
    if (!ownKey(FREQ_OF, w) || FREQ_OF[w] !== 1) continue;
    tot++;
    var m = save.mastery[w];
    if (m && m.lv >= 3) ok++;
  }
  return tot ? ok / tot : 0;
}
/* 词频权重（pickWord 加分项与计划新词排序共用）：
   base 由档位递减；前期 T1 ×1 → T1 掌握后衰减到 ×0.45，T4/T5 反向放开。
   纯函数（unit 直测）：阶段 0 时 T1 权重最高、T5 最低；阶段 1 时差距收窄。 */
var FREQ_BASE = [3.2, 2.3, 1.6, 1.0, 0.55];
function freqWeight(w) {
  var t = freqOf(w);
  var s = Math.max(0, Math.min(1, freqStage()));
  var f;
  if (t === 1) f = 1 - 0.55 * s;
  else if (t === 2) f = 1 - 0.15 * s;
  else f = 0.75 + 0.5 * s * (t - 2) / 3;
  return FREQ_BASE[t - 1] * f;
}

/* ========================= 出题 ========================= */
function posOf(m) {
  var mt = /^(n|v|adj|adv|prep|conj|pron)\b/.exec(m || '');
  return mt ? mt[1] : '';
}
function distractors(word, n) {
  var src = (run.pool.length >= 8 ? run.pool : ALL_WORDS);
  var pos = posOf(word.m);
  var cands = src.filter(function (x) { return x.w !== word.w; });
  var picked = [], used = {};
  /* 第零优先：噩梦关卡里，出题者在挑战码里指定的混淆词 */
  var poisonConf = run.poison && run.poison.confuseMap && run.poison.confuseMap[word.w];
  if (poisonConf) {
    poisonConf.forEach(function (ow) {
      if (picked.length >= n || used[ow]) return;
      for (var ci = 0; ci < cands.length; ci++) {
        if (cands[ci].w === ow) { used[ow] = 1; picked.push(cands[ci]); break; }
      }
    });
  }
  /* 第一优先：你曾经混淆过的词 */
  var conf = (save.confuse || {})[word.w];
  if (conf) {
    Object.keys(conf).sort(function (a, b) { return conf[b] - conf[a]; }).forEach(function (ow) {
      if (picked.length >= n || used[ow]) return;
      for (var ci = 0; ci < cands.length; ci++) {
        if (cands[ci].w === ow) { used[ow] = 1; picked.push(cands[ci]); break; }
      }
    });
  }
  /* 迷惑度打分：同词根 > 同开头两字母 > 首字母 > 同词性 > 长度接近 */
  var wp = parseCode(word.w);
  var wRoots = wp ? wp.roots : [];
  var scored = cands.map(function (x) {
    var s = Math.random() * 0.6;
    if (wRoots.length) {
      var xp = parseCode(x.w);
      if (xp && xp.roots.some(function (r) { return wRoots.indexOf(r) >= 0; })) s += 3;
    }
    if (x.w.slice(0, 2) === word.w.slice(0, 2)) s += 1.6;
    else if (x.w[0] === word.w[0]) s += 0.7;
    if (pos && posOf(x.m) === pos) s += 1.2;
    var dl = Math.abs(x.w.length - word.w.length);
    if (dl <= 1) s += 0.5;
    s -= dl * 0.2;
    return { x: x, s: s };
  }).sort(function (a, b) { return b.s - a.s; });
  scored.forEach(function (o) {
    if (picked.length < n && !used[o.x.w]) { used[o.x.w] = 1; picked.push(o.x); }
  });
  return picked;
}

function buildQuestion(word, avoidType) {
  var q = save.settings.qtypes;
  var types = [];
  if (q.c2e) types.push('c2e');
  if (q.e2c) types.push('e2c');
  if (q.spell && /^[a-z]{3,10}$/.test(word.w)) types.push('spell');
  if (q.listen && TTS.ok) types.push('listen');
  if (!types.length) types.push('c2e');
  /* 词魂肉鸽·听音游侠：全场只出听音/拼写题（无英文语音时自动全拼写） */
  if (run.rogue && run.rogue.talent === 'ranger') {
    var rt2 = [];
    if (TTS.ok) rt2.push('listen');
    if (/^[a-z]{3,10}$/.test(word.w)) rt2.push('spell');
    if (rt2.length) types = rt2;
  }
  /* 听写挑战：全场听音拼写（有语音包靠 TTS 听音，无语音包渲染层降级为首字母提示拼写） */
  if (run.mode === 'dictation' && /^[a-z]+$/.test(word.w)) types = ['spell'];
  if (avoidType && types.length > 1) types = types.filter(function (t) { return t !== avoidType; });
  var type = rnd(types);

  var question = { word: word, type: type, locked: false, retries: 0, isRevenge: !!run.pendingRevenge };
  run.pendingRevenge = false;

  if (type === 'c2e' || type === 'listen') {
    var opts = shuffle([{ w: word.w, m: word.m }].concat(distractors(word, 3)));
    question.options = opts.map(function (o) { return o.w; });
    question.answer = question.options.indexOf(word.w);
  } else if (type === 'e2c') {
    var opts2 = shuffle([{ w: word.w, m: word.m }].concat(distractors(word, 3)));
    question.options = opts2.map(function (o) { return o.m; });
    question.answer = question.options.indexOf(word.m);
  } else { // spell
    var letters = word.w.split('');
    question.letters = null; // 渲染时生成
    question.shuffled = shuffle(letters);
  }
  return question;
}

function typeTimeFactor(t) { return t === 'spell' ? 1.6 : (t === 'listen' ? 1.2 : 1); }

/* ========================= 战斗状态 ========================= */
var run = null;
var runEpoch = 0;   /* 局次号：每次 startRun +1，旧局遗留的延时回调用它识别自己已过期 */
var setupMode = 'adventure';

function coinMult() {
  var m = 1 + 0.2 * (save.upgrades.coin || 0) + 0.1 * talentLv('magnet') + (run && run.pet === 'dragon' ? 0.15 : 0);
  if (hasMod('greed')) m += 0.5;   /* 贪婪词缀：金币 +50% */
  if (hasMod('famine')) m *= 0.5;  /* 贫瘠词缀：金币收益减半 */
  return m;
}
function perQuestionSec() {
  var d = run.diff.sec;
  var base;
  if (run.mode === 'adventure') base = d - (run.stage - 1) * 0.3 + (save.upgrades.time || 0) * 2 + (run.stageBonus || 0);
  else if (run.mode === 'endless') base = d - run.kills * 0.12 + (save.upgrades.time || 0) * 2;
  else base = d + (save.upgrades.time || 0) * 2;
  base += talentLv('calm');                 /* 天赋：从容不迫 +1s/级 */
  if (run.pet === 'owl') base *= 1.15;
  if (run.mode === 'adventure' && run.bossStage && run.bossMod === 'haste') base *= 0.75;
  if (run.mode === 'expedition' && run.bossMod === 'haste') base *= 0.75;
  if (run.poison && run.poisonAffix === 'haste') base *= 0.75;
  if (run.realm && run.realm.mods.indexOf('haste') >= 0) base *= 0.75;   /* 词境词缀·时间压缩（scattered bossMod 分支不覆盖词境，此处单独放行） */
  if (run.rogue && run.rogue.curse === 'haste') base *= 0.7;   /* 全局诅咒·时之砂：放大版提速 */
  if (run.mode === 'adventure' && run.bossStage && run.enrage) base *= 0.88;
  if (hasMod('freeze')) base -= 4;  /* 词缀：时停，固定偷走 4 秒 */
  if (run.realm) base *= run.realm.time;   /* 词境参数：每题时限倍率（0.5~2.0） */
  base += (run.timerAdj || 0);
  return Math.max(4, base);
}

/* 是否为扣血/守城类模式 */
function combatLike() {
  return run && (run.mode === 'adventure' || run.mode === 'endless' || run.mode === 'expedition');
}
/* 当前生效的 BOSS 词缀：词魂肉鸽的全局诅咒（整局）优先，其次是冒险 BOSS 关、
   远征关卡或噩梦毒池的挑战码词缀；词境工坊的词缀（≤2 条）随 run.realm 注入 */
function activeMod() {
  if (!run) return '';
  if (run.realm && run.realm.mods && run.realm.mods.length) return run.realm.mods[0];
  if (run.rogue && run.rogue.curse) return run.rogue.curse;
  if (run.mode === 'adventure' && run.bossStage && run.bossMod) return run.bossMod;
  if (run.mode === 'expedition' && run.bossMod) return run.bossMod;
  if (run.poison && run.poisonAffix) return run.poisonAffix;
  return '';
}
/* 本局全部生效词缀（词境可叠 2 条；其余模式恒为 0 或 1 条）。
   词缀钩子一律用 hasMod(id) 判定，等效替换原 activeMod()===id，词境外行为不变 */
function activeMods() {
  if (!run) return [];
  if (run.realm && run.realm.mods && run.realm.mods.length) return run.realm.mods;
  var m = activeMod();
  return m ? [m] : [];
}
function hasMod(id) {
  return activeMods().indexOf(id) >= 0;
}

function startRun(mode, listIds, diffKey, explicitPool, rogueCfg, bannerExtra) {
  /* 出战入口兜底：清空/重建期间任何一行抛异常都不允许停在「无题无怪无横幅」的
     半渲染战斗页——回主页并提示（存档已由 persistNow 保住） */
  try { startRunCore(mode, listIds, diffKey, explicitPool, rogueCfg, bannerExtra); }
  catch (e) { noteError('startRun', e); goHomeSafe(); }
}
function startRunCore(mode, listIds, diffKey, explicitPool, rogueCfg, bannerExtra) {
  if (!buildEnc()) { showLoadFail(); return; }   /* 词库未加载：出不了题，给可恢复提示 */
  var diff = DIFFS[diffKey] || DIFFS.normal;
  var unitCtx = (rogueCfg || mode === 'review' || mode === 'srs' || mode === 'drill' || mode === 'expedition' || mode === 'dictation') ? null : resolveUnitCtx(listIds);
  var pool;
  if (explicitPool) pool = explicitPool.slice();
  else if (mode === 'review' || mode === 'drill' || mode === 'dictation') pool = buildReviewPool(listIds);
  else if (mode === 'plan') pool = buildPlanPool(listIds, unitCtx);
  else pool = buildPool(listIds);
  var maxHp = diff.hp + (save.upgrades.hp || 0) * 6;

  run = {
    mode: mode, listIds: listIds, diff: diff, diffKey: diffKey,
    pool: pool, stage: 1, stageSize: 6, killedInStage: 0, stageBonus: 0, bossStage: false, bossMod: '',
    kills: 0, answered: 0, correct: 0, combo: 0, maxCombo: 0,
    comboWords: [],   /* 当前连击串（r17）：连击 5/10/15 里程碑 fx 显示所连单词串 */
    hp: maxHp, maxHp: maxHp, shields: save.upgrades.shield || 0, hints: talentLv('sage'), hgStack: 0,
    coinsEarned: 0, reinforce: [], recent: [], records: [], recordsBy: {},
    monster: null, q: null, pendingRevenge: false, reviewTotal: 12,
    pet: save.pet || '', timerAdj: 0, hist: [], wrongTotal: 0, timeline: [],
    speakTotal: 0, speakPass: 0, speakErrStreak: 0, speakDisabled: false,   /* 听写·口语跟读统计 */
    willUsed: false, smiteN: 0, packId: '', expMods: null, expScore: 0,
    planQueue: (mode === 'plan' || mode === 'srs') ? pool.slice() : null,
    unitCtx: unitCtx || null, unitSet: null,
    pressure: 0
  };
  /* 词魂肉鸽：规则标记随局创建（须在 beginStage 之前就位，beginStage 按 run.rogue 分支） */
  if (rogueCfg) run.rogue = { talent: rogueCfg.talent, curse: rogueCfg.curse, chainN: 0, lastRoots: null, splash: 0 };
  runEpoch++;   /* 旧局的延时回调（记忆卡/追击/击杀链）从此全部过期 */
  if (mode === 'expedition') {
    var ex = planExpedition(listIds);   /* 当日种子词池 + 词缀 schedule，覆盖普通词池 */
    run.pool = ex.pool;
    run.listIds = ex.ids;
    run.expMods = ex.expMods;
  }
  if (run.unitCtx && run.unitCtx.words.length) {
    run.unitSet = {};
    run.unitCtx.words.forEach(function (x) { run.unitSet[x.w] = 1; });
  }
  if (mode === 'plan') {
    run.reviewTotal = pool.length;
  } else if (mode === 'srs') {
    run.reviewTotal = pool.length;   /* 今日待复习：词队列=到期词，一词一怪打完整队列 */
  } else if (mode === 'review' || mode === 'drill' || mode === 'dictation') {
    /* 普通复习/强化/听写按"本局词量"取题；小词池对决每词来两遍 */
    run.reviewTotal = explicitPool
      ? (pool.length < 4 ? pool.length * 2 : pool.length)
      : Math.min(Math.max(save.sessionSize || 10, pool.length ? 1 : 0), pool.length);
  }

  save.lastLists = listIds; save.lastDiff = diffKey; persist();
  if (mode === 'plan') { ensurePlanDay(); save.planDay.total = pool.length; persist(); }

  showScreen('scr-battle');
  /* 清空上一局残留的题目/怪物/特效：横幅期间旧题还挂在 DOM 上会被误点误读 */
  $('q-type').textContent = '';
  $('q-prompt').textContent = '';
  $('q-prompt').className = 'q-prompt';
  $('q-options').innerHTML = '';
  $('q-options').className = 'q-options';
  $('q-options').hidden = false;
  $('q-spell').hidden = true;
  $('q-speak').hidden = true;
  $('q-speak').innerHTML = '';
  $('q-memo').hidden = true;
  $('q-memo').innerHTML = '';
  $('q-scene').hidden = true;
  $('q-scene').textContent = '';
  $('btn-replay').hidden = true;
  $('btn-hint').hidden = true;
  $('btn-memo').hidden = true;
  spellState = null;
  $('monster-emoji').textContent = '';
  $('monster-emoji').className = 'monster-emoji';
  $('monster-name').textContent = '';
  $('monster-name').className = 'monster-name';
  $('monster-hp-fill').style.width = '0%';
  $('boss-mod').hidden = true;
  $('timer-fill').style.width = '100%';
  $('timer-fill').className = 'timer-fill';
  $('fx-layer').innerHTML = '';
  /* 视觉互动层复位：光环 canvas / 词根符文 / 蓄力 / 城堡裂纹火光 / BOSS 氛围 / 连击热浪 */
  cancelCharge();
  paintMonsterVisual(null);
  $('monster-figure').classList.remove('boss');
  $('monster-rune').hidden = true;
  $('btn-charge').hidden = true;
  $('pressure-wrap').classList.remove('dmg-1', 'dmg-2', 'dmg-3');
  Array.prototype.forEach.call($('castle-fx').querySelectorAll('.castle-smoke,.castle-spark'), function (n) { n.remove(); });
  castleSmokeOn = false;
  applyCastleVisual();   /* r21 城堡成长线：战斗页城堡按存档等级挂档位视觉 */
  $('scr-battle').classList.remove('boss-live', 'combo-heat-1', 'combo-heat-2', 'combo-heat-3');
  /* r18 新特效状态复位：边缘光晕档位 / 跨档脉冲定时器（光晕 + 徽章换挡两枚）/ BOSS 受击表情帧回正定时器 / 徽章去重缓存 */
  var glow0 = $('combo-glow');
  if (glow0) glow0.classList.remove('glow-1', 'glow-2', 'glow-3', 'pulse');
  if (comboGlowTimer) { clearTimeout(comboGlowTimer); comboGlowTimer = 0; }
  if (comboTierTimer) { clearTimeout(comboTierTimer); comboTierTimer = 0; }
  if (hitFaceTimer) { clearTimeout(hitFaceTimer); hitFaceTimer = 0; }
  updateHUD._lastCombo = 0;
  $('hero-emoji').textContent = (mode === 'adventure' || mode === 'endless' || mode === 'expedition') ? '🏰'
    : (mode === 'dictation' ? '🎧' : '🧙‍♂️');
  $('hero-hp-text').textContent = (mode === 'review') ? '📖 练习模式 · 不扣血'
    : (mode === 'plan' ? '🎯 今日计划 · 不扣血'
    : (mode === 'srs' ? '🧠 今日待复习 · 不扣血'
    : (mode === 'drill' ? '🔥 强化训练 · 不扣血'
    : (mode === 'dictation' ? '🎧 听写挑战 · 不扣血' : '🏰 城防 100%'))));
  updateHUD();
  BGM.stop();
  BGM.start('normal');

  if (mode === 'review') {
    applyTheme(0);
    showBanner('📖 复习开始！', '共 ' + run.reviewTotal + ' 只单词怪，不扣血放心练', function () { nextMonster(); }, 1500);
  } else if (mode === 'srs') {
    /* 间隔重复复习会话（r17）：答对晋升档位，答错降档——排程写回 save.srs 并落盘 */
    applyTheme(0);
    showBanner('🧠 今日待复习', '共 ' + run.reviewTotal + ' 词 · 答对晋升 / 答错降档 · 不扣血' + (bannerExtra ? '<br>' + bannerExtra : ''),
      function () { nextMonster(); }, 1800);
  } else if (mode === 'drill') {
    applyTheme(0);
    showBanner('🔥 错题强化训练', '专攻错题本 ' + run.reviewTotal + ' 题 · 不扣血', function () { nextMonster(); }, 1600);
  } else if (mode === 'plan') {
    applyTheme(0);
    var dueN = 0, freshN = 0;
    pool.forEach(function (x) { var m = save.mastery[x.w]; if (m && m.seen > 0) dueN++; else freshN++; });
    showBanner('🎯 今日学习计划', '复习 ' + dueN + ' 个到期词 · 新词 ' + freshN + ' 个 · 不扣血', function () { nextMonster(); }, 1700);
  } else if (mode === 'dictation') {
    applyTheme(0);
    if (save.settings.speak && !Rec.ok) toast('当前浏览器不支持语音识别，本局跟读不可用，按普通听写进行');
    showBanner('🎧 听写挑战', '共 ' + run.reviewTotal + ' 词 · ' +
      (save.settings.speak && Rec.ok ? '🎤 跟读开启：每题先出词面，按住麦克风读出来（需联网）'
        : (TTS.ok ? '全听音拼写，点击 🔊 可重听' : '当前无英文语音包，按首字母提示拼写')) + ' · 不扣血',
      function () { nextMonster(); }, 1700);
  } else {
    beginStage();
  }
}

function beginStage() {
  run.killedInStage = 0;
  run.enrage = false;
  if (run.rogue) {
    /* 词魂肉鸽：全局诅咒就是本局唯一词缀（不再叠 BOSS 随机词缀），
       第 6 关 BOSS 决战，普通关怪量 6→10 逐关递增 */
    run.bossStage = (run.stage >= ROGUE_STAGES);
    run.bossMod = '';
    run.stageSize = run.bossStage ? 1 : 5 + run.stage;
  } else if (run.mode === 'expedition') {
    var exSt = EXP_STAGES[Math.min(run.stage - 1, EXP_STAGES.length - 1)];
    run.bossStage = exSt.boss;
    run.bossMod = exSt.mod < 0 ? '' : (run.expMods || ['haste', 'rage'])[exSt.mod];
    run.stageSize = exSt.size;
  } else {
    run.bossStage = (run.mode === 'adventure' && run.stage % 5 === 0);
    run.bossMod = run.bossStage ? rnd(Object.keys(BOSS_MODS)) : '';
    run.stageSize = run.bossStage ? 1 : Math.max(4, save.sessionSize || 10);
  }
  markModSeen(run.bossMod);   /* 词缀图鉴：记下今天遭遇的词缀 */
  run.stageBonus = run.hgStack;  // 消耗沙漏
  run.hgStack = 0;

  if (run.pet === 'fairy' && run.mode === 'adventure' && run.pressure > 0) {
    addPressure(-5);
    fx('🧚 宠修城墙 压境-5%', 'good', 68, 60);
  }
  if (talentLv('medic') && combatLike() && run.pressure > 0) {
    addPressure(-3 * talentLv('medic'));
    fx('🧰 战地抢修 压境-' + (3 * talentLv('medic')) + '%', 'good', 68, 45);
  }

  var themeIdx = (run.stage - 1) % THEMES.length;
  applyTheme(themeIdx);
  updateHUD();
  BGM.start(run.bossStage ? 'boss' : 'normal');

  var theme = THEMES[themeIdx];
  var story = theme[3][run.stage % theme[3].length];
  if (run.bossStage) {
    Sfx.boss();
    if (run.rogue) {
      var rcB = ROGUE_CURSES[run.rogue.curse] || { desc: '' };
      var rcM = BOSS_MODS[run.rogue.curse] || { icon: '💀', name: '' };
      showBanner('⚠️ 第 ' + run.stage + ' 关 · 词魂 BOSS 战',
        rcM.icon + ' 全局诅咒「' + rcM.name + '」仍在生效<br>' + theme[1] + ' · ' + story,
        function () { nextMonster(); }, 2200);
    } else {
      var mod = BOSS_MODS[run.bossMod];
      showBanner('⚠️ 第 ' + run.stage + ' 关 · BOSS 战',
        mod.icon + ' ' + mod.name + '：' + mod.desc + '<br>' + theme[1] + ' · ' + story,
        function () { nextMonster(); }, 2100);
    }
  } else if (run.bossMod) {
    var em = BOSS_MODS[run.bossMod];   /* 远征精英关：整关带词缀，先读效果再开打 */
    showBanner('⚠️ 第 ' + run.stage + ' 关 · 精英来袭',
      em.icon + ' ' + em.name + '：' + em.desc + '<br>' + theme[1] + ' · ' + story,
      function () { nextMonster(); }, 2100);
  } else {
    var sub = story + (run.stage === 1 ? '<br>敌军已兵临城下，快速答对击退他们！' : '');
    showBanner('第 ' + run.stage + ' 关 · ' + theme[1], sub, function () { nextMonster(); }, 1500);
  }
}

function spawnMonster() {
  var boss = run.bossStage;
  var hp;
  if (run.poison) hp = 1;   /* 噩梦关卡：真实血量在出题时按毒词掌握度反向换算 */
  else if (boss) hp = run.stage >= 15 ? 4 : 3;
  else {
    var tough = (run.mode === 'endless') ? run.kills >= 12 : (run.mode === 'expedition' ? run.stage >= 2 : run.stage >= 6);
    hp = (combatLike() && tough && Math.random() < 0.25) ? 2 : 1;
  }
  if (run.realm) hp = Math.max(1, Math.round(hp * run.realm.monhp));   /* 词境参数：怪物血量倍率（0.5~3.0） */
  var pick = boss ? rnd(BOSSES) : rnd(MONSTERS);
  /* 词魂肉鸽·词根法师：上一只怪被击杀时溅射，本怪入场 -1 血（至少 1） */
  if (run.rogue && run.rogue.splash) {
    run.rogue.splash = 0;
    hp = Math.max(1, hp - 1);
    fx('🔥 词根溅射：本怪入场 -1 血', 'good', 25, 20);
  }  run.monster = { emoji: pick[0], name: pick[1], hp: hp, maxHp: hp, boss: boss, hpSet: !run.poison,
    shield: hasMod('ward') ? 1 : 0 };   /* 石肤词缀：怪物带 1 层护盾 */
  var me = $('monster-emoji');
  me.textContent = pick[0];
  me.className = 'monster-emoji' + (boss ? ' boss boss-enter' : '');
  var fig = $('monster-figure');
  fig.classList.toggle('boss', boss);
  $('scr-battle').classList.toggle('boss-live', boss);
  if (boss) {
    /* BOSS 登场：从天而降砸落 + 冲击环 + 轻震 + 低音鼓点 + 名牌压入，存在感拉满。
       收尾定时器带怪物身份守卫（r18）：肉鸽溅射/残血连杀可能在 800ms 内换怪，
       不能把「下一只怪」刚挂上的 boss-enter/名牌入场动画误摘掉 */
    shakeApp(true);
    Sfx.tone(90, .22, 'square', 0, .08);
    var mon0 = run.monster;
    setTimeout(function () {
      if (run && run.monster === mon0 && run.monster.boss) { ringAtMonster(false); shakeApp(true); }
    }, 380);
    setTimeout(function () {
      if (!run || run.monster !== mon0) return;
      var cur = $('monster-emoji');
      if (cur && cur.classList.contains('boss-enter')) cur.classList.remove('boss-enter');
      var nm = $('monster-name');
      if (nm) nm.classList.remove('name-enter');
    }, 900);
  }
  paintMonsterVisual({ boss: boss, hp: hp, pos: '', lv: 0 });   /* 先画基础环，出题后按词性/掌握度重绘 */
  $('monster-name').textContent = run.poison ? ('☠️ ' + pick[1])
    : pick[1] + (boss ? '' : ' · Lv.' + Math.max(1, Math.floor((run.mode === 'endless' ? run.kills : run.stage * 2) / 2)));
  $('monster-name').className = boss ? 'monster-name boss-name name-enter' : 'monster-name';
  var modEl = $('boss-mod');
  if (boss && run.bossMod) {
    var bm = BOSS_MODS[run.bossMod];
    modEl.innerHTML = bm.icon + ' ' + bm.name;
    modEl.title = bm.desc;
    modEl.hidden = false;
  } else if (run.poison && run.poisonAffix && BOSS_MODS[run.poisonAffix]) {
    var pm = BOSS_MODS[run.poisonAffix];
    modEl.innerHTML = pm.icon + ' ' + pm.name;
    modEl.title = pm.desc + '（挑战码词缀）';
    modEl.hidden = false;
  } else if (run.realm && run.realm.mods.length) {
    var rmTxt = '', rmTip = '';
    run.realm.mods.forEach(function (mid) {
      var rm = BOSS_MODS[mid];
      if (!rm) return;
      rmTxt += (rmTxt ? ' + ' : '') + rm.icon + ' ' + rm.name;
      rmTip += (rmTip ? '；' : '') + rm.name + '：' + rm.desc;
    });
    modEl.innerHTML = rmTxt;
    modEl.title = rmTip + '（词境词缀）';
    modEl.hidden = !!rmTxt ? false : true;
  } else if (run.rogue && run.rogue.curse && BOSS_MODS[run.rogue.curse]) {
    var rogM = BOSS_MODS[run.rogue.curse];
    modEl.innerHTML = rogM.icon + ' ' + rogM.name;
    modEl.title = '全局诅咒：' + (ROGUE_CURSES[run.rogue.curse] ? ROGUE_CURSES[run.rogue.curse].desc : rogM.desc);
    modEl.hidden = false;
  } else {
    modEl.hidden = true;
  }
  updateHUD();
}

function nextMonster() {
  try {
    if (!run || run.ended) return;
    spawnMonster();
    askNext(false, null);
  } catch (e) { noteError('nextMonster', e); recoverBattle(); }
}

function askNext(sameWord, avoidType) {
  if (!run || run.ended) return;
  var word;
  if (sameWord && run.q) {
    word = run.q.word;
  } else {
    word = pickWord();
  }
  /* 噩梦关卡：怪物血量按出题者对该词的掌握度反向换算（lv 越低怪越硬） */
  if (run.poison && run.monster && !run.monster.hpSet) {
    var lv = (run.poison.lvMap && run.poison.lvMap[word.w] !== undefined) ? run.poison.lvMap[word.w] : 0;
    var php = Math.max(1, Math.min(4, 5 - lv));
    run.monster.hp = php;
    run.monster.maxHp = php;
    run.monster.hpSet = true;
    run.monster.word = word.w;
    fx('☠️ 硬度 ' + php, 'bad', 25, 18);
    updateHUD();
  }
  var question = buildQuestion(word, avoidType);
  if (sameWord) question.retries = (run.q ? run.q.retries : 0) + 1;
  run.q = question;
  paintMonsterVisual(monsterTraitOpts());   /* 词性光环 + 血量角 + 掌握度热度（出题词定了才画） */
  renderQuestion();
}
function renderQuestion() {
  var q = run.q;
  /* 移开按钮焦点：避免按 Enter/空格 误触发上一个点过的按钮。
     但不落地到 BODY（混合设备键盘锚点丢失，r14 焦点管理专项）——
     blur 后把焦点交给战斗屏容器（tabindex=-1，不进 Tab 序、Enter/空格无默认行为） */
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  try { $('scr-battle').focus({ preventScroll: true }); } catch (e) { try { $('scr-battle').focus(); } catch (e2) {} }
  $('q-type').textContent = (run.mode === 'dictation' && q.type === 'spell'
    ? (TTS.ok ? '🎧 听音拼写（点击 🔊 重听）' : '🎧 听音拼写 · 无语音包，首字母提示')
    : TYPE_LABEL[q.type]) + (q.isRevenge ? ' 　😈 复仇怪兽来袭！' : '');
  /* 词魂肉鸽·复仇骑士：复仇怪现身即倒戈，替你击退敌军 */
  if (run.rogue && run.rogue.talent === 'knight' && q.isRevenge && q.retries === 0) {
    addPressure(-10);
    fx('🛡️ 复仇怪倒戈！压境 -10%', 'good', 50, 38);
  }
  $('monster-rune').hidden = true;   /* 词根符文只在答题后揭示 */
  $('btn-charge').hidden = !combatLike();   /* 蓄力一击：仅守城类模式 */
  $('q-options').innerHTML = '';
  $('q-options').className = 'q-options';
  $('q-spell').hidden = true;
  $('q-options').hidden = false;
  $('btn-replay').hidden = q.type !== 'listen' && !(run.mode === 'dictation' && q.type === 'spell' && TTS.ok);
  $('btn-hint').hidden = true;
  $('btn-hint').disabled = run.hints <= 0;
  $('hint-count').textContent = run.hints;
  /* 沉默词缀：提示卡被封印 */
  var silenced = hasMod('silence');
  if (silenced) { $('btn-hint').disabled = true; $('btn-spell-hint').disabled = true; }

  /* 记忆提示（词根 + 图像）：有内容才显示按钮，每题重置 */
  var memo = memoOf(q.word.w);
  $('q-memo').hidden = true;
  $('btn-memo').hidden = silenced || !(memo.emoji || memo.code);
  var memoHtml = '';
  if (memo.emoji) memoHtml += '<span class="memo-emoji">' + memo.emoji + '</span>';
  var body = '';
  if (memo.code) body += '<div class="memo-code">🔑 ' + memo.code + '</div>';
  if (memo.fam.length) body += '<div class="memo-fam">👨‍👩‍👧 同根词：' + memo.fam.join(' · ') + '</div>';
  if (!memo.code && !memo.fam.length) body = '<div class="memo-code">🖼️ 图像联想记忆</div>';
  memoHtml += '<span class="memo-body">' + body + '</span>';
  $('q-memo').innerHTML = memoHtml;

  /* 词景（r17）：题面自动展示 2-3 元素 emoji 场景——但只在词面/词音已暴露的题型
     （看英选中/听音/跟读/听写）出现；c2e 与拼写题的词是答案，场景会泄题，
     保持隐藏（要看图像走 🔍 记忆提示按钮，玩家主动 opting in）。
     沉默词缀 🔕 封印一切记忆提示——词景同属提示通道，一并封印。 */
  var sceneEl = $('q-scene');
  var sceneVisible = !silenced && (q.type === 'e2c' || q.type === 'listen' ||
    (run.mode === 'dictation' && (TTS.ok || speakPhaseOn(q))));
  if (sceneVisible) {
    var sc = sceneOf(q.word.w);
    if (sc) {
      sceneEl.textContent = sc;
      sceneEl.title = '词景联想';   /* 不含词面：听音题 hover 提示不得泄露答案拼写 */
      sceneEl.hidden = false;
    } else sceneEl.hidden = true;
  } else sceneEl.hidden = true;

  var prompt = $('q-prompt');
  prompt.className = 'q-prompt';

  if (q.type === 'c2e') {
    prompt.textContent = q.word.m;
  } else if (q.type === 'e2c') {
    prompt.textContent = q.word.w;
  } else if (q.type === 'listen') {
    prompt.innerHTML = '🔊';
    prompt.className = 'q-prompt listen-prompt';
    setTimeout(function () { if (run && run.q === q) TTS.speak(q.word.w, true); }, 350);
  } else {
    if (run.mode === 'dictation' && speakPhaseOn(q)) {
      /* 口语跟读：每题先出词面，按住麦克风读出来判分（判不过可重说或改用拼写） */
      prompt.textContent = q.word.w;
      prompt.className = 'q-prompt speak-prompt';
      $('q-options').hidden = true;
      $('q-spell').hidden = true;
      renderSpeakPhase();
    } else {
      /* 听写挑战：有语音包=纯听音拼写（题面只留 🔊）；无语音包降级为首字母提示拼写 */
      if (run.mode === 'dictation') {
        if (TTS.ok) {
          prompt.innerHTML = '🔊';
          prompt.className = 'q-prompt listen-prompt';
          setTimeout(function () { if (run && run.q === q) TTS.speak(q.word.w, true); }, 350);
        } else {
          prompt.textContent = q.word.m + '　（首字母：' + q.word.w.charAt(0).toUpperCase() + '…）';
        }
      } else {
        prompt.textContent = q.word.m;
      }
      $('q-options').hidden = true;
      $('q-spell').hidden = false;
      $('btn-spell-hint').disabled = run.hints <= 0 || hasMod('silence');
      renderSpell();
    }
  }

  if (q.type === 'c2e' || q.type === 'e2c' || q.type === 'listen') {
    q.options.forEach(function (opt, i) {
      var b = document.createElement('button');
      b.className = 'q-opt';
      b.innerHTML = '<i class="key-num">' + (i + 1) + '</i>' + opt;
      b.onclick = function () { onChoice(i, b); };
      $('q-options').appendChild(b);
    });
    if (run.hints > 0) $('btn-hint').hidden = false;
    /* 迷雾词缀：开题前 2 秒选项被雾遮住，硬猜有风险，先想词根再等雾散 */
    if (hasMod('fog')) {
      $('q-options').classList.add('fogged');
      var fogSeq = runEpoch;
      setTimeout(function () {
        if (!run || runEpoch !== fogSeq) return;
        var el = $('q-options');
        if (el && !(run.q && run.q.locked)) el.classList.remove('fogged');
      }, 2000);
    }
  }

  startTimer(perQuestionSec() * typeTimeFactor(q.type));
}

/* ---------- 拼写题 ---------- */
var spellState = null;

function renderSpell() {
  var q = run.q;
  spellState = { picked: [], hinted: [] };
  var slots = $('spell-slots');
  slots.innerHTML = '';
  for (var i = 0; i < q.word.w.length; i++) {
    var s = document.createElement('div');
    s.className = 'spell-slot';
    slots.appendChild(s);
  }
  var chips = $('spell-chips');
  chips.innerHTML = '';
  q.shuffled.forEach(function (ch, idx) {
    var b = document.createElement('button');
    b.className = 'spell-chip';
    b.textContent = ch;
    b.onclick = function () { tapChip(idx); };
    chips.appendChild(b);
  });
  updateSpellUI();
}

function updateSpellUI() {
  var q = run.q;
  var slots = $('spell-slots').children;
  for (var i = 0; i < slots.length; i++) {
    slots[i].textContent = spellState.picked[i] !== undefined ? q.shuffled[spellState.picked[i]] : '';
    slots[i].className = 'spell-slot' + (spellState.hinted.indexOf(i) >= 0 ? ' hinted' : '');
  }
  var chips = $('spell-chips').children;
  for (var j = 0; j < chips.length; j++) {
    chips[j].className = 'spell-chip' + (spellState.picked.indexOf(j) >= 0 ? ' used' : '');
  }
  $('btn-spell-submit').disabled = spellState.picked.length !== q.word.w.length;
}

function tapChip(idx) {
  if (!run || !run.q || run.q.locked || run.q.type !== 'spell') return;
  if (spellState.picked.indexOf(idx) >= 0) return;
  if (spellState.picked.length >= run.q.word.w.length) return;
  spellState.picked.push(idx);
  Sfx.tone(600 + spellState.picked.length * 40, .05, 'sine', 0, .04);
  updateSpellUI();
}
function spellBack() {
  if (!run || !run.q || run.q.locked || run.q.type !== 'spell' || !spellState) return;
  spellState.picked.pop();
  updateSpellUI();
}
function spellHint() {
  if (!run || !run.q || run.q.locked || run.q.type !== 'spell' || !spellState) return;
  if (run.hints <= 0) return;
  if (hasMod('silence')) { toast('🔕 沉默词缀：提示被封印！'); return; }
  var q = run.q;
  var need = q.word.w[spellState.picked.length];
  for (var i = 0; i < q.shuffled.length; i++) {
    if (spellState.picked.indexOf(i) < 0 && q.shuffled[i] === need) {
      spellState.hinted.push(spellState.picked.length);
      spellState.picked.push(i);
      run.hints--;
      $('btn-spell-hint').disabled = run.hints <= 0;
      $('hint-count').textContent = run.hints;
      Sfx.coin();
      updateSpellUI();
      return;
    }
  }
}
function submitSpell() {
  if (!run || !run.q || run.q.locked || run.q.type !== 'spell' || !spellState) return;
  var q = run.q;
  if (spellState.picked.length !== q.word.w.length) return;
  var str = spellState.picked.map(function (i) { return q.shuffled[i]; }).join('');
  if (str === q.word.w) {
    resolve(true);
  } else {
    resolve(false);
  }
}

/* ---------- 听写挑战 · 口语跟读（说出来才算学会） ----------
   跟读开关在听写出战设置（记忆于存档 settings.speak）。开启后每题先出词面：
   按住麦克风（Web Speech Recognition，en-US）读出单词——编辑距离相似度 ≥0.8 或
   整词命中判过 → resolve(true) 正常进入 SRS 记忆流程并标记 answeredVia='speak'；
   判不过给出识别内容与正确发音，可重说或改用拼写。跟读结果进结算（跟读 N/通过 M）。
   兼容底线：不支持 SpeechRecognition / 连续 3 次识别不可用或无权限 → toast 说明并
   本局自动关闭跟读（speakDisabled），答题流程完全不受影响；识别需联网（浏览器内置语音服务）。 */
var speakSess = null;          /* 当前跟读会话标记 */
var speakPausedLeftMs = 0;     /* 聆听期间冻结的答题剩余毫秒（同接力弹层的 deadline 冻结） */

function speakPhaseOn(q) {
  return !!(run && run.mode === 'dictation' && save.settings.speak && Rec.ok &&
    !run.speakDisabled && q && q.type === 'spell' && q.retries === 0 && /^[a-z]+$/.test(q.word.w));
}
function renderSpeakPhase() {
  var q = run.q;
  $('q-type').textContent = '🎤 跟读：大声说出这个单词';
  var el = $('q-speak');
  el.hidden = false;
  el.innerHTML = '<button class="btn btn-primary btn-big speak-mic" id="btn-speak-hold">🎤 按住说话</button>' +
    '<div class="speak-status" id="speak-status">看词面，按住麦克风大声读出来！</div>';
  TTS.speak(q.word.w, true);   // 出词面时先示范一遍正确发音，照着读
  var mic = $('btn-speak-hold');
  var down = false;
  mic.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (down || (speakSess && speakSess.active)) return;
    down = true;
    speakBegin();
  });
  var up = function () { if (!down) return; down = false; speakEndHold(); };
  mic.addEventListener('pointerup', up);
  mic.addEventListener('pointercancel', up);
  mic.addEventListener('pointerleave', up);
}
function speakBegin() {
  if (!run || !run.q || run.q.locked || run.ended) return;
  var q = run.q;
  if (speakSess && speakSess.active) return;
  var mic = $('btn-speak-hold'), st = $('speak-status');
  speakPauseTimer();   // 聆听期间冻结 deadline（松开后按剩余时间续跑）
  if (mic) { mic.classList.add('listening'); mic.textContent = '🎙️ 正在聆听…松开结束'; }
  if (st) st.textContent = '🎙️ 正在聆听…请大声读出「' + q.word.w + '」';
  var seq = runEpoch;
  speakSess = { active: true };
  Rec.hold(q.word.w, function (res, heard, sim) {
    speakSess = null;
    if (!run || run.ended || runEpoch !== seq || run.q !== q || q.locked) return;
    speakResumeTimer();
    handleSpeakResult(res, heard, sim);
  });
}
function speakEndHold() {
  if (speakSess && speakSess.active) Rec.holdStop();
}
function speakPauseTimer() {
  if (run && run.q && !run.q.locked && timerRAF && timerEnd > 0) {
    speakPausedLeftMs = Math.max(0, timerEnd - performance.now());
    stopTimer();
  }
}
function speakResumeTimer() {
  if (!run || run.ended || !run.q || run.q.locked) { speakPausedLeftMs = 0; return; }
  if (speakPausedLeftMs > 0) {
    timerEnd = performance.now() + speakPausedLeftMs;
    speakPausedLeftMs = 0;
    if (timerEnd > performance.now()) { lastTickT = 0; tick(); }
  }
}
function handleSpeakResult(res, heard, sim) {
  var q = run.q;
  if (!q) return;
  var mic = $('btn-speak-hold'), st = $('speak-status');
  if (res === 'ok') {
    if (!q.speakCounted) { q.speakCounted = true; run.speakTotal++; }
    run.speakPass++;
    q.answeredVia = 'speak';
    save.stats.speakOk = (save.stats.speakOk || 0) + 1;
    if (mic) { mic.classList.remove('listening'); mic.disabled = true; mic.textContent = '✅ 发音通过！'; }
    if (st) st.textContent = '✅ 发音通过（相似度 ' + Math.round(sim * 100) + '%）！进入记忆流程…';
    Sfx.correct(run.combo + 1);
    Confetti.burst(20);
    var seq = runEpoch;
    setTimeout(function () {
      if (!run || run.ended || runEpoch !== seq || run.q !== q || q.locked) return;
      resolve(true);   // 判过 → 正常进入 SRS 记忆流程（击杀/掌握度/间隔重复照常）
    }, 550);
    return;
  }
  /* 判不过/识别失败：重置麦克风，给出识别内容与正确发音，可重说或改用拼写 */
  if (mic) { mic.classList.remove('listening'); mic.textContent = '🎤 按住说话'; }
  if (res === 'err') {
    run.speakErrStreak = (run.speakErrStreak || 0) + 1;
    if (run.speakErrStreak >= 3) {
      run.speakDisabled = true;   // 连续 3 次不可用：本局自动关闭跟读，答题流程不受影响
      toast('🎙️ 语音识别连续失败，本局跟读已自动关闭，改用拼写作答（答题流程不受影响）');
      speakToFallback();
      return;
    }
    if (st) st.textContent = '🎙️ 没有听清/识别不可用（' + run.speakErrStreak + '/3），请再试一次或改用拼写（需联网）';
  } else {
    if (st) {
      st.innerHTML = '🤔 听到的是「<span class="heard">' + realmEsc(heard || '…') + '</span>」· 正确发音：<b>' +
        realmEsc(q.word.w) + '</b>' + (q.word.m ? '（' + realmEsc(q.word.m) + '）' : '');
    }
    TTS.speak(q.word.w, true);   // 判不过：读一遍正确发音
  }
  if (st) {
    var acts = document.createElement('div');
    acts.className = 'speak-actions';
    var bRetry = document.createElement('button');
    bRetry.className = 'btn btn-tiny btn-primary';
    bRetry.textContent = '🔁 重说';
    bRetry.onclick = function () { renderSpeakPhase(); };
    var bSpell = document.createElement('button');
    bSpell.className = 'btn btn-tiny';
    bSpell.textContent = '⌨️ 改用拼写';
    bSpell.onclick = speakToFallback;
    acts.appendChild(bRetry);
    acts.appendChild(bSpell);
    st.appendChild(acts);
  }
}
/* 改用拼写：退出跟读面板，回到听写常规拼写出题形态（词面撤下，防止照抄） */
function speakToFallback() {
  var q = run.q;
  if (!q || q.locked) return;
  speakSess = null;
  $('q-speak').hidden = true;
  $('q-speak').innerHTML = '';
  $('q-type').textContent = TTS.ok ? '🎧 听音拼写（点击 🔊 重听）' : '🎧 听音拼写 · 无语音包，首字母提示';
  var prompt = $('q-prompt');
  prompt.className = 'q-prompt';
  if (TTS.ok) {
    prompt.innerHTML = '🔊';
    prompt.className = 'q-prompt listen-prompt';
    setTimeout(function () { if (run && run.q === q && !q.locked) TTS.speak(q.word.w, true); }, 200);
  } else {
    prompt.textContent = q.word.m + '　（首字母：' + q.word.w.charAt(0).toUpperCase() + '…）';
  }
  $('q-spell').hidden = false;
  $('btn-spell-hint').disabled = run.hints <= 0 || hasMod('silence');
  renderSpell();
  speakResumeTimer();   // 聆听冻结的剩余时长继续走
}

/* ---------- 选择题 ---------- */
function onChoice(i, btn) {
  if (!run || !run.q || run.q.locked) return;
  var q = run.q;
  if (i === q.answer) {
    btn.classList.add('correct');
    $('q-options').classList.add('locked');
    resolve(true);
  } else {
    if (q.type === 'c2e' || q.type === 'listen') {
      save.confuse[q.word.w] = save.confuse[q.word.w] || {};
      save.confuse[q.word.w][q.options[i]] = (save.confuse[q.word.w][q.options[i]] || 0) + 1;
    }
    btn.classList.add('wrong');
    $('q-options').classList.add('locked');
    var correctBtn = $('q-options').children[q.answer];
    /* .reveal（r15 手感）：状态色/✓ 标记立即到位（色弱冗余信号不延迟），强调弹跳
       延迟 200ms 再播——「我错了」和「正确的是它」两拍分开（CSS revealPop） */
    if (correctBtn) correctBtn.classList.add('correct', 'reveal');
    resolve(false);
  }
}

function useHint() {
  if (!run || !run.q || run.q.locked || run.hints <= 0) return;
  if (hasMod('silence')) { toast('🔕 沉默词缀：提示被封印！'); return; }
  var q = run.q;
  if (q.type !== 'c2e' && q.type !== 'e2c' && q.type !== 'listen') return;
  var wrongIdx = [];
  q.options.forEach(function (o, i) { if (i !== q.answer) wrongIdx.push(i); });
  shuffle(wrongIdx).slice(0, 2).forEach(function (i) {
    var b = $('q-options').children[i];
    if (b) b.classList.add('dim');
  });
  run.hints--;
  $('hint-count').textContent = run.hints;
  $('btn-hint').disabled = run.hints <= 0;
  if (run.hints <= 0) $('btn-hint').hidden = true;
  Sfx.coin();
  updateHUD();
}

/* ========================= 计时器 + 大军压境 ========================= */
var timerRAF = null, timerEnd = 0, timerDur = 1, lastTickT = 0;
var tickLastPct = -1;      /* r15：timer-fill 宽度量化去重的上次写入值（-1=强制写） */
var comboTierTimer = null; /* r15：连击换挡徽章重脉冲的摘除定时器 */
var comboGlowTimer = null; /* r18：连击边缘光晕跨档单发脉冲的摘除定时器 */

function addPressure(n) {
  if (!run || run.ended) return;
  if (n > 0 && run.realm && run.realm.castle !== 1) n = n * run.realm.castle;   /* 词境参数：城防血量倍率（0.5~2.0），只放大敌方推进 */
  if (n < 0) {
    run.pressure = Math.max(0, run.pressure + n);
    /* r15 修正：回落同步降警示档——否则一旦到过 90，warnTier 恒为 3，
       击退后再涨过 70/90 不会重新报警（与本段注释承诺矛盾） */
    run.warnTier = run.pressure >= 90 ? 3 : (run.pressure >= 70 ? 2 : (run.pressure >= 50 ? 1 : 0));
    updateHUD();
    return;
  }
  run.pressure = Math.min(100, run.pressure + n);
  updatePressureHud(false);   /* r15：creep 每帧 +0.0x% 走轻路径，不再整帧刷全 HUD */
  /* 失血警示层次（r15）：50 过半（只变色阶）→ 70 吃紧（声画双警示）→ 90 危急
     （急促三连音）。抬档瞬间触发；答对击退回落后再涨过阈值会重新报警。
     城堡裂纹/火光分档照旧由 updateCastleViz 的 dmg-1/2/3 管理，两层互补 */
  var t = run.pressure >= 90 ? 3 : (run.pressure >= 70 ? 2 : (run.pressure >= 50 ? 1 : 0));
  if (t > (run.warnTier || 0)) {
    if (t === 2) {
      fx('⚠️ 城防吃紧！', 'bad', 50, 14);
      Sfx.tone(523, .12, 'square', 0, .05);
      Sfx.tone(392, .18, 'square', .13, .05);
    } else if (t === 3) {
      fx('🚨 城防危急！', 'bad', 50, 14);
      Sfx.tone(784, .1, 'square', 0, .06);
      Sfx.tone(784, .1, 'square', .13, .06);
      Sfx.tone(988, .18, 'square', .26, .06);
    }
  }
  run.warnTier = t;
  if (run.pressure >= 100) {
    /* 不灭意志天赋：每局一次，城破瞬间稳住城墙 */
    if (talentLv('will') && !run.willUsed) {
      run.willUsed = true;
      run.pressure = 70;
      run.warnTier = 2;   /* 回落到 70：警示档同步（此后再破 90 仍会急促三连音报警） */
      updateHUD();
      fx('🕯️ 不灭意志！城墙稳住了！', 'good', 50, 30);
      toast('🕯️ 天赋「不灭意志」触发：压境回落到 70%');
      return;
    }
    stopTimer();
    shakeApp();
    fxScreenVignette(true);
    fx('💥 城墙失守！', 'bad', 50, 30);
    setTimeout(safe(function () { if (run && !run.ended) endRun('overrun'); }, 'overrun'), 700);
  }
}

var timerPendingSec = 0;   /* 接力弹层/页面后台暂停期间出的新题：先存时长不起算 deadline，续跑时再开始倒计时 */
function startTimer(sec) {
  stopTimer();
  timerDur = sec * 1000;
  lastTickT = 0;
  tickLastPct = -1;   /* 新题从满条起算：首帧强制写宽度（r15 量化去重标记复位） */
  /* 战斗页接力弹层暂停中（或页面切后台）：题面照常渲染，但不设 deadline（设了会按墙钟逼近，
     长暂停后一关闭/回前台就立刻超时）——时长暂存，relayResumeBattleTimer / 后台恢复补偿续跑时起算 */
  if (relayTimerSuppressed() || hiddenBattlePaused) { timerPendingSec = sec; timerEnd = 0; return; }
  timerPendingSec = 0;
  timerEnd = performance.now() + timerDur;
  tick();
}
function tick() {
  try {
    var now = performance.now();
    var dt = lastTickT ? Math.min(0.5, (now - lastTickT) / 1000) : 0;
    lastTickT = now;
    var left = timerEnd - now;
    var r = Math.max(0, left / timerDur);
    var f = $('timer-fill');
    /* r15 低端机不卡帧：宽度写按 0.25% 步进去重（fill 自带 .1s linear 过渡补间，
       视觉无差）——答题循环里 rAF 链每帧 60Hz 的 style.width 布局触发降到 ~25Hz 峰值。
       状态类（warn/danger）照旧每帧比对，变了立即切换 */
    var cls = 'timer-fill' + (r < 0.2 ? ' danger' : (r < 0.45 ? ' warn' : ''));
    if (f.className !== cls) f.className = cls;
    var pct = r * 100;
    if (tickLastPct < 0 || Math.abs(pct - tickLastPct) >= 0.25 || (pct === 0 && tickLastPct !== 0)) {
      f.style.width = pct + '%';
      tickLastPct = pct;
    }
    /* 大军压境：答题期间敌军持续推进，关卡越高推得越快 */
    if (run && (run.mode === 'adventure' || run.mode === 'endless' || run.mode === 'expedition') && run.q && !run.q.locked && run.pressure < 100) {
      var creep = run.mode === 'endless' ? 0.5 + run.kills * 0.04 : 0.45 + (run.stage - 1) * 0.07;
      addPressure(creep * dt);
    }
    if (run && run.pressure >= 100) { timerRAF = null; return; }
    if (left <= 0) { timerRAF = null; onTimeout(); return; }
    timerRAF = requestAnimationFrame(tick);
  } catch (e) {
    /* rAF 链条绝不允许无声断掉：断掉=超时永不触发=题目永久答不动 */
    stopTimer();
    noteError('tick', e);
    setTimeout(scheduleRecover, 0);
  }
}
function stopTimer() {
  if (timerRAF) cancelAnimationFrame(timerRAF);
  timerRAF = null;
}
function onTimeout() {
  try {
    if (!run || !run.q || run.q.locked) return;
    var q = run.q;
    if (q.type === 'c2e' || q.type === 'e2c' || q.type === 'listen') {
      $('q-options').classList.add('locked');
      var cb = $('q-options').children[q.answer];
      if (cb) cb.classList.add('correct', 'reveal');   /* 超时揭示同样走延迟强调（r15） */
    }
    resolve(false, true);
  } catch (e) { noteError('onTimeout', e); recoverBattle(); }
}

/* ========================= 判定 & 战斗流程 ========================= */
function record(word) {
  if (!run.recordsBy[word.w]) {
    /* st0 = 该词在本局第一次被问到时的 SRS 档位快照（r18）：
       结算「⬆️晋升/⬇️降档」chips 按「局首档 → 收局档」的净变化计数，
       才能正确处理「同词先错后对」（重考答对回到/超过局首档，不是降档）。
       null = 本局首问前尚未入间隔重复（视为新词档 0 的基线）。 */
    var srs0 = save.srs && save.srs[word.w];
    var r = { w: word.w, m: word.m, ok: 0, wrong: 0,
      st0: srs0 ? (srs0.st | 0) : null };
    run.recordsBy[word.w] = r;
    run.records.push(r);
  }
  return run.recordsBy[word.w];
}

/* resolve 是主战斗链的总闸：锁题→掌握度→unit推进→击杀→续问，原先零保护，
   任一步抛异常（典型：脏档使 getM 给字符串属性赋值）就把玩家冻在
   「题已锁、表已停、无提示无恢复」的半渲染战斗页。这里整链兜底。 */
function resolve(ok, timedOut) {
  if (!run || !run.q || run.q.locked) return;
  try { resolveCore(ok, timedOut); }
  catch (e) { noteError('resolve', e); recoverBattle(); }
}
function resolveCore(ok, timedOut) {
  if (!run || !run.q || run.q.locked) return;
  var q = run.q;
  q.locked = true;
  stopTimer();
  cancelCharge();               /* 答题已锁定：进行中的蓄力作废 */
  $('btn-charge').hidden = true;
  var fogEl = $('q-options');   /* 迷雾词缀：作答即散雾，保证对错答案看得清 */
  if (fogEl) fogEl.classList.remove('fogged');
  run.answered++;
  bumpToday();
  logAnswer(ok);

  var word = q.word;
  var rec = record(word);
  updateMastery(word.w, ok, q.retries > 0);
  /* 词魂肉鸽·词根法师：先取上一题的词根作连锁参照，再记录本题词根 */
  var roguePrevRoots = null;
  if (run.rogue) {
    roguePrevRoots = run.rogue.lastRoots;
    var rpCur = parseCode(word.w);
    run.rogue.lastRoots = (rpCur && rpCur.roots) ? rpCur.roots.slice(0, 3) : [];
  }
  checkUnitAdvance();

  run.recent.push(word.w);
  if (run.recent.length > 3) run.recent.shift();

  /* 自适应难度：近 8 题正确率高则悄悄收紧时限，吃力则放宽 */
  run.hist.push(ok ? 1 : 0);
  if (run.hist.length > 8) run.hist.shift();
  if (run.hist.length >= 6) {
    var rate = run.hist.reduce(function (a, b) { return a + b; }, 0) / run.hist.length;
    if (rate >= 0.8) run.timerAdj = Math.max(-2, (run.timerAdj || 0) - 0.4);
    else if (rate <= 0.5) run.timerAdj = Math.min(2, (run.timerAdj || 0) + 0.4);
  }

  /* 贪婪词缀：金币 +50% 的代价——每答 1 题敌军压境 +2% */
  if (hasMod('greed') && combatLike()) addPressure(2);

  if (ok) {
    run.correct++;
    run.combo++;
    run.comboWords.push(word.w);   /* 连击串：里程碑 fx 展示「这些词连在一起」 */
    if (hasMod('curse') && run.combo > 3) run.combo = 3;   /* 诅咒词缀：连击封顶 3 连 */
    run.maxCombo = Math.max(run.maxCombo, run.combo);
    rec.ok++;
    run.timeline.push({ ok: 1, combo: run.combo });   /* 结算页节奏图数据 */
    addXp(2);
    /* 噩梦毒池：按实际作答的词记攻克——怪物血量>1 时题目会在毒词池随机轮转，
       若等 killMonster 只记怪物首题绑定的词，战报/成绩码会漏记后答对的毒词 */
    if (run.poison && run.poison.words.indexOf(word.w) >= 0) {
      run.poisonCleared[word.w] = true;
    }

    save.stats.maxCombo = Math.max(save.stats.maxCombo, run.combo);
    bumpTask('q_correct');
    if (q.type === 'spell' && q.answeredVia !== 'speak') { save.stats.spellOk++; bumpTask('spell_ok'); }   /* 跟读判过不计拼写（answeredVia='speak' 已单独记 speakOk） */
    if (q.type === 'listen') { save.stats.listenOk++; bumpTask('listen_ok'); }
    setTask('combo_hit', run.combo);
    if (save.mastery[word.w] && save.mastery[word.w].seen === 1) bumpTask('new_words');
    if (run.combo > 0 && run.combo % 5 === 0) comboBurst();
    /* 答对击退敌军：连击越高退得越多（连击之魂天赋加成） */
    if (run.mode === 'adventure' || run.mode === 'endless' || run.mode === 'expedition') {
      addPressure(-(10 + Math.min(run.combo, 10) * 0.8) * (1 + 0.1 * talentLv('soul')));
    }
    /* 升到 3 星 = 攻克错题 */
    if (save.mastery[word.w] && save.mastery[word.w].lv >= 3 && save.wrongBook[word.w]) {
      delete save.wrongBook[word.w];
      toast('📕 已攻克错题：「' + word.w + '」');
      persist();
    }

    var gain = Math.round((5 + Math.min(run.combo, 10)) * coinMult());
    /* 词魂肉鸽天赋：听音游侠/复仇骑士金币 ×2；词根法师同根连锁 +8🪙 */
    if (run.rogue) {
      if (run.rogue.talent === 'ranger') gain *= 2;
      if (run.rogue.talent === 'knight' && q.isRevenge) gain *= 2;
      if (run.rogue.talent === 'mage' && q.retries === 0 && roguePrevRoots && roguePrevRoots.length) {
        var rcp = parseCode(word.w);
        if (rcp && rcp.roots.some(function (r0) { return roguePrevRoots.indexOf(r0) >= 0; })) {
          run.rogue.chainN = (run.rogue.chainN || 0) + 1;
          gain += 8;
          fx('🔗 词根连锁 ×' + run.rogue.chainN + '！', 'good', 25, 14);
        }
      }
    }
    save.coins += gain;
    run.coinsEarned += gain;

    /* 答对混过的词 → 清除混淆档案 */
    if ((q.type === 'c2e' || q.type === 'listen') && save.confuse && save.confuse[word.w]) {
      delete save.confuse[word.w];
    }

    Sfx.correct(run.combo);
    Sfx.coin();
    /* 蓄雷一击：每答对 6 题，下一击伤害翻倍；石肤词缀的护盾抵挡第一次伤害 */
    var dmg = 1;
    if (talentLv('smite')) {
      run.smiteN++;
      if (run.smiteN >= 6) { run.smiteN = 0; dmg = 2; fx('⚡ 蓄雷一击！伤害翻倍！', 'good', 25, 18); }
    }
    heroAttackFx('-' + (run.monster.boss ? dmg + '⚡' : dmg), gain, dmg === 2);
    if (run.monster.shield > 0) {
      run.monster.shield--;
      fx('🪨 石肤护盾抵挡了伤害！', 'bad', 25, 20);
    } else {
      run.monster.hp -= dmg;
    }
    if (run.monster.boss && run.monster.hp === 1 && !run.enrage) {
      run.enrage = true;
      fx('💢 BOSS 濒死狂暴！下一题提速！', 'bad', 25, 12);
    }
    updateHUD();
    paintMonsterVisual(monsterTraitOpts());   /* 血量变了：重画难度之角 */
    revealRune(word);                          /* 答完题：亮出词性 + 词根符文 */
    TTS.speak(word.w, false);

    if (run.monster.hp <= 0) {
      killMonster();
    } else {
      /* r15 体验瑕疵修复：普通怪多血（词境怪血倍率/肉鸽溅射残血/毒池硬度）时也会走
         这里，原文案一律「BOSS 受伤了！」——按真实身份给文案 */
      fx(run.monster.boss ? 'BOSS 受伤了！再来！' : '命中！', 'good', 25, 22);
      var hitSeq = runEpoch;
      setTimeout(safe(function () {
        if (!run || run.ended || runEpoch !== hitSeq) return;
        askNext(false, null);
      }, 'hit-chain'), 700);
    }
  } else {
    var lostCombo = run.combo;   /* r15：连击被打断——≥3 连断掉给一记明确反馈 */
    run.combo = 0;
    run.comboWords = [];
    run.wrongTotal++;
    rec.wrong++;
    run.timeline.push({ ok: 0, combo: 0 });   /* 结算页节奏图数据 */
    /* 错题入册（跨局累积） */
    var wb = save.wrongBook[word.w] || (save.wrongBook[word.w] = { n: 0, t: 0 });
    wb.n++;
    wb.t = Date.now();
    persist();
    if (run.mode !== 'review' && run.mode !== 'drill' && run.mode !== 'plan' && run.monster && run.monster.boss && run.bossMod === 'drain') {
      run.monster.hp = Math.min(run.monster.maxHp, run.monster.hp + 1);
      fx('🧲 BOSS 汲取回血 +1', 'bad', 22, 18);
      updateHUD();
    }
    if (run.mode === 'expedition' && run.bossMod === 'drain' && run.monster && run.monster.hp < run.monster.maxHp) {
      run.monster.hp++;   /* 远征精英关：汲取词缀对整关怪物生效 */
      fx('🧲 汲取词缀 怪物回血 +1', 'bad', 22, 18);
      updateHUD();
    }
    if (run.poison && run.poisonAffix === 'drain' && run.monster && run.monster.hp < run.monster.maxHp) {
      run.monster.hp++;
      fx('🧲 毒素反噬 怪物回血 +1', 'bad', 22, 18);
      updateHUD();
    }
    if (run.rogue && run.rogue.curse === 'drain' && run.monster && run.monster.hp < run.monster.maxHp) {
      run.monster.hp++;
      fx('🧲 汲取诅咒：怪物回血 +1', 'bad', 22, 18);
      updateHUD();
    }
    Sfx.wrong();
    $('q-card').classList.add('shake');
    setTimeout(function () { $('q-card').classList.remove('shake'); }, 450);
    if (lostCombo >= 3) fx('💔 ' + lostCombo + ' 连击被打断！', 'bad', 25, 30);
    fxScreenVignette(true);          /* 全屏红色边缘一闪：失误警示 */
    revealRune(word);
    if (combatLike()) castleHitFx(); /* 城堡被撞了一下：火花 + 抖动 */
    updateHUD();

    /* 局次守卫：撤退/城破/新开局后，旧局的记忆卡链不得再弹出或续问 */
    var missSeq = runEpoch;
    setTimeout(safe(function () {
      if (!run || run.ended || runEpoch !== missSeq) return;
      showMemCard(word, function () {
        monsterAttack(function () {
          if (q.retries < 1) {
            askNext(true, q.type);   // 立刻换题型重考同一个词
          } else {
            var queued = run.reinforce.some(function (r) { return r.w === word.w; });
            if (!queued && combatLike()) {
              run.reinforce.push({ w: word.w, m: word.m, at: run.answered + 4 + 2 * talentLv('focus') });
            }
            askNext(false, null);
          }
        });
      });
    }, 'miss-chain'), 650);
  }
}

function heroAttackFx(dmgText, coinGain, crit) {
  var hero = $('hero-emoji');
  hero.classList.remove('attack');
  void hero.offsetWidth;
  hero.classList.add('attack');
  var mon = $('monster-emoji');
  /* 命中拍守卫（r18b）：180ms 内若收局/换局（极快击杀+结算、撤退、接力恢复），
     受击表情/金色粒子/斩击弧不再落到新屏上——fx-layer 是全局 fixed 层，
     无守卫时粒子会飞在结算页上（与 monsterAttack 的 atkSeq0 / killMonster 的 killSeq 同款守卫） */
  var atkFxSeq = runEpoch;
  setTimeout(function () {
    if (!run || run.ended || runEpoch !== atkFxSeq) return;
    mon.classList.remove('hit');
    void mon.offsetWidth;
    mon.classList.add('hit');
    monsterHitFaceFx();             /* BOSS 受击表情帧（普通怪走亮度白闪） */
    goldBurstFx();                  /* 答对金色粒子迸发（r18） */
    slashAtMonster();               /* 斩击弧线扫过怪物 */
  }, 180);
  fx(dmgText, crit ? 'crit' : 'good', 22, 30);
  if (coinGain) fx('🪙 +' + coinGain, '', 30, 42);
}

function monsterAttack(cb) {
  var atkSeq0 = runEpoch;
  if (run.mode === 'review' || run.mode === 'srs' || run.mode === 'plan' || run.mode === 'drill') {
    setTimeout(safe(function () { if (!run || run.ended || runEpoch !== atkSeq0) return; cb(); }, 'atk-review'), 250);
    return;
  }
  var mon = $('monster-emoji');
  /* 敌军攻势：换算成压境值（城墙加固 / 玄龟减伤） */
  var spike = run.diff.dmg * 2.2 + (run.monster.boss ? 4 : 0);
  if (run.monster.boss && run.bossMod === 'rage') spike *= 1.3;
  if (run.monster.boss && run.bossMod === 'thorn') spike += 5;
  if (run.poison && run.poisonAffix === 'rage') spike += 3;
  if (run.poison && run.poisonAffix === 'thorn') spike += 1;
  if (run.mode === 'expedition' && run.bossMod === 'rage') spike += 3;    /* 远征精英关：狂暴对整关生效 */
  if (run.mode === 'expedition' && run.bossMod === 'thorn') spike += 1;
  if (hasMod('tide')) spike += Math.min(15, run.answered);   /* 狂潮：每答 1 题攻势 +1% */
  if (run.rogue && run.rogue.curse === 'rage') spike *= 1.4;          /* 全局诅咒·怒火燎原 */
  if (run.rogue && run.rogue.curse === 'thorn') spike += 2;           /* 全局诅咒·荆棘之地 */
  /* 词魂肉鸽·复仇骑士：复仇题答错时友军按住兵刃，不伤城防 */
  var knightGuard = !!(run.rogue && run.rogue.talent === 'knight' && run.q && run.q.isRevenge);
  if (knightGuard) spike = 0;
  spike *= (1 - 0.08 * (save.upgrades.hp || 0));
  spike *= (1 - 0.05 * talentLv('vigor'));                            /* 天赋：钢铁城墙 */
  if (run.pet === 'turtle') spike *= 0.8;
  var atkSeq = runEpoch;   /* 若本局在 550ms 内终结/换局，不再续问旧题 */
  var after = function () { setTimeout(safe(function () { if (!run || run.ended || runEpoch !== atkSeq) return; cb(); }, 'atk-after'), 550); };

  if (run.shields > 0 && spike > 0) {
    run.shields--;
    fx('🛡️ 护盾抵挡敌军攻势！', 'good', 68, 45);
    Sfx.tone(880, .12, 'triangle', 0, .08);
    updateHUD();
    after();
    return;
  }
  if (spike > 0) {
    mon.classList.remove('hit');
    var hero = $('hero-emoji');
    hero.classList.remove('hurt');
    void hero.offsetWidth;
    hero.classList.add('hurt');
    Sfx.hurt();
    shakeApp();
    castleHitFx();   /* 城堡吃了一击：火花 + 抖动（裂纹分档由 updateCastleViz 依据压境值管理） */
    fx('敌军压境 +' + Math.round(spike) + '%', 'bad', 68, 45);
    addPressure(spike);
    if (run.pressure >= 100) return;   /* 城破流程已由 addPressure 触发 */
  } else {
    fx('🛡️ 复仇骑士：友军按住兵刃，城防无伤', 'good', 68, 45);
  }
  after();
}

function killMonster() {
  var m = run.monster;
  /* 不死词缀：每只怪第一次被击倒时以 1 血爬起来 */
  if (hasMod('molt') && !m.moltUsed) {
    m.moltUsed = true;
    m.hp = 1;
    fx('🧟 不死词缀：它又爬起来了！', 'bad', 25, 22);
    updateHUD();
    var moltSeq = runEpoch;
    setTimeout(safe(function () {
      if (!run || run.ended || runEpoch !== moltSeq || run.monster !== m) return;
      askNext(false, null);
    }, 'molt-chain'), 800);
    return;
  }
  /* 毒词攻克已在 resolve 按实际答对的词记账（题目会在毒词池轮转，怪物首题绑定的词≠实际攻克） */
  run.kills++;
  save.stats.kills++;
  /* 词魂肉鸽·词根法师：击杀即溅射，下一只怪入场 -1 血 */
  if (run.rogue && run.rogue.talent === 'mage') run.rogue.splash = 1;
  addXp(m.boss ? 8 : 1);
  bumpTask('kill_total');
  if (run.mode === 'expedition') bumpTask('exp_kill');
  if (m.boss) { save.stats.bosses++; bumpTask('boss_kill'); }
  var me = $('monster-emoji');
  me.classList.add('dead');
  Sfx.kill();
  killBurstFx();   /* 定点粒子爆裂 + 冲击环 + 轻震 */
  if (m.boss) {
    $('scr-battle').classList.remove('boss-live');
    Confetti.burst(70);
  }
  var bonus = Math.round((m.boss ? 40 : 10) * coinMult() * (m.boss ? (1 + 0.25 * talentLv('slayer')) : 1));
  save.coins += bonus;
  run.coinsEarned += bonus;
  fx(m.boss ? 'BOSS 击败！🪙+' + bonus : '击杀！🪙+' + bonus, 'good', 25, 25);
  updateHUD();

  var killSeq = runEpoch;
  setTimeout(safe(function () {
    if (!run || run.ended || runEpoch !== killSeq) return;
    if (run.mode === 'review' || run.mode === 'srs' || run.mode === 'plan' || run.mode === 'drill' || run.mode === 'dictation') {
      if (run.mode === 'plan') { ensurePlanDay(); save.planDay.done = run.kills; persist(); }
      if (run.kills >= run.reviewTotal) { endRun('done'); return; }
      nextMonster();
      return;
    }
    if (run.mode === 'endless') {
      save.best.endless = Math.max(save.best.endless, run.kills);
      persist();
      if (run.kills % 10 === 0) {
        addPressure(-6);
        fx('🏆 连杀奖励 压境-6%', 'good', 50, 20);
      }
      nextMonster();
      return;
    }
    // adventure
    run.killedInStage++;
    if (run.killedInStage >= run.stageSize) {
      stageClear();
    } else {
      nextMonster();
    }
  }, 'kill-chain'), 800);
}

function stageClear() {
  var bonus = Math.round((20 + run.stage * 2) * coinMult());
  save.coins += bonus;
  run.coinsEarned += bonus;
  addXp(8);
  /* 新玩家引导：完成首次冒险通关（主线/毒池/词境/肉鸽的任一关卡通关）即永久隐藏引导条 */
  if (save.firstRun) { save.firstRun = false; }
  if (run.mode === 'adventure' && !run.poison && !run.rogue && !run.realm) save.best.adventure = Math.max(save.best.adventure, run.stage);
  if (run.packId && !run.poison) markPackDone();   /* 主题挑战包：通过第 1 关那一刻即计完成 */
  persist();
  Sfx.levelup();
  Confetti.burst(60);
  if (run.poison) { endRun('done'); return; }   /* 噩梦关卡一战定胜负，不进商店 */
  if (run.realm) { endRun('done'); return; }   /* 词境一战定胜负，不进商店 */
  if (run.rogue) {
    /* 词魂肉鸽：第 6 关 BOSS 拿下即加冕通关（+100🪙 加冕礼），城破之外的结算不进商店 */
    if (run.stage >= ROGUE_STAGES) {
      var rogueBonus = 100;
      save.coins += rogueBonus;
      run.coinsEarned += rogueBonus;
      persist();
      endRun('done');
      return;
    }
    openShop();
    return;
  }
  if (run.mode === 'expedition') {
    if (run.stage >= EXP_STAGES.length) { endRun('done'); return; }   /* BOSS 关拿下：远征告捷 */
    openShop();
    return;
  }
  openShop();
}

/* ========================= 商店 ========================= */
function openShop() {
  /* 商店重建段兜底：半空商店有 btn-next-stage 可逃生，但直接把局救活更顺 */
  try { openShopCore(); }
  catch (e) { noteError('openShop', e); recoverBattle(); }
}
function openShopCore() {
  showScreen('scr-shop');
  $('shop-coins').textContent = save.coins;
  /* 副标题：头尾各说一事——刚通关的关卡 / 即将进入的下一关（此前「· 当前第 N 关」与开头重复且误导，实际点「继续冒险」进的是 N+1 关） */
  $('shop-sub').textContent = '第 ' + run.stage + ' 关通关！奖励 🪙' + Math.round((20 + run.stage * 2) * coinMult()) + ' · 下一关 第 ' + (run.stage + 1) + ' 关';

  /* 焦点续接（r14 焦点管理专项）：买一件 = 整店重建，正被点的那颗按钮随 innerHTML=''
     销毁，焦点掉到 BODY。记住焦点按钮在三段货架按钮序列里的位次，重建后还回去
     （按钮因金币不足转 disabled 时退回屏容器锚点，不强落失效控件） */
  var SHOP_BTN_SEL = '#shop-items button, #shop-upgrades button, #shop-pets button';
  var shopFocusIdx = -1;
  var shopPrevFocus = document.activeElement;
  if (shopPrevFocus && shopPrevFocus.closest && shopPrevFocus.closest('#shop-items, #shop-upgrades, #shop-pets')) {
    shopFocusIdx = Array.prototype.indexOf.call(document.querySelectorAll(SHOP_BTN_SEL), shopPrevFocus);
  }

  var wrap = $('shop-items');
  wrap.innerHTML = '';
  SHOP_ITEMS.forEach(function (item) {
    var price = Math.max(1, Math.round(item.price * (1 - 0.15 * talentLv('haggle'))));   /* 天赋：行囊议价 */
    var div = document.createElement('div');
    div.className = 'shop-item';
    var owned = item.id === 'shield' ? '（现有 ' + run.shields + '）'
      : item.id === 'hint' ? '（现有 ' + run.hints + '）'
      : item.id === 'hourglass' ? (run.hgStack ? '（下关 +' + (run.hgStack) + 's）' : '')
      : '（当前压境 ' + Math.round(run.pressure) + '%）';
    div.innerHTML =
      '<div class="si-icon">' + item.icon + '</div>' +
      '<div class="si-name">' + item.name + '</div>' +
      '<div class="si-desc">' + item.desc + '</div>' +
      '<div class="si-owned">' + owned + '</div>';
    var btn = document.createElement('button');
    btn.className = 'btn btn-primary';
    btn.textContent = '🪙 ' + price;
    btn.disabled = save.coins < price;
    btn.onclick = function () {
      if (save.coins < price) return;
      save.coins -= price;
      if (item.id === 'potion') run.pressure = Math.max(0, run.pressure - 25);
      if (item.id === 'shield') run.shields++;
      if (item.id === 'hourglass') run.hgStack += 3;
      if (item.id === 'hint') run.hints += 3;
      Sfx.coin();
      persist();
      openShop();
    };
    div.appendChild(btn);
    wrap.appendChild(div);
  });

  var upWrap = $('shop-upgrades');
  upWrap.innerHTML = '';
  UPGRADES.forEach(function (u) {
    var lv = save.upgrades[u.id] || 0;
    var maxed = lv >= u.max;
    var cost = upgradeCost(u);
    var div = document.createElement('div');
    div.className = 'shop-item' + (maxed ? ' maxed' : '');
    div.innerHTML =
      '<div class="si-icon">' + u.icon + '</div>' +
      '<div class="si-name">' + u.name + ' Lv.' + lv + '</div>' +
      '<div class="si-desc">' + u.desc + '</div>' +
      '<div class="si-owned">' + (maxed ? '已满级' : '效果永久生效') + '</div>';
    var btn = document.createElement('button');
    btn.className = 'btn';
    btn.textContent = maxed ? 'MAX' : '🪙 ' + cost;
    btn.disabled = maxed || save.coins < cost;
    btn.onclick = function () {
      if (maxed || save.coins < cost) return;
      save.coins -= cost;
      save.upgrades[u.id] = lv + 1;
      if (u.id === 'hp') run.pressure = Math.max(0, run.pressure - 8);
      Sfx.levelup();
      persist();
      openShop();
    };
    div.appendChild(btn);
    upWrap.appendChild(div);
  });

  var petWrap = $('shop-pets');
  petWrap.innerHTML = '';
  PETS.forEach(function (p) {
    var owned = !!save.pets[p.id];
    var div = document.createElement('div');
    div.className = 'shop-item' + (save.pet === p.id ? ' equipped' : '');
    div.innerHTML =
      '<div class="si-icon">' + p.icon + '</div>' +
      '<div class="si-name">' + p.name + '</div>' +
      '<div class="si-desc">' + p.desc + '</div>' +
      '<div class="si-owned">' + (save.pet === p.id ? '⚔️ 出战中' : (owned ? '已拥有' : '一次性买断')) + '</div>';
    var btn = document.createElement('button');
    btn.className = 'btn';
    if (!owned) {
      btn.textContent = '🪙 ' + p.price;
      btn.classList.add('btn-primary');
      btn.disabled = save.coins < p.price;
      btn.onclick = function () {
        if (save.coins < p.price) return;
        save.coins -= p.price;
        save.pets[p.id] = 1;
        save.pet = p.id;
        if (run) run.pet = p.id;
        Sfx.levelup();
        toast('🐣 获得宠物：' + p.name + '，已自动出战！');
        checkAch(); persist(); openShop(); updateHUD();
      };
    } else if (save.pet === p.id) {
      btn.textContent = '卸下';
      btn.onclick = function () {
        save.pet = '';
        if (run) run.pet = '';
        persist(); openShop(); updateHUD();
      };
    } else {
      btn.textContent = '装备';
      btn.onclick = function () {
        save.pet = p.id;
        if (run) run.pet = p.id;
        Sfx.coin();
        toast(p.icon + ' ' + p.name + ' 出战！');
        persist(); openShop(); updateHUD();
      };
    }
    div.appendChild(btn);
    petWrap.appendChild(div);
  });

  if (shopFocusIdx >= 0) {
    var nb = document.querySelectorAll(SHOP_BTN_SEL)[shopFocusIdx];
    if (nb && !nb.disabled) { try { nb.focus({ preventScroll: true }); } catch (e) { try { nb.focus(); } catch (e2) {} } }
  }
}

/* ========================= 结算 ========================= */
/* 主题挑战包完成：按「通过第 1 关」计（stageClear 通关那一刻调用；endRun 非撤退结局兜底）。
   packDone 只记首次（旧成就 pack1 兼容），packDoneMap 按包记档案（成就「包罗万象」） */
function markPackDone() {
  if (!run || !run.packId) return;
  if (!save.stats.packDoneMap) save.stats.packDoneMap = {};
  var firstEver = !save.stats.packDone;
  var firstOfThis = !save.stats.packDoneMap[run.packId];
  if (!firstEver && !firstOfThis) return;
  save.stats.packDone = 1;
  save.stats.packDoneMap[run.packId] = 1;
  persist();
  if (firstEver) toast('🧩 主题挑战包完成成就达成！');
  else if (firstOfThis) toast('🧩 「' + (packById(run.packId) || {}).name + '」打包完成！成就 +1');
  checkAch();
}
/* 结算收局：原先「先构建全部结算 HTML，最后才置 run.ended + 切屏」——构建段抛异常
   （脏档 mastery[r.w].lv 为负/字符串 → '★'.repeat 抛 RangeError）则局收不掉，
   玩家卡在战斗页，点退出还会在同行反复炸。现在：先收局切屏，再分段降级构建。 */
function endRun(reason) {
  try { endRunCore(reason); }
  catch (e) {
    noteError('endRun', e);
    try { emergencyEndRun(reason); }
    catch (x) { try { goHomeSafe(); } catch (y) {} }
  }
}
function starsOf(lv) {
  lv = Math.max(0, Math.min(5, Math.floor(Number(lv) || 0)));   /* 脏档负/巨 lv 不再引爆 repeat */
  return '★'.repeat(lv) + '☆'.repeat(5 - lv);
}
/* ---------- 结算评级（r18）：S/A 级撒花 ----------
   纯函数（unit 直测）：S=≥5 题全对；A=正确率 ≥90%；B=≥70%；C=其余。
   撤退局封顶 B（半途而废不授勋，S/A 都落回 B）；death/overrun 按战绩如实评级。
   S/A 在结算页撒花（S 双份 120 / A 80），徽章纯展示不入档。 */
function gradeOf(answered, correct, wrongTotal, reason) {
  if (!(answered > 0)) return '';
  var acc = correct / answered * 100;
  var g = (wrongTotal === 0 && answered >= 5) ? 'S'
    : (acc >= 90) ? 'A'
    : (acc >= 70) ? 'B' : 'C';
  if (reason === 'quit' && (g === 'S' || g === 'A')) g = 'B';
  return g;
}
var GRADE_CAPS = { S: '无伤通关 · 完美记忆！', A: '接近完美 · 相当漂亮！', B: '稳健发挥 · 再冲一步！', C: '继续加油 · 错词回炉！' };
function endRunCore(reason) {
  stopTimer();
  BGM.stop();
  cancelCharge();
  $('memcard').hidden = true;
  memCb = null;
  $('banner').hidden = true;
  if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
  run.ended = reason;   /* 关键：先收局——此后任何一步失败都不会把玩家冻在战斗页 */
  var titles = { dead: '💀 你倒下了…', overrun: '🏰 城墙失守…', quit: '🏳️ 撤退整顿', done: '🎉 复习完成！' };
  try {
    save.stats.runs++;
    bumpTask('run_any');
    castleRecordWin(run, reason);   /* r21 城堡成长线：完整守城成功 +1（冒险/远征通关） */
    /* 主题挑战包：通关第 1 关那一刻已在 stageClear 计完成（含之后撤退）；
       此处兜底「已进第 2 关（必经通关）后的非撤退结局」，第 1 关未通关非撤退结束不计 */
    if (run.packId && run.stage >= 2 && reason !== 'quit') markPackDone();
    if (reason === 'done') addXp(10);
    if (run.mode === 'review' || run.mode === 'srs' || run.mode === 'drill') bumpTask('review_done');
    if (run.answered >= 10 && run.wrongTotal === 0) save.stats.perfects++;
    /* 每日远征：积分入档 + 当日首通奖励（积分=击杀×10+答对×2+最高连击×5+通关100） */
    if (run.mode === 'expedition') {
      var sc = expScore(reason);
      run.expScore = sc;
      var today = expDayStamp();
      var wasCleared = expTodayCleared();   /* 今天已经通关过 */
      var oldBest = (save.expedition && save.expedition.date === today) ? (save.expedition.best || 0) : 0;
      save.expedition = {
        date: today,
        best: Math.max(oldBest, sc),
        clearDate: (wasCleared || reason === 'done') ? today : ''   /* 跨日后旧 clearDate 一律作废 */
      };
      if (reason === 'done') {
        save.stats.expWins = (save.stats.expWins || 0) + 1;
        if (!wasCleared) {
          var eb = 80;
          save.coins += eb;
          run.coinsEarned += eb;
          Confetti.burst(90);
          toast('🚀 今日远征首通！奖励 🪙' + eb);
        }
      } else if (oldBest > 0 && sc > oldBest) {
        toast('🚀 远征新纪录：' + sc + ' 分！');
      }
      persist();
    }
    /* 词魂肉鸽入档：出征/加冕/诅咒图鉴/最高连锁（须在 checkAch 之前写好） */
    if (run.rogue) {
      save.rogue = save.rogue || { runs: 0, wins: 0, bestChain: 0, cursesSeen: {} };
      save.rogue.runs = (save.rogue.runs || 0) + 1;
      if (reason === 'done') save.rogue.wins = (save.rogue.wins || 0) + 1;
      if (run.rogue.curse) {
        save.rogue.cursesSeen = save.rogue.cursesSeen || {};
        save.rogue.cursesSeen[run.rogue.curse] = 1;
      }
      save.rogue.bestChain = Math.max(save.rogue.bestChain || 0, run.rogue.chainN || 0);
      persist();
    }
    checkAch();
    if (run.mode === 'drill' && reason === 'done') titles.done = '🔥 强化训练完成！';
    if (run.mode === 'srs' && reason === 'done') titles.done = '🧠 今日待复习完成！';
    if (run.mode === 'srs' && reason === 'quit') titles.quit = '🏳️ 复习暂停 · 未复习词仍会留在队列';
    if (run.mode === 'review' && reason === 'quit') titles.quit = '🏳️ 复习中途退出';   /* 与听写撤退同节奏（复习无城防，「撤退整顿」是战斗文案） */
    if (run.mode === 'dictation' && reason === 'done') titles.done = '🎧 听写挑战完成！';
    if (run.mode === 'dictation' && reason === 'quit') titles.quit = '🏳️ 听写中途退出';
    if (run.mode === 'expedition') {
      if (reason === 'done') titles.done = '🚀 远征告捷！';
      else if (reason === 'quit') titles.quit = '🏳️ 远征撤退';
    }
    if (run.poison && reason === 'done') titles.done = '☠️ 噩梦通关！';
    if (run.poison && reason === 'quit') titles.quit = '🏳️ 逃出毒池';
    if (run.realm && reason === 'done') titles.done = '🌌 词境通关！';
    if (run.realm && reason === 'quit') titles.quit = '🏳️ 逃出词境';
    if (run.rogue && reason === 'done') titles.done = '👑 词魂加冕！';
    if (run.rogue && reason === 'quit') titles.quit = '🏳️ 词魂撤退';
    if (run.mode === 'plan' && reason === 'done') {
      titles.done = '🎯 今日计划完成！';
      ensurePlanDay();
      if (!save.planDay.complete) {
        save.planDay.complete = true;
        var bonusP = 50;
        save.coins += bonusP;
        run.coinsEarned += bonusP;
        Confetti.burst(100);
        toast('🎯 今日计划完成！奖励 🪙' + bonusP);
        checkAch();
      }
    }
    if (run.mode === 'adventure' && !run.poison && !run.rogue && !run.realm) {
      save.best.adventure = Math.max(save.best.adventure, run.stage);
    } else if (run.mode === 'endless') {
      save.best.endless = Math.max(save.best.endless, run.kills);
    }
    persist();
  } catch (e) {
    /* 记账段失败不阻断结算展示：金币/远征/成就入档能保多少保多少 */
    noteError('endRun-stats', e);
    try { persistNow(); } catch (x) {}
  }

  showScreen('scr-result');
  try { $('result-title').textContent = titles[reason] || '⚔️ 冒险结束'; } catch (e) {}

  try {
    var acc = run.answered ? Math.round(run.correct / run.answered * 100) : 0;
    var stats = [];
    if (run.poison) stats.push('☠️ 毒词攻克 ' + Object.keys(run.poisonCleared || {}).length + '/' + run.poison.words.length);
    else if (run.mode === 'adventure' && run.rogue) {
      var rgt = rogueTalent(run.rogue.talent);
      stats.push('🎲 ' + (reason === 'done' ? '词魂加冕！' : '止步第 ' + run.stage + ' 关'), '⚔️ 击杀 ' + run.kills);
      if (rgt) stats.push(rgt.icon + ' ' + rgt.name);
      if ((run.rogue.chainN || 0) > 0) stats.push('🔗 词根连锁 ×' + run.rogue.chainN);
    } else if (run.mode === 'adventure' && !run.realm) stats.push('🏆 抵达第 ' + run.stage + ' 关', '⚔️ 击杀 ' + run.kills);
    if (run.mode === 'endless') stats.push('⚔️ 击杀 ' + run.kills + ' 只');
    if (run.mode === 'expedition') stats.push('🚀 远征积分 ' + (run.expScore || 0), '⚔️ 击杀 ' + run.kills + ' / 19',
      '📈 今日最高 ' + ((save.expedition && save.expedition.date === expDayStamp()) ? save.expedition.best : 0));
    if (run.realm) stats.push('🌌 词境 ' + run.kills + '/' + run.stageSize + ' 词');
    if (run.mode === 'review') stats.push('📖 复习 ' + run.kills + ' 词');
    if (run.mode === 'srs') {
      stats.push('🧠 复习 ' + run.kills + ' 词');
      var srsUp = 0, srsDown = 0;
      run.records.forEach(function (r0) {
        var e0 = (save.srs || {})[r0.w];
        if (!e0) return;
        /* 口径（r18 修正）：晋升/降档按「局首档位（record.st0）→ 收局档位」净变化算。
           旧口径「该词无答错=晋升、有答错=降档」会把「先错后对」的词错记成降档——
           实际重考答对后档位不低于局首（新词档先错后对甚至是真晋升）；
           持平（成熟档答对维持 / 高档先错后对回到原档）两个 chips 都不计。 */
        var st0 = (r0.st0 === undefined || r0.st0 === null) ? 0 : (r0.st0 | 0);
        var st1 = e0.st | 0;
        if (st1 > st0) srsUp++;
        else if (st1 < st0) srsDown++;
      });
      stats.push('⬆️ 晋升 ' + srsUp + ' 词', '⬇️ 降档 ' + srsDown + ' 词');
    }
    if (run.mode === 'dictation') stats.push('🎧 听写 ' + run.kills + ' 词');
    if (run.speakTotal > 0) stats.push('🎤 跟读 ' + run.speakPass + '/' + run.speakTotal);
    if (run.mode === 'drill') stats.push('🔥 强化 ' + run.kills + ' 词');
    if (run.mode === 'plan') stats.push('🎯 计划完成 ' + run.kills + ' 词');
    /* r21 城堡等级进结算（守城成功累计成长，见玩法说明页） */
    stats.push('🏰 城堡 Lv.' + castleLevel());
    stats.push('✏️ 答题 ' + run.answered + ' 题', '🎯 正确率 ' + acc + '%', '🔥 最高连击 ' + run.maxCombo, '🪙 获得 ' + run.coinsEarned, '📅 连续打卡 ' + save.streak.count + ' 天');
    $('result-stats').innerHTML = stats.map(function (s) { return '<span class="chip">' + s + '</span>'; }).join('');
    rollResultNumbers($('result-stats'));   /* r15：结算数字滚动（620ms easeOut，一次性） */
  } catch (e) {
    try { $('result-stats').textContent = '✏️ 答题 ' + (run.answered || 0) + ' 题 · 本局战绩已保存'; } catch (x) {}
  }

  try {
    /* 结算评级 + S/A 撒花（r18）：徽章盖在战绩 chips 上方，S 金 / A 紫，S/A 撒花 */
    var grade = gradeOf(run.answered, run.correct, run.wrongTotal, reason);
    var gEl = $('result-grade');
    if (gEl) {
      if (grade) {
        gEl.className = 'result-grade grade-' + grade;
        gEl.innerHTML = '<span class="grade-badge" aria-hidden="true">' + grade + '</span>' +
          '<span class="grade-cap">' + (GRADE_CAPS[grade] || '') + '</span>';
        gEl.hidden = false;
        if (grade === 'S') Confetti.burst(120);
        else if (grade === 'A') Confetti.burst(80);
      } else {
        gEl.hidden = true;
        gEl.innerHTML = '';
      }
    }
  } catch (e) { try { var g2 = $('result-grade'); if (g2) g2.hidden = true; } catch (x) {} }

  try {
    var wrongs = run.records.filter(function (r) { return r.wrong > 0; });
    var rows = run.records.map(function (r) {
      var lv = (save.mastery[r.w] || {}).lv || 0;
      var mark = r.wrong === 0 ? '✅' : '❌';
      return '<div class="rw-row"><span class="rw-mark">' + mark + '</span><span class="rw-word">' + r.w + '</span><span class="rw-mean">' + r.m + '</span><span class="rw-stars">' + starsOf(lv) + '</span></div>';
    });
    $('result-words').innerHTML = rows.length ? rows.join('') : '<p class="hint">本局没有遇到新单词</p>';
    $('btn-retry-wrong').hidden = wrongs.length < 2 || !!run.poison;
  } catch (e) {
    try { $('result-words').innerHTML = '<p class="hint">战报渲染失败，本局记录已保存</p>'; } catch (x) {}
    try { $('btn-retry-wrong').hidden = true; } catch (x) {}
  }

  /* 本次最该记住的 3 词（r17）：错词优先（错得多靠前），不足 3 个补低正确率词
     （同一词反复答对又答错也算薄弱）；全对局隐藏卡片。点击任一词打开记忆画像。 */
  try {
    var mem3 = run.records.map(function (r) {
      var total = r.ok + r.wrong;
      return { w: r.w, m: r.m, wrong: r.wrong, acc: total ? r.ok / total : 1 };
    }).filter(function (r) { return r.wrong > 0 || r.acc < 1; })
      .sort(function (a, b) { return (b.wrong - a.wrong) || (a.acc - b.acc); })
      .slice(0, 3);
    var card = $('mem3-card'), list = $('mem3-list');
    if (mem3.length) {
      list.innerHTML = mem3.map(function (r) {
        var scene = sceneOf(r.w);
        var why = r.wrong > 0 ? ('❌ 答错 ' + r.wrong + ' 次') : ('⚠️ 正确率 ' + Math.round(r.acc * 100) + '%');
        return '<button class="mem3-row" data-w="' + r.w + '" aria-label="查看 ' + r.w + ' 记忆画像">' +
          '<span class="mem3-scene" aria-hidden="true">' + (scene || '📝') + '</span>' +
          '<span class="mem3-word">' + r.w + '</span>' +
          '<span class="mem3-mean">' + r.m + '</span>' +
          '<span class="mem3-why">' + why + '</span></button>';
      }).join('');
      card.hidden = false;
    } else {
      card.hidden = true;
      list.innerHTML = '';
    }
  } catch (e) { try { $('mem3-card').hidden = true; } catch (x) {} }

  try {
    /* 噩梦关卡结算：记录「我闯的毒」战绩，并备好成绩码 */
    if (run.poison) {
      logPoison({
        role: 'play',
        words: run.poison.words.slice(),
        cleared: Object.keys(run.poisonCleared || {}).length,
        total: run.poison.words.length,
        win: reason === 'done'
      });
    }
    $('btn-result-code').hidden = !run.poison;
    /* 分享卡入口：毒池结算 / 每日远征结算 / 词魂肉鸽结算 */
    $('btn-share-card').hidden = !(run.poison || run.mode === 'expedition' || run.rogue);
    /* 一键投毒顺手化：有复仇词或混淆对可投时，投毒按钮脉动提示 */
    var canPoison = buildEnc() && (run.records.some(function (r) { return r.wrong >= 2 && ENC_INDEX[r.w] !== undefined; }) ||
      topConfusePairs(2).length > 0);
    $('btn-poison-export').classList.toggle('charged', canPoison);
  } catch (e) {
    try { $('btn-result-code').hidden = true; } catch (x) {}
    try { $('btn-share-card').hidden = true; } catch (x) {}
  }

  try { refreshHome(); } catch (e) {}
  try { drawResultViz(); } catch (e) {}   /* 战绩可视化：屏幕可见后绘制才有宽度 */
  flushSwReload();
}
/* 结算兜底中最小可用版本：run.ended 已由 endRunCore 置位；这里只保证
   「切到结算页 + 一行说明」。连它都失败则 goHomeSafe 由外层接手。 */
function emergencyEndRun(reason) {
  try { stopTimer(); } catch (x) {}
  try { BGM.stop(); } catch (x) {}
  try { cancelCharge(); } catch (x) {}
  try { if (run) run.ended = reason || 'error'; } catch (x) {}
  try { $('memcard').hidden = true; memCb = null; $('banner').hidden = true; } catch (x) {}
  try { persistNow(); } catch (x) {}
  showScreen('scr-result');
  try {
    $('result-title').textContent = '⚔️ 冒险结束';
    $('result-stats').textContent = '结算渲染遇到问题，本局进度已保存';
    $('result-words').innerHTML = '';
    var gEl = $('result-grade');   /* 上一局的评级徽章不残留（r18） */
    if (gEl) { gEl.hidden = true; gEl.innerHTML = ''; }
    $('btn-result-code').hidden = true;
    $('btn-share-card').hidden = true;
    $('btn-retry-wrong').hidden = true;
  } catch (x) {}
  try { refreshHome(); } catch (x) {}
  flushSwReload();
}

/* ---------- 结算数字滚动（r15）----------
   把 result-stats 各 chip 里的整数包成 .rs-n（保持最终文本不变，纯强调标粗），
   从 0 滚到目标值：620ms 单发 rAF、easeOutCubic，全部 chip 合并进同一条循环
   （不每 chip 一起 rAF）。非常驻动画；prefers-reduced-motion 时直接跳过。
   测试锚点：滚动结束后 .rs-n 的 data-v 与文本一致（e2e S14 断言） */
function rollResultNumbers(wrap) {
  if (!wrap) return;
  var chips = wrap.querySelectorAll('.chip');
  var nums = [];
  for (var i = 0; i < chips.length; i++) {
    var c = chips[i];
    if (!/\d/.test(c.textContent)) continue;
    /* 只包我们自己生成的战绩文本（emoji + 固定标签 + 数字），textContent 原样保留 */
    var html = c.textContent.replace(/(\d+)/g, '<b class="rs-n" data-v="$1">$1</b>');
    var bs;
    try { c.innerHTML = html; } catch (e) { continue; }
    bs = c.querySelectorAll('.rs-n');
    for (var j = 0; j < bs.length; j++) nums.push(bs[j]);
  }
  if (!nums.length) return;
  var reduced = false;
  try { reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  if (reduced) return;
  var DUR = 620, t0 = performance.now();
  var step = function (now) {
    var k = Math.min(1, (now - t0) / DUR);
    var e = 1 - Math.pow(1 - k, 3);
    for (var i = 0; i < nums.length; i++) {
      var b = nums[i];
      if (b._done) continue;
      var v = parseInt(b.getAttribute('data-v'), 10) || 0;
      b.textContent = String(Math.round(v * e));
      if (k >= 1) { b.textContent = String(v); b._done = true; }
    }
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* 结算页战绩可视化：一题一柱，绿柱高度=当时连击，红点=失误，星标=最高连击点 */
function drawResultViz() {
  var cv = $('result-canvas');
  if (!cv) return;
  var tl = run.timeline || [];
  if (!tl.length) { cv.hidden = true; return; }
  cv.hidden = false;
  var dpr = Math.min(2, window.devicePixelRatio || 1);
  var W = cv.clientWidth || 460, H = 96;
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  var c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  var pad = 10, top = 22, base = H - 18;
  var n = tl.length;
  var slot = (W - pad * 2) / n;
  var bw = Math.max(3, Math.min(22, slot - 2));
  /* 基线 */
  c.strokeStyle = 'rgba(255,255,255,.2)';
  c.lineWidth = 1;
  c.beginPath(); c.moveTo(pad, base + .5); c.lineTo(W - pad, base + .5); c.stroke();
  var maxCombo = 0, maxAt = -1;
  for (var i = 0; i < n; i++) {
    if (tl[i].ok && tl[i].combo > maxCombo) { maxCombo = tl[i].combo; maxAt = i; }
  }
  for (i = 0; i < n; i++) {
    var x = pad + i * slot + (slot - bw) / 2;
    var t = tl[i];
    if (t.ok) {
      var h = Math.min(base - top, 8 + (t.combo - 1) * 5);
      var g = c.createLinearGradient(0, base - h, 0, base);
      g.addColorStop(0, '#3ddc84');
      g.addColorStop(1, 'rgba(61,220,132,.25)');
      c.fillStyle = g;
      c.fillRect(x, base - h, bw, h);
      if (i === maxAt && maxCombo >= 3) {
        c.fillStyle = '#ffd166';
        c.font = 'bold 10px sans-serif';
        c.textAlign = 'center';
        c.fillText('★' + maxCombo, x + bw / 2, base - h - 4);
      }
    } else {
      c.fillStyle = '#ff5d73';
      c.beginPath();
      c.arc(x + bw / 2, base + 6, 3.2, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.fillStyle = 'rgba(255,255,255,.55)';
  c.font = '10px sans-serif';
  c.textAlign = 'left';
  c.fillText('本局节奏 · 绿柱=答对（高度=当时连击）· 红点=失误', pad, 12);
}

function retryWrong() {
  var wrongs = run.records.filter(function (r) { return r.wrong > 0; });
  var pool = wrongs.map(function (r) { return { w: r.w, m: r.m }; });
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  startRun('review', ids, 'normal', pool);
}

/* ========================= HUD / 特效 / 覆盖层 ========================= */
/* ---------- 压境条轻量刷新（r15 低端机不卡帧）----------
   答题计时每帧 creep +0.0x% 压境值，原先 addPressure 每帧整调 updateHUD：
   金币/连击/关卡名/怪血/增益/宠物全刷一遍，答题循环每帧几十次无效 DOM 写。
   这里只写压境相关节点，并按 0.2% 粒度去重（creep ~0.45%/s → 每秒 2-3 次真实
   写入；fill 自带 .25s 过渡补间，视觉无差）。force=true 全量写（开题/开局面板
   级刷新，跨局缓存值不可信时必须落 DOM） */
function updatePressureHud(force) {
  if (!run) return;
  if (!(run.mode === 'adventure' || run.mode === 'endless' || run.mode === 'expedition')) return;
  var p2 = Math.round(run.pressure * 5) / 5;          /* 0.2% 粒度量化 */
  if (!force && p2 === updatePressureHud._last) return;
  updatePressureHud._last = p2;
  var p = Math.round(p2);
  $('pressure-fill').style.width = p + '%';
  $('pressure-army').style.left = p + '%';
  var guard = Math.max(0, 100 - p);
  var label = $('pressure-label');
  var lt = '城防 ' + guard + '%';
  if (label.textContent !== lt) label.textContent = lt;
  var hpText = $('hero-hp-text');
  var ht = '🏰 城防 ' + guard + '%';
  if (hpText.textContent !== ht) hpText.textContent = ht;
  $('pressure-bar').classList.toggle('critical', p >= 70);
  var wrap = $('pressure-wrap');
  wrap.classList.toggle('w50', p >= 50);   /* 失血警示三档（CSS：标签色阶/红闪/条体光晕） */
  wrap.classList.toggle('w70', p >= 70);
  wrap.classList.toggle('w90', p >= 90);
  updateCastleViz();   /* 城堡裂纹分档 + 火光烟雾随压境值变化 */
}
function updateHUD() {
  if (!run) return;
  $('battle-coins').textContent = save.coins;

  var combo = $('battle-combo');
  /* 徽章重触发带去重（r18 微优化）：原来每次 updateHUD 都强制 reflow（void offsetWidth）
     重放 show 动画——连答题循环里压境 creep 等高频路径也会走到，实际只有连击数
     变化那一拍需要重播；按连击数去重后每题从 N 次强制 reflow 降到 ≤1 次 */
  if (run.combo >= 2) {
    combo.textContent = '🔥 ×' + run.combo;
    if (updateHUD._lastCombo !== run.combo) {
      updateHUD._lastCombo = run.combo;
      combo.classList.remove('show');
      void combo.offsetWidth;
      combo.classList.add('show');
    }
  } else {
    updateHUD._lastCombo = 0;
    combo.classList.remove('show');
  }
  /* 连击全屏节奏反馈：火光从屏幕边缘随连击升温、加快 */
  var heat = run.combo >= 10 ? 3 : (run.combo >= 6 ? 2 : (run.combo >= 3 ? 1 : 0));
  var scrB = $('scr-battle');
  scrB.classList.toggle('combo-heat-1', heat === 1);
  scrB.classList.toggle('combo-heat-2', heat === 2);
  scrB.classList.toggle('combo-heat-3', heat === 3);
  /* 连击边缘光晕（r18）：与 combo-heat 火浪同档位但独立成层——火浪是屏幕内缘的
     橙红内焰（::after），这层是金色外圈光晕（子元素 #combo-glow），档位越高越亮 */
  var glow = $('combo-glow');
  if (glow) {
    glow.classList.toggle('glow-1', heat === 1);
    glow.classList.toggle('glow-2', heat === 2);
    glow.classList.toggle('glow-3', heat === 3);
  }
  /* 连击换挡重锤（r15 手感）：连击跨过 3/6/10 档位那一拍，徽章重脉冲一记 + 上行
     双音提示（与 Sfx.correct 的逐连半音递进叠成两条音高线索），回落不触发 */
  if (heat > (run._comboHeat || 0) && combo.classList.contains('show')) {
    combo.classList.remove('tier-up');
    void combo.offsetWidth;
    combo.classList.add('tier-up');
    if (comboTierTimer) clearTimeout(comboTierTimer);
    /* 摘除定时器到期自清零（r18b）：与 hitFaceTimer/persistNow 同一约定——句柄触发后
       归零，避免「定时器早已跑完但变量仍持 stale 句柄」污染特效状态机观测口径 */
    comboTierTimer = setTimeout(function () { combo.classList.remove('tier-up'); comboTierTimer = 0; }, 540);
    /* 光晕跨档单发脉冲（r18）：换挡那一拍外圈亮一下再回到呼吸档 */
    if (glow) {
      glow.classList.remove('pulse');
      void glow.offsetWidth;
      glow.classList.add('pulse');
      if (comboGlowTimer) clearTimeout(comboGlowTimer);
      comboGlowTimer = setTimeout(function () {
        comboGlowTimer = 0;
        var g = $('combo-glow');
        if (g) g.classList.remove('pulse');
      }, 640);
    }
    Sfx.tone(620 + heat * 140, .12, 'triangle', 0, .045);
    Sfx.tone(830 + heat * 140, .18, 'triangle', .11, .045);
  }
  run._comboHeat = heat;

  if (run.mode === 'adventure') {
    if (run.poison) {
      $('battle-stage').textContent = '☠️ 毒池 ' + run.kills + '/' + run.stageSize;
    } else if (run.realm) {
      $('battle-stage').textContent = '🌌 词境 ' + run.kills + '/' + run.stageSize;
    } else if (run.rogue) {
      $('battle-stage').textContent = '🎲 ' + (run.bossStage ? '⚠️ ' : '') + '第 ' + run.stage + '/' + ROGUE_STAGES + ' 关';
    } else {
      $('battle-stage').textContent = (run.bossStage ? '⚠️ ' : '') + '第 ' + run.stage + ' 关';
    }
    /* 击杀动画到下一只怪刷新的间隙，killedInStage 可能短暂等于 stageSize（关卡收尾/
       恢复兜底路径）：此时钳到 1 显示「上一值」，不允许闪出「👹 ×0」一帧 */
    var remain = Math.max(1, run.stageSize - run.killedInStage);
    $('monster-queue').textContent = run.bossStage ? '' : '👹 ×' + remain;
  } else if (run.mode === 'expedition') {
    $('battle-stage').textContent = '🚀 第 ' + run.stage + '/' + EXP_STAGES.length + ' 关' +
      (run.bossStage ? ' ⚠️' : (run.bossMod ? ' ⚠️精英' : ''));
    var remainExp = Math.max(1, run.stageSize - run.killedInStage);
    $('monster-queue').textContent = run.bossStage ? '' : '👹 ×' + remainExp;
  } else if (run.mode === 'endless') {
    $('battle-stage').textContent = '击杀 ' + run.kills;
    $('monster-queue').textContent = '';
  } else if (run.mode === 'plan') {
    $('battle-stage').textContent = '🎯 计划 ' + run.kills + '/' + run.reviewTotal;
    $('monster-queue').textContent = '';
  } else if (run.mode === 'drill') {
    $('battle-stage').textContent = '🔥 强化 ' + run.kills + '/' + run.reviewTotal;
    $('monster-queue').textContent = '';
  } else if (run.mode === 'dictation') {
    $('battle-stage').textContent = '🎧 听写 ' + run.kills + '/' + run.reviewTotal;
    $('monster-queue').textContent = '';
  } else {
    $('battle-stage').textContent = '📖 复习 ' + run.kills + '/' + run.reviewTotal;
    $('monster-queue').textContent = '';
  }

  if (run.monster) {
    $('monster-hp-fill').style.width = (run.monster.hp / run.monster.maxHp * 100) + '%';
  }
  /* 大军压境条（守城模式） */
  var combat = (run.mode === 'adventure' || run.mode === 'endless' || run.mode === 'expedition');
  $('pressure-wrap').style.display = combat ? '' : 'none';
  var heroBar = $('hero-hp-fill').parentElement;
  heroBar.style.display = 'none';   /* 守城模式不再用血条 */
  if (combat) updatePressureHud(true);   /* 全量刷新走 force（压境节点细节见 updatePressureHud） */
  var buffs = [];
  if (run.shields) buffs.push('🛡️×' + run.shields);
  if (run.hgStack) buffs.push('⏳+' + run.hgStack + 's');
  if (run.hints) buffs.push('💡×' + run.hints);
  $('hero-buffs').textContent = buffs.join(' ');
  var petIcon = run.pet ? (petById(run.pet) || {}) : null;
  $('pet-emoji').textContent = petIcon ? petIcon.icon : '';
}

function fx(text, cls, x, y) {
  var d = document.createElement('div');
  d.className = 'fx-dmg' + (cls ? ' ' + cls : '');
  d.textContent = text;
  d.style.left = (x || 40) + '%';
  d.style.top = (y || 30) + '%';
  $('fx-layer').appendChild(d);
  setTimeout(function () { d.remove(); }, 1000);
}

var memCb = null;
/* ---------- 弹层焦点管理（键盘/读屏可达性） ----------
   打开弹层把焦点移入内部首个可交互控件（弹层都挂在 DOM 尾部，不移焦的话键盘用户
   要 Tab 穿过整个背景页才摸得到弹层），关闭时把焦点还给打开前的触发元素。 */
var overlayFocusReturn = null;
function overlayFocusIn(overlayId, preferSel) {
  overlayFocusReturn = document.activeElement;
  var root = document.getElementById(overlayId);
  if (!root) return;
  var t = preferSel ? root.querySelector(preferSel) : null;
  if (!t || t.hidden || t.disabled || t.tabIndex < 0) {
    var list = root.querySelectorAll('button, textarea, input, select, [tabindex]');
    t = null;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el.hidden || el.disabled || el.tabIndex < 0) continue;
      t = el; break;
    }
  }
  if (t) { try { t.focus(); } catch (e) {} }
}
function overlayFocusBack() {
  var el = overlayFocusReturn;
  overlayFocusReturn = null;
  if (el && document.body.contains(el) && !el.hidden && el.tabIndex >= 0) { try { el.focus(); } catch (e) {} }
}
function showMemCard(word, cb) {
  var emoji = (typeof EMOJI_OF !== 'undefined' && EMOJI_OF[word.w]) ? EMOJI_OF[word.w] : '';
  $('mem-emoji').textContent = emoji;
  $('mem-emoji').hidden = !emoji;
  $('mem-word').textContent = word.w;
  $('mem-meaning').textContent = word.m;
  var code = wordCode(word.w);
  $('mem-code').textContent = code ? '🔑 词汇密码：' + code : '';
  $('mem-code').hidden = !code;
  /* 同根词家族 */
  var fam = wordFamily(word.w);
  var famEl = $('mem-family');
  if (fam.length) {
    var html = '<div class="fam-label">👨‍👩‍👧 同根词家族（点击发音）</div>';
    fam.forEach(function (f) {
      html += '<button class="fam-chip" data-w="' + f.w + '">' + f.w + '<small>' + f.m.split('；')[0].replace(/^(n|v|adj|adv|prep|conj|pron)\.\s*/, '') + '</small></button>';
    });
    famEl.innerHTML = html;
    famEl.hidden = false;
  } else {
    famEl.hidden = true;
  }
  /* 跟读挑战（浏览器支持才显示） */
  $('mem-speak-btn').hidden = !Rec.ok;
  $('mem-speak-btn').classList.remove('listening');
  $('mem-speak-btn').disabled = false;
  $('mem-speak-btn').textContent = '🎤 跟读挑战 +5🪙';
  /* r20 易混词对比卡：复习会话（srs）答错时展示——挖掘对/种子对 + 差异高亮 + 对比例句 */
  injectConfuseCompare(word.w, 'mem-confuse', true);
  $('memcard').hidden = false;
  overlayFocusIn('memcard', '#mem-ok');
  memCb = cb;
  TTS.speak(word.w, true);
}
function closeMemCard() {
  if ($('memcard').hidden) return;
  $('memcard').hidden = true;
  overlayFocusBack();
  var cb = memCb; memCb = null;
  if (cb) cb();
}

var bannerTimer = null, bannerCb = null;
function showBanner(main, sub, cb, dur) {
  var box = $('banner-box');
  box.innerHTML = main + (sub ? '<small>' + sub + '</small>' : '');
  box.style.animation = 'none';
  void box.offsetWidth;
  box.style.animation = '';
  $('banner').hidden = false;
  bannerCb = cb || null;
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideBanner, dur || 1500);
}
/* r15 体验瑕疵修复：横幅（关卡开始/Boss 登场）原先只能干等 ~1.5s 自然关闭——
   全屏 overlay 挡住一切点击，急着开打的玩家没有「跳过」手段。现在点横幅任意处
   立即关闭并照常执行后续链（cb）；hidden 守卫防超时+连点双触发 cb */
function hideBanner() {
  if ($('banner').hidden) return;
  if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
  $('banner').hidden = true;
  var cb = bannerCb; bannerCb = null;
  if (cb) cb();
}

function applyTheme(idx) {
  var t = THEMES[idx % THEMES.length];
  var scr = $('scr-battle');
  scr.className = 'screen active ' + t[0];
  /* 连击跨关卡保留（r18 修复）：run.combo 本就跨关累计（stageClear 不清零），
     但整屏 className 重置会把 combo-heat-N / combo-glow 档位类一并抹掉，
     玩家带着 8 连进下一关却看不到火浪与光晕——按当前档位补回 */
  if (run && run._comboHeat) {
    scr.classList.add('combo-heat-' + run._comboHeat);
    var glow = $('combo-glow');
    if (glow) glow.classList.add('glow-' + run._comboHeat);
  }
  makeDeco($('battle-deco'), t[2], 9);
}

function makeDeco(el, emojis, n) {
  el.innerHTML = '';
  for (var i = 0; i < n; i++) {
    var s = document.createElement('span');
    s.textContent = rnd(emojis);
    s.style.left = (Math.random() * 96) + '%';
    s.style.fontSize = (14 + Math.random() * 22) + 'px';
    s.style.animationDuration = (14 + Math.random() * 16) + 's';
    s.style.animationDelay = (-Math.random() * 20) + 's';
    el.appendChild(s);
  }
}

/* ========================= 🧠 记忆报告（主页入口，r20 记忆科学二期） =========================
   纯 DOM/canvas 渲染，数据全部来自本地存档（save.srs / save.wrongBook / save.streak /
   save.mastery），与 localStorage 严格同源——e2e 逐项断言两者一致。
   四个板块：① 记忆档位分布（SM-2 档位 / FSRS 模式下 st 仍同步语义）；
   ② 未来 7 天到期曲线（canvas 柱状，含今日存量）；
   ③ 遗忘热点 Top10（错题本错次 × 逾期天数加权，点击直达词画像）；
   ④ 连续学习天数（打卡 streak + 今日已答）。 */
function memReportData() {
  var srsMap = save.srs || {};
  var tiers = [0, 0, 0, 0, 0];
  var dayBuckets = [0, 0, 0, 0, 0, 0, 0];   /* 今天 ~ +6 天 */
  var startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  var DAY = 864e5;
  var now = Date.now();
  for (var w in srsMap) {
    if (!ownKey(srsMap, w)) continue;
    var e = srsMap[w];
    if (!e || typeof e !== 'object') continue;
    var st = Math.max(0, Math.min(SRS_STAGE_MAX, e.st | 0));
    tiers[st]++;
    /* due 是 epoch 毫秒（>2^31）：严禁 | 0 按位截断——r17 srsDueList 同款纪律，
       截断后负值被 due>0 过滤、小正值全部塌缩进「今天」桶（R20 双端试玩缺陷修复） */
    var due = (typeof e.due === 'number' && isFinite(e.due)) ? e.due : 0;
    if (due > 0 && meaningOfAny(w)) {
      var idx = Math.floor((due - startOfToday.getTime()) / DAY);
      if (idx < 0) idx = 0;                    /* 已逾期 → 计入今天存量 */
      if (idx > 6) idx = 6;                    /* 远期 → 计入 +6 天桶 */
      dayBuckets[idx]++;
    }
  }
  /* 遗忘热点：错次 × (1 + 逾期天数)，逾期按 srs.due（无则 mastery.due） */
  var wb = save.wrongBook || {};
  var hotspots = Object.keys(wb).map(function (k) {
    var entry = wb[k];
    var se = srsMap[k] || {};
    var dueRef = (se.due > 0) ? se.due : ((save.mastery[k] || {}).due || 0);
    var overdueDays = Math.max(0, Math.floor((now - dueRef) / DAY));
    var score = (entry.n | 0) * (1 + overdueDays);
    return { w: k, n: entry.n | 0, overdue: overdueDays, score: score };
  }).filter(function (h) { return h.n >= 1 && meaningOfAny(h.w); })
    .sort(function (a, b) { return b.score - a.score || (a.w < b.w ? -1 : 1); })
    .slice(0, 10);
  return {
    tiers: tiers,
    tierTotal: tiers.reduce(function (s, x) { return s + x; }, 0),
    days: dayBuckets,
    dayTotal: dayBuckets.reduce(function (s, x) { return s + x; }, 0),
    hotspots: hotspots,
    streak: save.streak.count | 0,
    todayCount: save.streak.todayCount | 0,
    scheduler: (save.settings && save.settings.scheduler === 'fsrs') ? 'FSRS 简化版' : 'SM-2 lite'
  };
}
function renderMemReport() {
  var d = memReportData();
  /* ① 档位分布（DOM 横条） */
  var tierMax = Math.max(1, d.tiers.reduce(function (s, x) { return Math.max(s, x); }, 0));
  $('mr-tiers').innerHTML = SRS_TIERS.map(function (name, i) {
    var n = d.tiers[i];
    return '<div class="mr-tier"><span class="mr-tier-name">' + name + '</span>' +
      '<div class="mr-tier-bar"><i style="width:' + Math.round(n / tierMax * 100) + '%"></i></div>' +
      '<b class="mr-tier-n">' + n + '</b></div>';
  }).join('') + '<p class="hint">共 ' + d.tierTotal + ' 词在排程 · 当前算法：' + d.scheduler + '</p>';
  /* ② 未来 7 天到期曲线（canvas 柱状图） */
  drawMemDueCanvas(d.days);
  /* ③ 遗忘热点 Top10 */
  $('mr-hotspots').innerHTML = d.hotspots.length
    ? d.hotspots.map(function (h) {
      return '<button class="mr-hot" data-w="' + h.w + '">' +
        '<span class="mr-hot-word">' + h.w + '</span>' +
        '<span class="mr-hot-mean">' + meaningOfAny(h.w) + '</span>' +
        '<span class="mr-hot-score">错 ' + h.n + ' 次 · 逾期 ' + h.overdue + ' 天 · 热度 ' + h.score + '</span></button>';
    }).join('')
    : '<p class="hint">暂无遗忘热点——答错的词会按「错次 × 逾期」加权出现在这里。</p>';
  var hotWrap = $('mr-hotspots');
  hotWrap.onclick = function (e) {
    var row = e.target.closest('.mr-hot');
    if (row && row.dataset.w) openWordDetail(row.dataset.w);
  };
  /* ④ 连续学习天数 */
  $('mr-streak').innerHTML =
    '<span class="chip">🔥 连续学习 <b>' + d.streak + '</b> 天</span>' +
    '<span class="chip">✏️ 今日已答 <b>' + d.todayCount + '</b> 题</span>';
}
function drawMemDueCanvas(days) {
  var canvas = $('mr-canvas');
  if (!canvas || !canvas.getContext) return;
  /* 柱值镜像到 data-days（e2e S19-E 断言曲线与存档一致；canvas 像素无法直接读取） */
  canvas.setAttribute('data-days', days.join(','));
  canvas.setAttribute('data-total', String(days.reduce(function (s, x) { return s + x; }, 0)));

  var ctx = canvas.getContext('2d');
  var W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  var padL = 8, padB = 20, padT = 10;
  var max = Math.max(1, days.reduce(function (s, x) { return Math.max(s, x); }, 0));
  var bw = (W - padL * 2) / 7;
  var labels = ['今天', '明天', '后天', '+3天', '+4天', '+5天', '+6天'];
  for (var i = 0; i < 7; i++) {
    var h = Math.round((H - padB - padT) * days[i] / max);
    var x = padL + i * bw + 6;
    var y = H - padB - h;
    /* 柱体：今日存量用强调色，未来日期用常规色（色弱冗余：柱顶标数值） */
    ctx.fillStyle = i === 0 ? '#c8842c' : '#6a8fd8';
    ctx.fillRect(x, y, bw - 12, h);
    ctx.fillStyle = '#9aa4b5';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(labels[i], x + (bw - 12) / 2, H - 6);
    if (days[i] > 0) {
      ctx.fillStyle = '#e8ecf4';
      ctx.fillText(String(days[i]), x + (bw - 12) / 2, y - 3);
    }
  }
  $('mr-due-total').textContent = '未来 7 天共 ' + days.reduce(function (s, x) { return s + x; }, 0) + ' 词到期（今日存量含已逾期）';
}
function openMemReport() {
  showScreen('scr-memreport');
  renderMemReport();
  renderExamReport();   /* r21 考试倒计时计划板块（完成度与排程概览） */
}

/* ========================= 错题本 ========================= */
function openWrongBook() {
  showScreen('scr-wrong');
  renderWrongBook();
}
function renderWrongBook() {
  var entries = Object.keys(save.wrongBook).map(function (w) {
    return { w: w, n: save.wrongBook[w].n, t: save.wrongBook[w].t };
  }).sort(function (a, b) { return b.n - a.n || b.t - a.t; });
  var totalWrong = entries.reduce(function (s, e) { return s + e.n; }, 0);
  $('wrong-stats').innerHTML =
    '<span class="chip">📕 待攻克 ' + entries.length + ' 词</span>' +
    '<span class="chip">✗ 累计答错 ' + totalWrong + ' 次</span>' +
    '<span class="chip">💡 答对升到 3 星自动出册</span>';
  if (!entries.length) {
    $('wrong-list').innerHTML = '<p class="hint">错题本是空的——答错的单词会自动记录在这里，快去守城吧！</p>';
    $('btn-drill').disabled = true;
    return;
  }
  $('btn-drill').disabled = entries.length < 2;
  var rows = entries.slice(0, 60).map(function (e) {
    var m = meaningOfAny(e.w) || '';
    var lv = (save.mastery[e.w] || {}).lv || 0;
    var stars = '★'.repeat(lv) + '☆'.repeat(5 - lv);
    return '<div class="rw-row"><span class="rw-mark">✗</span><span class="rw-word">' + e.w +
      '</span><span class="rw-mean">' + m + '</span><span class="rw-stars">×' + e.n + ' · ' + stars + '</span></div>';
  });
  var extra = entries.length > 60 ? '<p class="hint">仅显示前 60 个（按答错次数排序）</p>' : '';
  $('wrong-list').innerHTML = rows.join('') + extra;
}
function startDrill() {
  var entries = Object.keys(save.wrongBook).map(function (w) {
    return { w: w, n: save.wrongBook[w].n };
  }).sort(function (a, b) { return b.n - a.n; }).slice(0, 12);
  var pool = [];
  entries.forEach(function (e) {
    var m = meaningOfAny(e.w);
    if (m) pool.push({ w: e.w, m: m });
  });
  if (pool.length < 2) { toast('错题不足 2 个，先去积累一些吧'); return; }
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  startRun('drill', ids, 'normal', pool);
}

/* ========================= 屏幕切换 ========================= */
/* ========================= 易混词对比卡（r20 记忆科学二期） =========================
   数据源两条线（每词取加权分最高的一对）：
   ① 错题本挖掘：两词都在错题本（wrongBook.n ≥ 1），且 形近（编辑距离 ≤ 2）
     或 同根（parseCode 词根交集）——来源标注「错题本挖掘」；
   ② 数据不足时回落 words.js 的 CONFUSE_SEED 预置种子对（≥16 对真实产出，
     每对标注「预置种子对」与成因 tag）。
   渲染：两词并列 + LCS 差异字符高亮 + 各一条例句（sentences.js 语料优先，
   未收录词走 clozeOf 模板填充兜底）。复习会话（run.mode='srs'）答错的记忆卡
   与图鉴词详情卡共用同一渲染器。 */
function editDistAtMost2(a, b) {
  if (a === b) return true;
  var m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return false;
  var prev = [], cur = [], i, j, t;
  for (j = 0; j <= n; j++) prev[j] = j;
  for (i = 1; i <= m; i++) {
    cur[0] = i;
    var rowMin = i;
    for (j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1,
        prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > 2) return false;   /* 整行最小值已超 2，提前剪枝 */
    t = prev; prev = cur; cur = t;
  }
  return prev[n] <= 2;
}
function shareRoot(a, b) {
  var pa = parseCode(a), pb = parseCode(b);
  if (!pa || !pb) return false;
  return pa.roots.some(function (r) { return pb.roots.indexOf(r) >= 0; });
}
var confuseSeedBy = null;
function confuseSeedMap() {
  if (confuseSeedBy) return confuseSeedBy;
  confuseSeedBy = {};
  var seeds = (typeof CONFUSE_SEED !== 'undefined' && CONFUSE_SEED) ? CONFUSE_SEED : [];
  seeds.forEach(function (s) {
    [s[0], s[1]].forEach(function (k) {
      if (!confuseSeedBy[k]) confuseSeedBy[k] = [];
      if (confuseSeedBy[k].indexOf(s) < 0) confuseSeedBy[k].push(s);
    });
  });
  return confuseSeedBy;
}
var confuseMemo = {};
function confusePairsOf(w) {
  if (w in confuseMemo) return confuseMemo[w];
  var out = [];
  var wb = save.wrongBook || {};
  var mine = wb[w];
  if (mine && mine.n >= 1) {
    Object.keys(wb).forEach(function (o) {
      if (o === w) return;
      var other = wb[o];
      if (!other || !(other.n >= 1)) return;
      if (editDistAtMost2(w, o) || shareRoot(w, o)) {
        out.push({ a: w, b: o, score: (mine.n || 1) + (other.n || 1), src: '错题本挖掘' });
      }
    });
  }
  if (!out.length) {
    (confuseSeedMap()[w] || []).forEach(function (s) {
      out.push({ a: s[0], b: s[1], score: 1, src: '预置种子对', tag: s[2] });
    });
  }
  out.sort(function (x, y) { return y.score - x.score; });
  confuseMemo[w] = out;
  return out;
}
/* LCS 字符对齐：非公共字符包 <b.cc-hl> 高亮（两词都 ≤12 字符，O(n²) 可忽略） */
function confuseDiffHtml(a, b) {
  var m = a.length, n = b.length;
  var i, j, dp = [];
  for (i = 0; i <= m; i++) {
    dp.push([]);
    for (j = 0; j <= n; j++) dp[i].push(0);
  }
  for (i = m - 1; i >= 0; i--) {
    for (j = n - 1; j >= 0; j--) {
      dp[i][j] = (a.charAt(i) === b.charAt(j)) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  var html = '', x = 0, y = 0, buf = '';
  var flush = function () { if (buf) { html += '<b class="cc-hl">' + buf + '</b>'; buf = ''; } };
  while (x < m && y < n) {
    if (a.charAt(x) === b.charAt(y)) { flush(); html += a.charAt(x); x++; y++; }
    else if (dp[x + 1][y] >= dp[x][y + 1]) { buf += a.charAt(x); x++; }
    else { buf += a.charAt(x); x++; }
  }
  while (x < m) { buf += a.charAt(x); x++; }
  flush();
  return html;
}
/* 对比卡例句：语料句（目标词加粗高亮）优先，模板句填充兜底 */
function confuseSentenceHtml(word) {
  var corpus = sentencesOf(word);
  if (corpus) return '“' + boldWordIn(corpus[0], word) + '”';
  return '“' + clozeOf(word).replace('____', '<b class="cc-hl">' + word + '</b>') + '”';
}
function confuseCompareHtml(w) {
  var pair = confusePairsOf(w)[0];
  if (!pair) return '';
  var a = pair.a, b = pair.b;
  var srcNote = pair.src + (pair.tag ? ' · ' + pair.tag : '');
  /* r21 对比例句朗读按钮：TTS 可用时每列句尾挂 🔊（不支持环境自动隐藏） */
  var spA = (typeof TTS !== 'undefined' && TTS.ok) ? '<button class="btn btn-tiny cc-speak" data-w="' + a + '">🔊</button>' : '';
  var spB = (typeof TTS !== 'undefined' && TTS.ok) ? '<button class="btn btn-tiny cc-speak" data-w="' + b + '">🔊</button>' : '';
  return '<div class="cc-title">⚖️ 易混词对比 <span class="cc-src">' + srcNote + '</span></div>' +
    '<div class="cc-grid">' +
      '<div class="cc-col"><button class="cc-word" data-w="' + a + '">' + confuseDiffHtml(a, b) + '</button>' +
        '<div class="cc-sent">' + confuseSentenceHtml(a) + spA + '</div></div>' +
      '<div class="cc-col"><button class="cc-word" data-w="' + b + '">' + confuseDiffHtml(b, a) + '</button>' +
        '<div class="cc-sent">' + confuseSentenceHtml(b) + spB + '</div></div>' +
    '</div>';
}
/* 注入易混词对比卡：复习会话答错 → 记忆卡；词详情卡 → 有配对就常驻。
   返回是否有内容（供调用方决定显隐）。 */
function injectConfuseCompare(w, elId, srsOnly) {
  var el = $(elId);
  if (!el) return false;
  if (srsOnly && (!run || run.mode !== 'srs')) { el.hidden = true; el.innerHTML = ''; return false; }
  var html = confuseCompareHtml(w);
  el.innerHTML = html;
  el.hidden = !html;
  el.onclick = function (e) {
    var btn = e.target.closest('.cc-word');
    if (btn && btn.dataset.w && btn.dataset.w !== w) { TTS.speak(btn.dataset.w, true); return; }
    /* r21 对比例句朗读：🔊 读该列的完整例句（语速稍慢）；无语料词读模板填空句 */
    var sp = e.target.closest('.cc-speak');
    if (sp && sp.dataset.w) {
      var cw = sp.dataset.w;
      var cp = sentencesOf(cw);
      TTS.speakText(cp ? cp[0] : clozeOf(cw).replace('____', cw));
    }
  };
  return !!html;
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(function (s) {
    s.classList.toggle('active', s.id === id);
  });
  /* 回顶（r15 体验瑕疵修复）：文档级滚动位置跨屏共享——在图鉴/帮助长页滚到中部后
     切回主页/出战准备，新屏会从旧滚动深度开始显示，首屏内容「不翼而飞」。
     每次切屏把滚动锚回顶部，进入/返回都从屏首开始 */
  try { window.scrollTo(0, 0); } catch (e) {}
  /* 焦点锚点（r14 焦点管理专项）：切屏会隐藏旧屏上正持有焦点的控件（各屏返回键、
     入口键），焦点掉到 BODY 后 Tab 要从文档头重新数起。把焦点显式交给新屏容器
     （各 section 带 tabindex=-1，不进 Tab 序、Enter/空格无默认行为），键盘/读屏
     用户从新屏继续导航。焦点已在新屏内（如商店复购重建、配对重开）时不抢 */
  var scr = document.getElementById(id);
  if (scr && document.activeElement && !scr.contains(document.activeElement)) {
    try { scr.focus({ preventScroll: true }); } catch (e) { try { scr.focus(); } catch (e2) {} }
  }
}

function refreshHome() {
  $('home-streak').textContent = save.streak.count;
  $('home-coins').textContent = save.coins;
  $('home-mastered').textContent = masteredCount();
  $('home-today').textContent = save.streak.todayCount;
  $('home-level').textContent = save.level;
  $('btn-talent').textContent = '✨ 天赋' + (save.talentPts > 0 ? ' +' + save.talentPts : '');
  /* r21 词书徽标 + 城堡等级徽章 + 考试倒计时徽章（D-N） */
  var bookChip = $('home-book');
  if (bookChip) bookChip.textContent = wordBookName(activeBookId());
  var castleChip = $('home-castle');
  if (castleChip) {
    var wins = (save.castle && save.castle.wins) || 0;
    var lv = castleLevel();
    var nextAt = lv < 5 ? CASTLE_LV_WINS[lv] : null;
    castleChip.textContent = '🏰 城堡 Lv.' + lv + (nextAt !== null ? '（守城 ' + wins + '/' + nextAt + '）' : '（守城 ' + wins + ' 次·满级）');
    for (var ci = 1; ci <= 5; ci++) castleChip.classList.toggle('clv-' + ci, ci === lv);
  }
  renderExamBadge();
  /* 新玩家引导条：只在 firstRun 存档上显示；完成首次冒险通关（stageClear）后永久隐藏 */
  var guide = $('btn-guide');
  if (guide) guide.hidden = !save.firstRun;
  /* 每日远征入口：当日已通关/历史最高分直接写在按钮上 */
  var expSub = $('exp-sub');
  if (expSub) {
    var sameDay = save.expedition && save.expedition.date === expDayStamp();
    expSub.textContent = expTodayCleared() ? ('今日已告捷 · 最高 ' + (sameDay ? save.expedition.best : 0) + ' 分')
      : (sameDay && save.expedition.best > 0 ? '今日最高 ' + save.expedition.best + ' 分 · 再冲一波'
      : '每日固定关卡 · 全员同题');
  }
  /* 今日待复习入口（r17 间隔重复）：到期数直接写在按钮上，无到期给明确空态文案 */
  var srsSub = $('srs-sub');
  if (srsSub) {
    var dueN = srsCountToday();
    srsSub.textContent = dueN > 0
      ? ('今日到期 ' + dueN + ' 词 · 答对晋升 / 答错降档' + (dueN > SRS_SESSION_MAX ? ' · 本次先复习 ' + SRS_SESSION_MAX + ' 词' : ''))
      : '今日没有到期词 · 档位排程正轨，学新词吧';
  }
  renderDaily();
  renderPlan();
  persist();
}

/* ========================= 出战设置 ========================= */
function openSetup(mode) {
  if (!buildEnc()) { showLoadFail(); return; }
  setupMode = mode;
  var titles = { adventure: '🧭 出战准备', endless: '♾️ 无尽挑战', review: '📖 复习设置', expedition: '🚀 每日远征', dictation: '🎧 听写挑战' };
  $('setup-title').textContent = titles[mode] || titles.adventure;
  $('setup-diff-wrap').style.display = (mode === 'review') ? 'none' : '';
  renderSetupLists();

  var radios = document.querySelectorAll('input[name=diff]');
  radios.forEach(function (r) { r.checked = (r.value === save.lastDiff); });
  $('setup-size').value = String(save.sessionSize || 10);
  /* 远征词池/每关怪量全部由当日种子钉死（planExpedition 20 词 + EXP_STAGES），
     本局词量对远征无效——下拉禁用防误改（改了只会漏到以后的冒险/复习局） */
  $('setup-size').disabled = (mode === 'expedition');
  $('size-note').textContent = mode === 'review' ? '本次复习的单词数量'
    : (mode === 'dictation' ? '本次听写的单词数量'
    : (mode === 'expedition' ? '远征词量由今日种子决定（20 词）' : '每关出战的单词数量'));

  /* 🎤 跟读开关：只在听写挑战出现（记忆于存档）；不支持语音识别的浏览器整行隐藏 */
  var speakRow = $('speak-row');
  if (mode === 'dictation' && Rec.ok) {
    speakRow.hidden = false;
    $('speak-toggle').checked = !!save.settings.speak;
  } else {
    speakRow.hidden = true;
  }

  showScreen('scr-setup');
}

function renderSetupLists() {
  var wrap = $('setup-lists');
  wrap.innerHTML = '';
  /* r21 出战域按当前词书收窄：主表 = 当前词书的词表，副表 = 我的词库（跨书通用） */
  var scope = allBookLists(activeBookId()).concat(save.customLists);
  var last = (save.lastLists || []).filter(function (id) {
    return !!listById(id) && scope.some(function (l) { return l.id === id; });
  });
  if (!last.length) last = [scope[0].id];
  scope.forEach(function (l) {
    var learned = 0, total = l.words.length;
    l.words.forEach(function (p) { var m = save.mastery[p[0]]; if (m && m.seen > 0) learned++; });
    var label = document.createElement('label');
    label.className = 'list-opt';
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = last.indexOf(l.id) >= 0;
    cb.dataset.listId = l.id;
    var info = document.createElement('div');
    info.innerHTML = '<div class="lst-name">' + l.name + '</div><div class="lst-sub">' + l.desc + ' · ' + total + ' 词 · 已学 ' + learned + '</div>';
    label.appendChild(cb);
    label.appendChild(info);
    /* 删除按钮只挂「我的词库」（id custom_ 前缀）——r21 修复：'custom' 词书 id 原本
       也命中 c 开头且长度 > 5 的判断，会误挂词书删除按钮 */
    if (l.id.indexOf('custom_') === 0) {
      var del = document.createElement('button');
      del.className = 'lst-del';
      del.textContent = '🗑️';
      del.title = '删除该词库';
      del.onclick = function (e) {
        e.preventDefault();
        if (!confirm('删除词库「' + l.name + '」？（学习记录保留）')) return;
        save.customLists = save.customLists.filter(function (x) { return x.id !== l.id; });
        persist();
        renderSetupLists();
        renderCustomLists();
      };
      label.appendChild(del);
    }
    wrap.appendChild(label);
  });
  updateSetupHint();
}

function updateSetupHint() {
  var ids = checkedListIds();
  var n = buildPool(ids).length;
  $('setup-hint').textContent = n ? ('共选择 ' + n + ' 个单词，加油！') : '至少选择一个词库';
  $('btn-start').disabled = n === 0;
  renderUnitRow(ids);
}

/* 单元模式选择行：词库勾选变化时刷新 */
function renderUnitRow(ids) {
  var primary = null;
  ids.some(function (id) { if (WORD_LISTS.some(function (l) { return l.id === id; })) { primary = id; return true; } });
  var row = $('unit-row'), hint = $('unit-hint'), sel = $('unit-select');
  if (!primary) { row.hidden = true; hint.hidden = true; return; }
  save.unitList = primary;
  row.hidden = false;
  hint.hidden = false;
  var cur = save.unit[primary] || 0;
  var opts = '<option value="none">不按单元（全库随机）</option>' +
    '<option value="auto">自动跟随进度（Unit ' + (cur + 1) + '）</option>';
  for (var i = 0; i < unitCount(primary); i++) {
    opts += '<option value="' + (i + 1) + '">Unit ' + (i + 1) + '（已学 ' + unitLearned(primary, i) + '/' + UNIT_SIZE + '）</option>';
  }
  sel.innerHTML = opts;
  sel.value = save.unitMode;
  $('unit-progress').textContent = primary === 'cet4' ? '四级进度 Unit ' + (cur + 1) + '/' + unitCount(primary) : '六级进度 Unit ' + (cur + 1) + '/' + unitCount(primary);
}

function checkedListIds() {
  var ids = [];
  document.querySelectorAll('#setup-lists input[type=checkbox]').forEach(function (cb) {
    if (cb.checked) ids.push(cb.dataset.listId);
  });
  return ids;
}

function startFromSetup() {
  var ids = checkedListIds();
  if (!ids.length) return;
  var diff = 'normal';
  document.querySelectorAll('input[name=diff]').forEach(function (r) {
    if (r.checked) diff = r.value;
  });
  if (setupMode === 'review') diff = 'normal';   /* 复习模式不继承战斗难度 */
  else save.lastDiff = diff;
  startRun(setupMode, ids, diff);
}

/* ========================= 图鉴 ========================= */
var codexFilter = 'all', codexQuery = '';

function openCodex() {
  if (!buildEnc()) { showLoadFail(); return; }
  showScreen('scr-codex');
  renderCodexStats();
  drawStats();
  renderCodexList();
  renderConfuse();
  renderCustomLists();
}

/* 易混淆词对：答错选择题时自动记录，答对后清除，可发起对决 */
function renderConfuse() {
  var el = $('confuse-list');
  var rows = [];
  var seenPair = {};
  for (var w in (save.confuse || {})) {
    var others = save.confuse[w];
    for (var o in others) {
      var key = [w, o].sort().join('|');
      if (seenPair[key]) { seenPair[key].n = Math.max(seenPair[key].n, others[o]); continue; }
      seenPair[key] = { a: w, b: o, n: others[o] };
    }
  }
  Object.keys(seenPair).forEach(function (k) { rows.push(seenPair[k]); });
  rows.sort(function (x, y) { return y.n - x.n; });
  if (!rows.length) {
    el.innerHTML = '<p class="hint">暂无混淆记录——选择题答错时会自动记下你搞混的词对</p>';
    return;
  }
  var html = '';
  rows.slice(0, 8).forEach(function (p, i) {
    html += '<div class="cf-row"><span class="cf-pair"><b>' + p.a + '</b> <span class="cf-vs">VS</span> <b>' + p.b + '</b></span>' +
      '<span class="cf-count">混淆 ×' + p.n + '</span>' +
      '<button class="btn btn-tiny btn-primary cf-duel" data-a="' + p.a + '" data-b="' + p.b + '">⚔️ 对决</button></div>';
  });
  el.innerHTML = html;
}
function meaningOfAny(w) {
  if (MEANING_OF[w]) return MEANING_OF[w];
  var found = '';
  if (save.customBook) {
    save.customBook.words.forEach(function (p) { if (p[0] === w && !found) found = p[1]; });
    if (found) return found;
  }
  save.customLists.forEach(function (l) {
    l.words.forEach(function (p) { if (p[0] === w && !found) found = p[1]; });
  });
  return found;
}
function startDuel(a, b) {
  var pool = [];
  [a, b].forEach(function (w) {
    var m = meaningOfAny(w);
    if (m) pool.push({ w: w, m: m });
  });
  if (pool.length < 2) { toast('词对数据缺失，无法对决'); return; }
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  toast('⚔️ 混淆对决：' + a + ' VS ' + b + '！');
  startRun('review', ids, 'normal', pool);
}

function renderCodexStats() {
  var total = 0, learned = 0, mastered = 0, wrongWords = 0;
  /* r21 图鉴按词书分桶：只统计当前词书的词（切书后图鉴域随之切换） */
  var items = bookWords();
  items.forEach(function (it) {
    total++;
    var m = save.mastery[it.w];
    if (m && m.seen > 0) learned++;
    if (m && m.lv >= 5) mastered++;
    if (m && m.wrongStreak > 0) wrongWords++;
  });
  $('codex-stats').innerHTML =
    '<span class="chip">📖 当前词书 ' + wordBookName(activeBookId()) + '</span>' +
    '<span class="chip">📚 词库 ' + total + ' 词</span>' +
    '<span class="chip">🔵 已学 ' + learned + '</span>' +
    '<span class="chip">⭐ 已掌握 ' + mastered + '</span>' +
    '<span class="chip">❌ 待巩固 ' + wrongWords + '</span>';
}

function renderCodexList() {
  var listEl = $('codex-list');
  /* r21 词书分桶：词条来源=当前词书（含自定义词书）；进度读当前词书的桶 */
  var items = bookWords();
  if (codexQuery) {
    var q = codexQuery.toLowerCase();
    items = items.filter(function (it) {
      return it.w.indexOf(q) >= 0 || it.m.toLowerCase().indexOf(q) >= 0;
    });
  }
  var filtered = items.filter(function (it) {
    var m = save.mastery[it.w];
    if (codexFilter === 'new') return !m || m.seen === 0;
    if (codexFilter === 'learning') return m && m.seen > 0 && m.lv < 5;
    if (codexFilter === 'mastered') return m && m.lv >= 5;
    if (codexFilter === 'wrong') return m && m.wrongStreak > 0;
    return true;
  });

  var CAP = 240;
  var rows = filtered.slice(0, CAP).map(function (it) {
    var m = save.mastery[it.w] || { lv: 0, seen: 0 };
    var stars = '★'.repeat(m.lv) + '☆'.repeat(5 - m.lv);
    var tag = '';
    if (m.lv >= 5) tag = '<span class="cx-tag mastered">已掌握</span>';
    else if (m.seen > 0) tag = '<span class="cx-tag learning">学习中</span>';
    else tag = '<span class="cx-tag new">未学</span>';
    return '<div class="cx-row" data-w="' + it.w + '" tabindex="0" role="button" aria-label="查看单词 ' + it.w + ' 详情"><span class="cx-word">' + it.w + '</span><span class="cx-mean">' + it.m + '</span><span class="cx-stars">' + stars + '</span>' + tag + '</div>';
  });
  var extra = filtered.length > CAP ? '<p class="hint">还有 ' + (filtered.length - CAP) + ' 个词未显示，可用搜索缩小范围</p>' : '';
  listEl.innerHTML = rows.length ? rows.join('') + extra : '<p class="hint">没有符合条件的单词</p>';
}

/* ========================= 单词详情卡 ========================= */
var woWord = '';
function humanizeDue(ms) {
  if (ms <= 0) return '现在';
  var min = ms / 60000;
  if (min < 60) return Math.round(min) + ' 分钟后';
  if (min < 1440) return Math.round(min / 60) + ' 小时后';
  return Math.round(min / 1440) + ' 天后';
}
function openWordDetail(w) {
  woWord = w;
  var mean = MEANING_OF[w] || meaningOfAny(w) || '';
  var wEmoji = (typeof EMOJI_OF !== 'undefined' && EMOJI_OF[w]) ? EMOJI_OF[w] + ' ' : '';
  $('wo-word').textContent = wEmoji + w;
  $('wo-meaning').textContent = mean;
  /* 词汇密码行已并入下方「记忆画像」的拆解行（同一数据重复展示，r17 自查修复） */
  $('wo-code').hidden = true;
  var fam = wordFamily(w);
  var famEl = $('wo-family');
  if (fam.length) {
    var html = '<div class="fam-label">👨‍👩‍👧 同根词家族（点击发音）</div>';
    fam.forEach(function (f) {
      html += '<button class="fam-chip" data-w="' + f.w + '">' + f.w + '<small>' + f.m.split('；')[0].replace(/^(n|v|adj|adv|prep|conj|pron)\.\s*/, '') + '</small></button>';
    });
    famEl.innerHTML = html;
    famEl.hidden = false;
  } else famEl.hidden = true;
  /* r20 易混词对比卡：词详情卡常驻展示（错题本挖掘对优先，数据不足走预置种子对） */
  injectConfuseCompare(w, 'wo-confuse', false);
  renderWordProfile(w, mean);
  var m = save.mastery[w];
  var stats = [];
  /* r21 真题词频星级：T1（真题最高频）= 满五星 … T5（低频长难词）= 一星；
     自定义词书词无词频数据 → 不显示该 chip */
  var freqTier = (typeof freqOf === 'function') ? freqOf(w) : 0;
  if (freqTier >= 1 && freqTier <= 5 && FREQ_HAS_DATA[w]) {
    stats.push('📊 真题词频 T' + freqTier + ' ' + '★'.repeat(6 - freqTier) + '☆'.repeat(freqTier - 1));
  }
  if (m) {
    stats.push('⭐ ' + '★'.repeat(m.lv) + '☆'.repeat(5 - m.lv));
    stats.push('👀 见过 ' + m.seen + ' 次');
    stats.push('✅ 答对 ' + m.ok);
    stats.push('❌ 答错 ' + m.wrong);
    /* 下次复习与「今日待复习」同源（r19 低危清账）：有间隔重复排程的词读 srs.due
       （r17 起排程的唯一权威，分钟级 legacy mastery.due 与日阶梯档位会各说各话）；
       未入学的词回落 legacy mastery.due */
    var se = (save.srs || {})[w];
    stats.push('⏰ 下次复习 ' + humanizeDue((se ? se.due : m.due) - Date.now()));
    if (se) stats.push('🧠 记忆档位 ' + srsTierName(se.st) + (se.due <= Date.now() ? ' · 已到期' : ''));
  } else {
    stats.push('⬜ 还没学过这个词');
  }
  $('wo-stats').innerHTML = stats.map(function (s) { return '<span class="chip">' + s + '</span>'; }).join('');
  $('word-overlay').hidden = false;
  overlayFocusIn('word-overlay', '#wo-speak');
}

/* 词详情卡统一关闭口：焦点归还触发元素（此前 4 处各自 hidden=true，键盘焦点
   永远留在弹层尾部，Tab 会从主页第一个控件重新数起） */
function closeWordOverlay() {
  $('word-overlay').hidden = true;
  overlayFocusBack();
}

/* ========================= 记忆画像（词详情弹层，r17 三行 → r20 五行） =========================
   ① 词根/词缀拆解（复用词汇密码 parseCode，无词根词 fallback 简易音节拆分）
   ② 联想提示一行（词景 emoji + 该类词的联想钩子短语；无词景时退回拆解/音节节奏提示）
   ③ 例句填空：语料句（sentences.js 双例句切换）优先，未收录词走词性模板挖空（兜底不变）；
     首字母提示可展开（aria-expanded），再点揭晓答案。
   ④ 同根词族图谱行（r20）：词根 → 同根词放射列表，点击词块互跳画像；无词根词隐藏该行。
   全部按需渲染（openWordDetail 时现算），emoji/CSS 组合零依赖不卡帧。 */
function renderWordProfile(w, mean) {
  var box = $('wo-profile');
  var rows = [];
  /* ① 拆解行：词根优先，无词根词走音节拆分兜底 */
  var code = wordCode(w);
  var syl = syllablesOf(w);
  if (code) rows.push('<div class="wp-row"><span class="wp-tag">🧩 拆解</span><span class="wp-val">' + code + '</span></div>');
  else if (syl) rows.push('<div class="wp-row"><span class="wp-tag">🎵 音节（约）</span><span class="wp-val">' + syl + '</span></div>');
  /* ② 联想行：词景 + 联想钩子；无词景给拆解/节奏回退。
     r21 词景朗读：🔊 读词按钮（听读闭环），TTS 不支持时整个按钮不渲染（S6 约定） */
  var scene = sceneOf(w);
  var hook = sceneHookOf(w);
  var assoc;
  if (scene) assoc = scene + ' ' + (hook || '把画面记进这个词里');
  else if (code) assoc = '按「' + code.replace(/\([^)]*\)/g, '') + '」的零件逐块拼出画面';
  else if (syl) assoc = '按 ' + syl + ' 的节奏读三遍，让声音绑定画面';
  else assoc = '闭上眼把「' + (mean || w) + '」想象成一个画面';
  var assocSpeak = (typeof TTS !== 'undefined' && TTS.ok)
    ? ' <button class="btn btn-tiny tts-assoc" data-w="' + w + '">🔊 读词</button>' : '';
  rows.push('<div class="wp-row"><span class="wp-tag">💡 联想</span><span class="wp-val">' + assoc + assocSpeak + '</span></div>');
  /* ③ 例句填空：语料句优先（双例句切换），未收录词走词性模板（兜底不变）。
     r21 例句朗读按钮：朗读完整句子（挖空处读目标词），语速稍慢（TTS.speakText） */
  var corpus = sentencesOf(w);
  var cloze = corpus ? blankWordIn(corpus[0], w) : clozeOf(w);
  var clozeSpeak = (typeof TTS !== 'undefined' && TTS.ok)
    ? '<button class="btn btn-tiny" id="wo-cloze-speak">🔊 朗读</button>' : '';
  rows.push(
    '<div class="wp-row wp-cloze"><span class="wp-tag">✍️ 例句</span><span class="wp-val">' + cloze + '</span></div>' +
    '<div class="wp-cloze-tools">' +
      '<button class="btn btn-tiny" id="wo-cloze-hint" aria-expanded="false">🔍 首字母提示</button>' +
      '<button class="btn btn-tiny" id="wo-cloze-reveal">👀 揭晓</button>' +
      (corpus ? '<button class="btn btn-tiny" id="wo-cloze-next">🔁 换一句 <span class="cloze-idx">1/' + corpus.length + '</span></button>' : '') +
      clozeSpeak +
      '<span class="cloze-hint" id="wo-cloze-hinttext" hidden></span>' +
    '</div>');
  /* ④ 同根词族图谱行（r20）：词根 → 同根词放射列表，点击互跳画像；无词根词隐藏 */
  var clan = wordClanOf(w, 8);
  if (clan) {
    var clanChips = clan.words.map(function (cw) {
      return '<button class="clan-chip" data-w="' + cw + '" aria-label="查看同根词 ' + cw + ' 画像">' + cw + '</button>';
    }).join('');
    var moreN = clan.total - clan.words.length;
    rows.push(
      '<div class="wp-row wp-clan"><span class="wp-tag">🌳 词族</span><span class="wp-val clan-list">' +
      '<b class="clan-root">' + clan.root + '</b><i class="clan-mean">' + (clan.mean ? '(' + clan.mean + ')' : '') + '</i>' +
      (clanChips || '<i class="clan-none">暂无同根词</i>') +
      (moreN > 0 ? '<i class="clan-more">+' + moreN + '</i>' : '') +
      '</span></div>');
  }
  box.innerHTML = rows.join('');
  box.hidden = false;
  /* 提示/揭晓/换一句按钮：每次 openWordDetail 重新渲染并重新接线（innerHTML 覆盖旧节点） */
  var hintBtn = $('wo-cloze-hint'), revealBtn = $('wo-cloze-reveal'), hintText = $('wo-cloze-hinttext');
  var nextBtn = $('wo-cloze-next');
  var sentIdx = 0;
  var fillCloze = function (sentence) {
    var clozeRow = box.querySelector('.wp-cloze .wp-val');
    if (clozeRow) {
      clozeRow.innerHTML = sentence.replace('____', '<b class="cloze-word">' + w + '</b>');
      clozeRow.classList.add('cloze-done');
    }
  };
  hintBtn.onclick = function () {
    var open = hintBtn.getAttribute('aria-expanded') === 'true';
    if (open) {
      hintText.hidden = true;
      hintBtn.setAttribute('aria-expanded', 'false');
      hintBtn.textContent = '🔍 首字母提示';
    } else {
      hintText.textContent = '首字母 ' + w.charAt(0).toUpperCase() + ' · 共 ' + w.length + ' 个字母';
      hintText.hidden = false;
      hintBtn.setAttribute('aria-expanded', 'true');
      hintBtn.textContent = '🔍 收起提示';
    }
  };
  revealBtn.onclick = function () {
    fillCloze(corpus ? blankWordIn(corpus[sentIdx], w) : clozeOf(w));
    hintText.textContent = w + ' — ' + (mean || '');
    hintText.hidden = false;
    revealBtn.disabled = true;
  };
  if (nextBtn) {
    nextBtn.onclick = function () {
      sentIdx = (sentIdx + 1) % corpus.length;
      var clozeRow = box.querySelector('.wp-cloze .wp-val');
      if (clozeRow) {
        clozeRow.innerHTML = blankWordIn(corpus[sentIdx], w);
        clozeRow.classList.remove('cloze-done');
      }
      var idxEl = nextBtn.querySelector('.cloze-idx');
      if (idxEl) idxEl.textContent = (sentIdx + 1) + '/' + corpus.length;
      hintText.hidden = true;
      revealBtn.disabled = false;
    };
  }
  /* 词族行点击互跳：点同根词块 → 直接打开该词的画像（openWordDetail 递归刷新弹层） */
  var clanRow = box.querySelector('.wp-clan');
  if (clanRow) {
    clanRow.addEventListener('click', function (e) {
      var chip = e.target.closest('.clan-chip');
      if (chip && chip.dataset.w && chip.dataset.w !== w) openWordDetail(chip.dataset.w);
    });
  }
  /* r21 例句/词景朗读（S6 约定：TTS 不支持的环境按钮不渲染，流程零阻塞） */
  var speakBtn = $('wo-cloze-speak');
  if (speakBtn) {
    speakBtn.onclick = function () {
      /* 读当前句的完整形态：语料句直接读；模板句把挖空填回目标词再读 */
      var s = corpus ? corpus[sentIdx] : clozeOf(w).replace('____', w);
      TTS.speakText(s);
    };
  }
  box.onclick = function (e) {
    var b = e.target.closest ? e.target.closest('.tts-assoc') : null;
    if (b && b.dataset.w) TTS.speak(b.dataset.w, true);
  };
}

/* ========================= 例句语料（sentences.js，r20 新增） =========================
   · sentencesOf(w)：取语料双句；sentences.js 未加载（部署漏传/离线半更新）安全回退 null，
     画像走 clozeOf 词性模板（兜底不变），易混对比卡走模板填充句。
   · blankWordIn(s, w)：把句中目标词（大小写不敏感、整词边界）替换成 ____（挖空）；
     语料意外缺目标词时句尾补 ____（unit 断言兜住语料质量，正常不触发）。 */
function sentencesOf(w) {
  try {
    if (typeof SENTENCES_OF === 'undefined' || !SENTENCES_OF) return null;
    var arr = SENTENCES_OF[w];
    return (arr && arr.length >= 2) ? arr : null;
  } catch (e) { return null; }
}
function blankWordIn(sentence, w) {
  var re = new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
  if (re.test(sentence)) return sentence.replace(re, '____');
  return sentence + ' (____)';
}
function boldWordIn(sentence, w) {
  var re = new RegExp('\\b(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')\\b', 'i');
  if (re.test(sentence)) return sentence.replace(re, '<b class="cc-hl">$1</b>');
  return sentence + ' <b class="cc-hl">' + w + '</b>';
}

/* ========================= 同根词族图谱（r20 记忆科学二期） =========================
   wordClanOf(w, cap)：以词的主词根为圆心，收集词典内共享该词根的同根词（词根家族包
   同源数据，扩容后 249 词根让词族行覆盖率大幅上升）。返回 {root, mean, words, total}，
   无词根词返回 null（画像隐藏该行）。wordFamily（旧三词版）继续供记忆卡使用。 */
function wordClanOf(w, cap) {
  var p = parseCode(w);
  if (!p || !p.roots.length) return null;
  var root = p.roots[0];
  var clan = [];
  for (var i = 0; i < ALL_WORDS.length; i++) {
    var it = ALL_WORDS[i];
    if (it.w === w) continue;
    var p2 = parseCode(it.w);
    if (p2 && p2.roots.indexOf(root) >= 0) clan.push(it.w);
  }
  return { root: root, mean: codeRootMean(root), words: clan.slice(0, cap || 8), total: clan.length };
}

function renderCustomLists() {
  var wrap = $('custom-lists');
  wrap.innerHTML = '';
  if (!save.customLists.length) {
    wrap.innerHTML = '<p class="hint">还没有自定义词库，粘贴你的单词表就能生成</p>';
    return;
  }
  save.customLists.forEach(function (l) {
    var row = document.createElement('div');
    row.className = 'cl-row';
    row.innerHTML = '<span class="cl-name">📘 ' + l.name + '</span><span class="cl-count">' + l.words.length + ' 词</span>';
    var del = document.createElement('button');
    del.className = 'btn btn-tiny danger';
    del.textContent = '删除';
    del.onclick = function () {
      if (!confirm('删除词库「' + l.name + '」？')) return;
      save.customLists = save.customLists.filter(function (x) { return x.id !== l.id; });
      persist();
      renderCustomLists();
    };
    row.appendChild(del);
    wrap.appendChild(row);
  });
}

function saveCustomList() {
  var name = $('custom-name').value.trim() || '我的词库';
  var text = $('custom-text').value;
  var words = [];
  text.split(/\r?\n/).forEach(function (line) {
    var mt = /^([A-Za-z][A-Za-z'\-]*)\s*[\s:：,，]\s*(.+)$/.exec(line.trim());
    if (mt) words.push([mt[1].toLowerCase(), mt[2].trim()]);
  });
  if (words.length < 3) { alert('至少需要 3 个有效单词行（格式：apple n. 苹果）'); return; }
  /* 量级护栏：词库贴大表后每次答题都要全量 stringify 存档（persist 风暴），中端真机
     每题数百毫秒停顿——这里限制单库与总量 */
  if (words.length > 3000) { alert('单个词库上限 3000 词，请拆分后再保存'); return; }
  var total = 0;
  save.customLists.forEach(function (l) { total += l.words.length; });
  if (save.customLists.length >= 30 || total + words.length > 30000) {
    alert('自定义词库总量已达上限（30 个库 / 30000 词），请先删除一些旧词库'); return;
  }
  save.customLists.push({ id: 'custom_' + Date.now(), name: name, desc: '自定义词库', words: words });
  persist();
  $('custom-name').value = '';
  $('custom-text').value = '';
  alert('已保存词库「' + name + '」，共 ' + words.length + ' 词！出战设置里勾选它即可。');
  renderCustomLists();
}

/* ========================= 设置 ========================= */
/* r21 词书切换下拉：注册表全量渲染——可换的词书（含词）enabled + 词数注记，
   预留槽（kaoyan/ielts/toefl）与未导入的 custom 书 disabled「敬请期待」 */
function renderBookSelect() {
  var sel = $('set-book');
  if (!sel) return;
  var html = '';
  var registered = [];
  try { if (typeof WORD_BOOKS !== 'undefined') registered = WORD_BOOKS; } catch (e) {}
  registered.forEach(function (b) {
    if (!b || !b.id) return;
    var ready = wordBookReady(b.id);
    var label = b.name + (ready ? ('（' + wordBookWordCount(b.id) + ' 词）') : '（敬请期待）');
    html += '<option value="' + b.id + '"' + (ready ? '' : ' disabled') + '>' + label + '</option>';
  });
  sel.innerHTML = html;
  sel.value = activeBookId();
  var hint = $('book-hint');
  if (hint) hint.textContent = '当前词书：' + wordBookName(activeBookId()) + ' —— SRS/错题本/图鉴/成就进度按词书分桶保存，切换互不影响';
}
/* r21 考试目标词书下拉（只列可用的词书） */
function renderExamBookSelect() {
  var sel = $('set-exam-book');
  if (!sel) return;
  var html = '';
  var registered = [];
  try { if (typeof WORD_BOOKS !== 'undefined') registered = WORD_BOOKS; } catch (e) {}
  registered.forEach(function (b) {
    if (!b || !b.id || !wordBookReady(b.id)) return;
    html += '<option value="' + b.id + '">' + b.name + '</option>';
  });
  sel.innerHTML = html;
  var ep = save.examPlan || {};
  sel.value = (ep.book && wordBookReady(ep.book)) ? ep.book : activeBookId();
  updateExamHint();
}
function updateExamHint() {
  var hint = $('exam-hint');
  if (!hint) return;
  var ep = save.examPlan || {};
  if (!examDateOk(ep.date)) { hint.textContent = '未设置考试日期（空态）：主页不显示倒计时徽章，计划按「每日新词目标」排程。'; return; }
  var d = examDailyNew();
  var days = examDaysLeft();
  hint.textContent = days > 0
    ? ('距考试 ' + days + ' 天 · 剩余 ' + d.remain + ' 词 · 自动排程每天新学 ' + d.newN + ' 词（今日到期 ' + d.dueN + ' 词并入当日总量 ' + d.total + '）')
    : (days === 0 ? '今天就是考试日——考前排程已清零，轻装上阵！' : '考试日期已过，重设日期后恢复排程。');
}
function openSettings() {
  showScreen('scr-settings');
  $('set-sound').checked = save.settings.sound;
  $('set-autoplay').checked = save.settings.autoplay;
  $('set-bgm').checked = save.settings.bgm !== false;
  $('set-rate').value = save.settings.rate;
  $('set-sched').value = save.settings.scheduler === 'fsrs' ? 'fsrs' : 'sm2';
  $('set-plan-target').value = String(save.plan.target || 10);
  $('plan-target-val').textContent = String(save.plan.target || 10);
  $('rate-val').textContent = save.settings.rate.toFixed(1);
  $('qt-c2e').checked = save.settings.qtypes.c2e;
  $('qt-e2c').checked = save.settings.qtypes.e2c;
  $('qt-spell').checked = save.settings.qtypes.spell;
  $('qt-listen').checked = save.settings.qtypes.listen;
  $('tts-note').textContent = TTS.ok ? '' : '（当前浏览器暂无英文语音，听音题不可用）';
  $('qt-listen').disabled = !TTS.ok;
  renderBookSelect();
  renderExamBookSelect();
  $('set-exam-date').value = (save.examPlan && save.examPlan.date) || '';
  renderCustomBook();
}

function bindSettings() {
  $('set-sound').onchange = function () { save.settings.sound = this.checked; persist(); };
  $('set-autoplay').onchange = function () { save.settings.autoplay = this.checked; persist(); };
  $('set-bgm').onchange = function () {
    save.settings.bgm = this.checked; persist();
    if (!this.checked) BGM.stop();
    else if (run && !run.ended && $('scr-battle').classList.contains('active')) BGM.start(run.bossStage ? 'boss' : 'normal');
  };
  $('set-rate').oninput = function () {
    save.settings.rate = parseFloat(this.value);
    $('rate-val').textContent = save.settings.rate.toFixed(1);
    persist();
  };
  $('set-sched').onchange = function () {
    var next = this.value === 'fsrs' ? 'fsrs' : 'sm2';
    if (save.settings.scheduler === next) return;
    save.settings.scheduler = next;
    persist();
    /* r20 算法切换提示：FSRS 首次作答时逐词从 st/due 懒派生 D/S，切回 SM-2 原字段保留 */
    toast(next === 'fsrs'
      ? '🧠 已切换到 FSRS 简化版：老档位将在下次复习时平滑换算成 难度×稳定性 双参数'
      : '🔁 已切换回 SM-2 lite：原档位与到期时间原样保留，FSRS 参数已留存');
  };
  $('qt-c2e').onchange = function () { save.settings.qtypes.c2e = this.checked; persist(); };
  $('qt-e2c').onchange = function () { save.settings.qtypes.e2c = this.checked; persist(); };
  $('qt-spell').onchange = function () { save.settings.qtypes.spell = this.checked; persist(); };
  $('qt-listen').onchange = function () { save.settings.qtypes.listen = this.checked; persist(); };
  $('set-plan-target').onchange = function () {
    save.plan.target = parseInt(this.value, 10) || 10;
    $('plan-target-val').textContent = String(save.plan.target);
    persist(); renderPlan();
  };
  /* ---------- r21 词书切换 ---------- */
  $('set-book').onchange = function () {
    var next = this.value;
    if (!setActiveBook(next)) { renderBookSelect(); return; }
    toast('📖 已切换到「' + wordBookName(next) + '」——出题域与学习进度已按词书切换');
    renderBookSelect();
    refreshHome();
  };
  /* ---------- r21 考试倒计时 ---------- */
  $('set-exam-date').onchange = function () {
    var v = this.value || '';
    save.examPlan = save.examPlan || { date: '', book: '' };
    save.examPlan.date = examDateOk(v) ? v : '';
    if (!save.examPlan.book) save.examPlan.book = activeBookId();
    persist();
    updateExamHint();
    refreshHome();
  };
  $('set-exam-book').onchange = function () {
    save.examPlan = save.examPlan || { date: '', book: '' };
    save.examPlan.book = this.value;
    persist();
    updateExamHint();
    refreshHome();
  };
  /* ---------- r21 自定义词书导入 ---------- */
  $('btn-cb-import').onclick = cbImportFlow;
  $('btn-cb-confirm').onclick = cbImportConfirm;
  $('btn-cb-cancel').onclick = cbImportCancel;
  $('btn-cb-clear').onclick = function () {
    if (!save.customBook) return;
    if (!confirm('清除自定义词书「' + save.customBook.name + '」？（词书内词的学习进度保留在 custom 桶，重新导入同名词条可续用）')) return;
    save.customBook = null;
    collPoolMemo = null;
    persist();
    renderCustomBook();
    renderBookSelect();
    toast('自定义词书已清除');
  };
  $('btn-reset').onclick = function () {
    if (!confirm('确定清空全部进度（掌握度、金币、记录）？此操作不可恢复！')) return;
    persistCancel();   /* 撤销挂起的防抖写入，否则 pagehide 落盘会把旧档写回去 */
    try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
    location.reload();
  };
  $('btn-export').onclick = function () { openIO('export'); };
  $('btn-import').onclick = function () { openIO('import'); };
  $('io-cancel').onclick = closeIO;
  $('io-copy').onclick = function () {
    var ta = $('io-text');
    ta.focus(); ta.select();
    try { document.execCommand('copy'); toast('已复制，粘贴到别处保存即可'); } catch (e) { toast('请手动全选复制'); }
  };
  $('io-ok').onclick = function () {
    if (ioMode === 'poison') { handlePoisonPaste($('io-text').value); return; }
    if (ioMode !== 'import') { closeIO(); return; }
    try {
      var data = JSON.parse($('io-text').value);
      if (!data || typeof data !== 'object' || !data.settings || !data.mastery) throw new Error('bad');
      /* 白名单清洗后再落盘：字段类型/数值范围不合格的脏档（mastery 字符串、巨量 xp、
         负 lv…）此前会原样持久化，之后每次启动在随机位置引爆（答一题死一题 / 主线程
         冻结 / 结算 RangeError）。清洗后仍不合格的条目就地修正或丢弃。 */
      var cleaned = sanitizeSave(data);
      persistCancel();   /* 撤销挂起的防抖写入，避免旧档在 reload 前覆盖导入档 */
      localStorage.setItem(SAVE_KEY, JSON.stringify(cleaned));
      location.reload();
    } catch (e) { toast('导入失败：存档格式不正确'); }
  };
}

/* ========================= 自定义词书导入（r21） =========================
   设置页粘贴导入（每行『word,释义』或制表符分隔）→ 校验 + 去重 + 上限 2000 词 +
   导入预览确认 → save.customBook 进全链路（出战/复习默认域、SRS 分桶 custom 桶、
   图鉴、词境工坊词源）。解析是纯函数（unit 直测）；导入不改既有 builtin 桶。 */
function parseCustomBookText(text) {
  var words = [], seen = {}, badLines = [], dupN = 0, capCut = 0;
  String(text || '').split(/\r?\n/).forEach(function (line) {
    var t = line.trim();
    if (!t) return;
    /* 每行『word,释义』或制表符/分号/全角逗号分隔；释义可含逗号（首个分隔符切分）。
       词形允许字母开头 + 字母/数字（mp3/wifi6 这类词），撇号与连字符合法 */
    var mt = /^([A-Za-z][A-Za-z0-9'\-]{0,47})[\t,，;；:：]\s*(.{1,120})$/.exec(t);
    if (!mt) { badLines.push(t.slice(0, 24)); return; }
    var w = mt[1].toLowerCase();
    if (seen[w]) { dupN++; return; }
    if (words.length >= CUSTOM_BOOK_MAX) { capCut++; return; }
    seen[w] = 1;
    words.push([w, mt[2].trim()]);
  });
  return { words: words, dupN: dupN, badLines: badLines, capCut: capCut };
}
var cbPreview = null;   /* 待确认的导入预览 { name, words, dupN, badLines, capCut } */
function cbImportFlow() {
  var name = ($('cb-name').value || '').trim() || '我的词书';
  var parsed = parseCustomBookText($('cb-text').value);
  var box = $('cb-preview'), sum = $('cb-preview-sum'), listEl = $('cb-preview-list');
  if (parsed.words.length < 4) {
    cbPreview = null;
    box.hidden = true;
    $('cb-hint').textContent = parsed.words.length
      ? '有效词条不足 4 个（解析出 ' + parsed.words.length + ' 个，坏行 ' + parsed.badLines.length + '：' + parsed.badLines.slice(0, 3).join(' / ') + '）——格式：word,释义（逗号或制表符分隔）'
      : '没有解析到有效词条——每行一个：word,释义（逗号或制表符分隔），如 abandon,v. 放弃';
    return;
  }
  cbPreview = { name: name.slice(0, 40), words: parsed.words, dupN: parsed.dupN, badLines: parsed.badLines, capCut: parsed.capCut };
  box.hidden = false;
  sum.innerHTML = '📥 预览：<b>' + parsed.words.length + '</b> 词（去重 ' + parsed.dupN + ' · 坏行 ' + parsed.badLines.length +
    (parsed.capCut ? ' · 超上限截断 ' + parsed.capCut : '') + '）· 词书名「' + name + '」' +
    (parsed.badLines.length ? '<br><span class="hint">无法解析的行已忽略（前 3 行）：' + parsed.badLines.slice(0, 3).join(' / ') + '</span>' : '');
  listEl.innerHTML = parsed.words.slice(0, 8).map(function (p) {
    return '<div class="cb-row"><b>' + p[0] + '</b><span>' + p[1] + '</span></div>';
  }).join('') + (parsed.words.length > 8 ? '<p class="hint">… 以及其余 ' + (parsed.words.length - 8) + ' 词</p>' : '');
  $('btn-cb-confirm').focus();
}
function cbImportConfirm() {
  if (!cbPreview) return;
  save.customBook = { name: cbPreview.name, words: cbPreview.words };
  collPoolMemo = null;   /* 搭配池按新词典重算（头词锚定过滤） */
  cbPreview = null;
  persist();
  $('cb-preview').hidden = true;
  $('cb-text').value = '';
  $('cb-name').value = '';
  $('cb-hint').textContent = '';
  renderCustomBook();
  renderBookSelect();
  renderExamBookSelect();
  toast('📖 自定义词书「' + save.customBook.name + '」已导入（' + save.customBook.words.length + ' 词）——设置页顶部可切换到它出战');
  refreshHome();
}
function cbImportCancel() {
  cbPreview = null;
  $('cb-preview').hidden = true;
}
function renderCustomBook() {
  var info = $('cb-info'), clearBtn = $('btn-cb-clear');
  if (!info) return;
  if (save.customBook) {
    info.innerHTML = '<span class="chip">📖 ' + save.customBook.name + '</span><span class="chip">📚 ' +
      save.customBook.words.length + ' 词</span><span class="chip">🧠 学习进度在 custom 桶</span>';
    clearBtn.hidden = false;
  } else {
    info.innerHTML = '<span class="hint">尚未导入自定义词书（导入后进出战域、SRS 分桶、图鉴与词境工坊词源）</span>';
    clearBtn.hidden = true;
  }
}

/* ========================= 存档导出 / 导入 ========================= */
var ioMode = 'export';
function openIO(mode, payload) {
  ioMode = mode;
  var titles = {
    'export': '📤 导出存档（复制下面这段文本保管）',
    'import': '📥 导入存档（粘贴之前导出的文本）',
    'poison': '☠️ 投毒挑战码（粘贴好友发来的码应战）',
    'poison-export': '⚔️ 投毒挑战码已生成（复制发给好友，区分大小写）',
    'result-export': '📨 成绩码（复制回贴给出题者）'
  };
  $('io-title').textContent = titles[mode] || titles['export'];
  $('io-ok').textContent = mode === 'poison' ? '⚔️ 应战！' : (mode === 'import' ? '确定' : '关闭');
  /* 按钮行随模式自适应：只读导出态「关闭」即关闭，不再并排多一个同义的「取消」；
     粘贴类（导入/应战）没有可复制内容，藏掉「复制」防复制空文本还提示「已复制」 */
  var ioReadOnly = (mode === 'export' || mode === 'poison-export' || mode === 'result-export');
  $('io-cancel').hidden = ioReadOnly;
  $('io-copy').hidden = (mode === 'import' || mode === 'poison');
  var ta = $('io-text');
  ta.value = mode === 'export' ? JSON.stringify(save) : (payload !== undefined ? payload : '');
  ta.placeholder = mode === 'poison' ? '在此粘贴好友发来的挑战码…' : '';
  ta.readOnly = (mode === 'export' || mode === 'poison-export' || mode === 'result-export');
  var logEl = $('io-poison-log');
  if (mode === 'poison') { renderPoisonLog(logEl); logEl.hidden = false; }
  else logEl.hidden = true;
  $('io-overlay').hidden = false;
  if (mode === 'export' || mode === 'poison-export' || mode === 'result-export') {
    /* 只读三态也走 overlayFocusIn 记下触发元素（此前只 setTimeout 落焦文本域，
       overlayFocusReturn 是空，关闭后焦点掉回 BODY，Tab 要从主页第一个控件重新数起） */
    overlayFocusIn('io-overlay', '#io-text');
    setTimeout(function () { ta.focus(); ta.select(); }, 60);
  } else {
    overlayFocusIn('io-overlay', '#io-text');   /* 粘贴态也直接落焦文本域（此前焦点留在触发按钮上） */
  }
}

/* io 弹层统一关闭口（关闭/确定/Esc 三条路径共用）：焦点归还触发元素 */
function closeIO() {
  $('io-overlay').hidden = true;
  overlayFocusBack();
}

/* ========================= 投毒挑战码（纯本地，零服务器） =========================
   挑战码 12-18 位，字符集 0-9 a-z A-Z _ -（区分大小写），双方词库一致即互通：
     [0]  'W' 挑战码 / 'R' 成绩码
     [1]  挑战码 v1（词缀 0-4）：BOSS 词缀*12 + 复仇词数N*3 + 词对数M（N+2M ≤ 5）
          挑战码 v2（词缀 5+，旧版无法解）：[1]=60+词缀高位(0-3)，[2]=词缀*12+N*3+M
          成绩码：胜负*32 + 毒词总数T
     [2]  成绩码专用：攻克位掩码（bit i = 第 i 个毒词被击败）；挑战码 v2 为扩展词缀位
     ...  毒词（词典去重序列索引，每词 2 字符）→ 每词掌握度 lv0-5（每 2 词 1 字符）
          → 随机填充位（凑满 12 位）→ 校验位（加权和 mod 64）
   应战规则：怪物血量 = 5 - 出题者对该词的掌握度（限 1-4，lv 越低怪越硬）
   ================================================================================ */
var POISON_CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_-';
var POISON_MIN_LEN = 12;

/* 词库指纹：内置词按出现顺序去重（与 words.js 一一对应）。
   惰性构建：words.js 加载失败（404 / 部署漏传 / SW 离线回落把 index.html 当 JS 吐出）
   时，此前的顶层 IIFE 直接 ALL_WORDS.forEach 抛 ReferenceError → init()/bindEvents()
   全部不执行 → 主页「看得见但全死」。现在顶层零依赖，缺失由 init() 显示可恢复提示。 */
var ENC_WORDS = null, ENC_INDEX = null;
function buildEnc() {
  if (ENC_WORDS) return ENC_WORDS;
  try {
    if (typeof ALL_WORDS === 'undefined' || !ALL_WORDS || !ALL_WORDS.length) return null;
    var seen = {}, arr = [];
    ALL_WORDS.forEach(function (it) { if (!seen[it.w]) { seen[it.w] = 1; arr.push(it.w); } });
    ENC_WORDS = arr;
    ENC_INDEX = {};
    arr.forEach(function (w, i) { ENC_INDEX[w] = i; });
  } catch (e) { ENC_WORDS = null; ENC_INDEX = null; return null; }
  return ENC_WORDS;
}

function pEncode2(n) { return POISON_CHARS.charAt(Math.floor(n / 64)) + POISON_CHARS.charAt(n % 64); }
function pDecode2(s, i) {
  var a = POISON_CHARS.indexOf(s.charAt(i)), b = POISON_CHARS.indexOf(s.charAt(i + 1));
  if (a < 0 || b < 0) return -1;
  return a * 64 + b;
}
function pChecksum(s) {
  var h = 0;
  for (var i = 0; i < s.length; i++) h = (h + s.charCodeAt(i) * (i + 7)) % 64;
  return POISON_CHARS.charAt(h);
}
function pFinish(body) {   /* 随机填充到最短 12 位，再追加校验位 */
  while (body.length < POISON_MIN_LEN - 1) body += POISON_CHARS.charAt(Math.floor(Math.random() * 64));
  return body + pChecksum(body);
}
function pValidate(c) {
  var m = c && c.charAt ? c.charAt(0).toUpperCase() : '';
  if (m !== 'W' && m !== 'R') return false;
  if (!c || c.length < POISON_MIN_LEN || c.length > 18) return false;
  for (var i = 0; i < c.length; i++) if (POISON_CHARS.indexOf(c.charAt(i)) < 0) return false;
  return pChecksum(c.slice(0, -1)) === c.charAt(c.length - 1);
}
function lvOf(w) {
  var m = save.mastery[w];
  return Math.max(0, Math.min(5, (m && m.lv) || 0));
}

/* 易混淆词对 Top-N（与图鉴 renderConfuse 同源逻辑），仅保留词典内词 */
function topConfusePairs(max) {
  var seenPair = {}, rows = [];
  for (var w in (save.confuse || {})) {
    var others = save.confuse[w];
    for (var o in others) {
      var key = [w, o].sort().join('|');
      if (seenPair[key]) { seenPair[key].n = Math.max(seenPair[key].n, others[o]); continue; }
      seenPair[key] = { a: w, b: o, n: others[o] };
    }
  }
  Object.keys(seenPair).forEach(function (k) { rows.push(seenPair[k]); });
  rows.sort(function (x, y) { return y.n - x.n; });
  if (!buildEnc()) return [];   /* 词库未加载：无内置词可配对 */
  return rows.filter(function (p) {
    return p.a !== p.b && ENC_INDEX[p.a] !== undefined && ENC_INDEX[p.b] !== undefined;
  }).slice(0, max);
}

/* 结算页「投毒」：把本场复仇怪物 + 混淆词对 + 1 条随机 BOSS 词缀编码成挑战码 */
function buildPoisonCode() {
  if (!run || !run.records || !buildEnc()) return null;
  var revs = run.records.filter(function (r) {
    return r.wrong >= 2 && ENC_INDEX[r.w] !== undefined;   /* 二次答错入队的复仇词 */
  }).sort(function (a, b) { return b.wrong - a.wrong; }).map(function (r) { return r.w; });
  var pairs = topConfusePairs(2).filter(function (p) {
    return revs.slice(0, 3).indexOf(p.a) < 0 || revs.slice(0, 3).indexOf(p.b) < 0;   /* 两词都已是复仇词的词对不再重复编码 */
  });
  var nR = Math.min(revs.length, 3);
  var nP = Math.min(pairs.length, Math.floor((5 - nR) / 2));
  if (!nR && !nP) return null;
  var words = revs.slice(0, nR);
  pairs.slice(0, nP).forEach(function (p) { words.push(p.a, p.b); });
  var T = words.length;
  var bossKeys = Object.keys(BOSS_MODS);
  var bossIdx = Math.floor(Math.random() * bossKeys.length);
  var mix = nR * 3 + nP;
  var body = 'W';
  if (bossIdx <= 4) {
    body += POISON_CHARS.charAt(bossIdx * 12 + mix);            /* v1：单字符装下词缀 0-4 */
  } else {
    var v = bossIdx * 12 + mix;                                  /* 14 条词缀 ≤ 13*12+11 = 167 < 256，v2 容量充足 */
    body += POISON_CHARS.charAt(60 + (v >> 6)) + POISON_CHARS.charAt(v & 63);   /* v2 转义 */
  }
  words.forEach(function (w) { body += pEncode2(ENC_INDEX[w]); });
  for (var i = 0; i < T; i += 2) {
    body += POISON_CHARS.charAt(lvOf(words[i]) * 6 + (i + 1 < T ? lvOf(words[i + 1]) : 0));
  }
  var seenW = {}, uniq = [];
  words.forEach(function (w) { if (!seenW[w]) { seenW[w] = 1; uniq.push(w); } });
  save.poisonIssued = { words: uniq, boss: bossKeys[bossIdx], t: Date.now() };
  markPoisonSetPending(uniq);   /* 发码即记账：写入待回贴的「我布的毒」骨架，「投毒新手」即时解锁 */
  persist();
  return pFinish(body);
}

function decodePoisonCode(c) {
  if (!pValidate(c) || c.charAt(0).toUpperCase() !== 'W') return null;
  var b1 = POISON_CHARS.indexOf(c.charAt(1));
  if (b1 < 0) return null;
  var bossIdx, mix, pos;
  if (b1 < 60) {
    bossIdx = Math.floor(b1 / 12); mix = b1 % 12; pos = 2;       /* v1：词缀 0-4 */
  } else {
    var b2 = POISON_CHARS.indexOf(c.charAt(2));
    if (b2 < 0) return null;
    var packedV = (b1 - 60) * 64 + b2;                           /* v2 转义：词缀 5+ */
    bossIdx = Math.floor(packedV / 12); mix = packedV % 12; pos = 3;
  }
  var nR = Math.floor(mix / 3), nP = mix % 3;
  if (nR > 3 || nP > 2 || nR + 2 * nP > 5) return null;
  var T = nR + 2 * nP;
  if (c.length < pos + 2 * T + Math.ceil(T / 2) + 1) return null;
  var enc = buildEnc();
  if (!enc) return null;   /* 词库未加载：无法解码 */
  var words = [], i, idx;
  for (i = 0; i < T; i++) {
    idx = pDecode2(c, pos); pos += 2;
    if (idx < 0 || idx >= enc.length) return null;
    words.push(enc[idx]);
  }
  var lvs = [];
  for (i = 0; i < T; i += 2) {
    var v = POISON_CHARS.indexOf(c.charAt(pos)); pos++;
    if (v < 0) return null;
    lvs.push(Math.floor(v / 6));
    if (i + 1 < T) lvs.push(v % 6);
  }
  var bossKeys = Object.keys(BOSS_MODS);
  if (!bossKeys[bossIdx]) return null;
  var revs = words.slice(0, nR).map(function (w, k) { return { w: w, lv: lvs[k] }; });
  var pairs = [];
  for (i = 0; i < nP; i++) {
    pairs.push([
      { w: words[nR + i * 2], lv: lvs[nR + i * 2] },
      { w: words[nR + i * 2 + 1], lv: lvs[nR + i * 2 + 1] }
    ]);
  }
  var items = words.map(function (w, k) { return { w: w, lv: lvs[k] }; });
  return { boss: bossKeys[bossIdx], revs: revs, pairs: pairs, items: items, words: words, lvs: lvs };
}

/* 噩梦关卡：用挑战码里的毒词作为显式词池注入 startRun（同 startDrill/startDuel 通道） */
function startNightmare(pd) {
  var pool = [];
  (pd.items || []).forEach(function (item) {
    var m = meaningOfAny(item.w);
    if (m && !pool.some(function (x) { return x.w === item.w; })) pool.push({ w: item.w, m: m });
  });
  if (!pool.length) { toast('挑战码里的毒词不在当前词库中'); return; }
  var lvMap = {};
  (pd.items || []).forEach(function (item) { lvMap[item.w] = item.lv; });
  var confuseMap = {};
  (pd.pairs || []).forEach(function (p) {
    (confuseMap[p[0].w] = confuseMap[p[0].w] || []).push(p[1].w);
    (confuseMap[p[1].w] = confuseMap[p[1].w] || []).push(p[0].w);
  });
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  startRun('adventure', ids, 'normal', pool);
  run.poison = { data: pd, words: pool.map(function (x) { return x.w; }), lvMap: lvMap, confuseMap: confuseMap };
  run.poisonAffix = pd.boss;
  markModSeen(pd.boss);   /* 词缀图鉴：应战也算遭遇过这条词缀 */
  run.poisonCleared = {};
  run.stageSize = pool.length;   /* 单一毒池一战定胜负 */
  run.unitCtx = null;
  run.unitSet = null;
  applyTheme(4);
  updateHUD();
  var mod = BOSS_MODS[pd.boss];
  showBanner('☠️ 噩梦毒池', '出题者的毒词 ×' + pool.length + ' · 血量随其掌握度反转' +
    (mod ? '<br>⚠️ 词缀 ' + mod.icon + ' ' + mod.name + '：' + mod.desc : ''),
    function () { nextMonster(); }, 2500);
}

/* 成绩码：谁攻克了哪些毒词 */
function buildResultCode() {
  if (!run || !run.poison || !run.poison.words.length || !buildEnc()) return null;
  var words = run.poison.words;
  var cleared = run.poisonCleared || {};
  var mask = 0;
  words.forEach(function (w, i) { if (cleared[w]) mask |= (1 << i); });
  var win = run.ended === 'done' ? 1 : 0;
  var T = words.length;
  var body = 'R' + POISON_CHARS.charAt(win * 32 + T) + POISON_CHARS.charAt(mask);
  words.forEach(function (w) { body += pEncode2(ENC_INDEX[w]); });
  return pFinish(body);
}

function decodeResultCode(c) {
  if (!pValidate(c) || c.charAt(0).toUpperCase() !== 'R') return null;
  var f = POISON_CHARS.indexOf(c.charAt(1));
  var win = f >= 32 ? 1 : 0, T = f % 32;
  var mask = POISON_CHARS.indexOf(c.charAt(2));
  if (T < 1 || T > 5 || mask < 0 || f < 0) return null;
  if (c.length < 3 + 2 * T + 1) return null;
  var enc = buildEnc();
  if (!enc) return null;   /* 词库未加载：无法解码 */
  var words = [], cleared = [];
  for (var i = 0; i < T; i++) {
    var idx = pDecode2(c, 3 + i * 2);
    if (idx < 0 || idx >= enc.length) return null;
    var w = enc[idx];
    words.push(w);
    if (mask & (1 << i)) cleared.push(w);
  }
  return { win: !!win, words: words, cleared: cleared, total: T };
}

/* 发码即记账：挑战码成功生成就写入一条「我布的毒」骨架条目（待回贴），
   「投毒新手」成就随之即时解锁；好友回贴战报后由 receiveResultReport 原位更新为真实战绩 */
function markPoisonSetPending(words) {
  save.poisonLog = save.poisonLog || [];
  var wk = words.slice().sort().join('|');
  var hit = null;
  for (var i = 0; i < save.poisonLog.length; i++) {
    var e = save.poisonLog[i];
    if (e && e.role === 'set' && e.pending && e.words &&
        e.words.slice().sort().join('|') === wk) { hit = e; break; }   /* 同一组毒词重复发码：只刷新时间，不重复记账 */
  }
  if (hit) {
    hit.t = Date.now();
  } else {
    save.poisonLog.unshift({ role: 'set', words: words.slice(), cleared: 0, total: words.length, win: null, pending: true, t: Date.now() });
    if (save.poisonLog.length > 20) save.poisonLog.length = 20;
  }
  checkAch();
}

/* 战绩：谁毒倒了谁（本地存档，向后兼容旧 wq_save_v1） */
function logPoison(entry) {
  entry.t = Date.now();
  save.poisonLog = save.poisonLog || [];
  save.poisonLog.unshift(entry);
  if (save.poisonLog.length > 20) save.poisonLog.length = 20;
  persist();
  checkAch();
}
function poisonAgo(t) {
  var d = Date.now() - t;
  if (d < 60e3) return '刚刚';
  if (d < 3600e3) return Math.floor(d / 60e3) + ' 分钟前';
  if (d < 86400e3) return Math.floor(d / 3600e3) + ' 小时前';
  return Math.floor(d / 86400e3) + ' 天前';
}
function renderPoisonLog(el) {
  var log = save.poisonLog || [];
  if (!log.length) {
    el.innerHTML = '<p class="hint">还没有投毒战绩——结算页「⚔️ 投毒」发出挑战，或在上面粘贴好友的挑战码，这里记录谁毒倒了谁</p>';
    return;
  }
  var html = '<div class="io-log-title">🏆 投毒战绩</div>';
  log.slice(0, 5).forEach(function (e, idx) {
    var role = e.role === 'set' ? '☠️ 我布的毒' : '🗡️ 我闯的毒';
    var outcome = e.role === 'set'
      ? (e.win ? '对方通关 · 毒计被破解' : '对方未通关 · 毒计成功')
      : (e.win ? '通关成功' : '未能通关');
    /* 发码即记账的骨架条目：回贴前没有真实胜负，不冒充「毒计成功」 */
    if (e.pending) outcome = '等待好友回贴战报';
    var stat = (e.pending || e.cleared === undefined)
      ? '毒词 ×' + (e.total || (e.words || []).length || '?')
      : '攻克 ' + e.cleared + '/' + e.total;
    html += '<div class="io-log-row"><span class="io-log-role">' + role + '</span>' +
      '<span class="io-log-out">' + stat + ' · ' + outcome + '</span>' +
      '<span class="io-log-time">' + poisonAgo(e.t) + '</span>' +
      '<button class="btn btn-tiny io-log-share" data-idx="' + idx + '" title="生成这张战绩的分享卡">🖼</button></div>';
  });
  el.innerHTML = html;
}

/* 粘贴入口统一分发：W 开头 = 挑战码（应战），R 开头 = 成绩码（战报），R1. 开头 = 接力码（提示去设置页） */
function handlePoisonPaste(raw) {
  var c = (raw || '').trim();
  if (!c) { toast('请先粘贴挑战码'); return; }
  if (c.indexOf(RELAY_TEXT_PREFIX) === 0) {
    toast('这是接力码：请到 设置 → 📲 接力码 粘贴恢复');
    return;
  }
  if (c.charAt(0).toUpperCase() === 'R') {
    var rep = decodeResultCode(c);
    if (!rep) { toast('成绩码无效，请检查是否完整复制'); return; }
    receiveResultReport(rep);
    closeIO();
    return;
  }
  var pd = decodePoisonCode(c);
  if (!pd) { toast('挑战码无效，请检查是否完整复制（区分大小写）'); return; }
  closeIO();
  startNightmare(pd);
}
function receiveResultReport(rep) {
  var issued = save.poisonIssued;
  var pSet = function (arr) { return arr.slice().sort().join('|'); };
  var mine = !!(issued && issued.words && issued.words.length === rep.words.length &&
    pSet(issued.words) === pSet(rep.words));
  /* 发码时已写入的待回贴骨架：战报一到原位更新为真实战绩，不再重复插入 */
  var hit = null;
  var log = save.poisonLog || [];
  for (var i = 0; i < log.length; i++) {
    var e = log[i];
    if (e && e.role === 'set' && e.pending && e.words &&
        e.words.length === rep.words.length && pSet(e.words) === pSet(rep.words)) { hit = e; break; }
  }
  if (hit) {
    hit.cleared = rep.cleared.length;
    hit.total = rep.total;
    hit.win = rep.win;
    hit.mine = true;   /* 骨架条目只有本机发码才会写入——必为自己布的毒 */
    hit.pending = false;
    hit.t = Date.now();
    persist();
    checkAch();
  } else {
    logPoison({
      role: 'set',
      words: rep.words.slice(),
      cleared: rep.cleared.length,
      total: rep.total,
      win: rep.win,
      mine: mine
    });
  }
  var head = mine ? '☠️ 你的毒计战报' : '📨 收到一份战报';
  var body = rep.win
    ? (mine ? '对方攻克了全部 ' + rep.total + ' 个毒词，毒计被破解！' : '对方通关，攻克 ' + rep.cleared.length + '/' + rep.total)
    : (mine ? '对方倒在你的毒池里，仅攻克 ' + rep.cleared.length + '/' + rep.total + '，毒计成功！' : '对方攻克 ' + rep.cleared.length + '/' + rep.total + '，未能通关');
  toast(head + '：' + body);
  if (!rep.win) Confetti.burst(80);
}

function doPoisonExport() {
  if (!run || !run.records) { toast('结算数据已失效'); return; }
  var code = buildPoisonCode();
  if (!code) { toast('本局没有可投毒的内容——需要答错 2 次的复仇词或混淆词对'); return; }
  /* 一键投毒：环境允许时直接进剪贴板，省一步「复制」 */
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(function () {
        toast('⚔️ 投毒挑战码已自动复制，直接粘贴发给好友！');
      }, function () {});
    }
  } catch (e) {}
  openIO('poison-export', code);
}
function doResultExport() {
  var code = buildResultCode();
  if (!code) { toast('成绩码生成失败'); return; }
  openIO('result-export', code);
}

/* ========================= 双人热座对决（本地同屏轮流）=========================
   与战斗引擎完全独立（无 run 对象）：🔥 红队与 ❄️ 蓝队在同一台设备上轮流作答，
   各答 6 题（同一词库抽词、互不重复），每题 12 秒限时；得分 = 10 + 剩余秒数 +
   当前连击 ×2。作答间有交接横幅盖住题目防偷看。
   学习数据零损失：每题作答照常走 updateMastery / bumpToday / logAnswer，
   答错选择题也照常记入混淆档案。 */
var duel = null;
var duelTimerIv = null;
var DUEL_ROUNDS = 6;    /* 每人题数 */
var DUEL_SEC = 12;      /* 每题限时（秒） */
var DUEL_PLAYERS = [
  { icon: '🔥', name: '红队' },
  { icon: '❄️', name: '蓝队' }
];
function stopDuelTimer() {
  if (duelTimerIv) { clearInterval(duelTimerIv); duelTimerIv = null; }
}
function duelPool() {
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  var pool = buildPool(ids).filter(function (x) { return x.m; });
  if (pool.length < DUEL_ROUNDS * 2) pool = buildPool(['cet4']).filter(function (x) { return x.m; });
  return pool;
}
function openDuel() {
  if (!buildEnc()) { showLoadFail(); return; }
  stopDuelTimer();
  duel = null;
  showScreen('scr-duel');
  $('duel-intro').hidden = false;
  $('duel-play').hidden = true;
  $('duel-done').hidden = true;
  $('btn-duel-start').hidden = false;
  $('btn-duel-start').textContent = '⚔️ 开始对决';
  var d = save.duel || { plays: 0, p1wins: 0, p2wins: 0 };
  $('duel-career').textContent = '历史战绩：对战 ' + (d.plays || 0) + ' 场 · 🔥 红队胜 ' + (d.p1wins || 0) +
    ' 场 · ❄️ 蓝队胜 ' + (d.p2wins || 0) + ' 场';
}
function closeDuel() {
  stopDuelTimer();
  duel = null;
  showScreen('scr-home');
  refreshHome();
}
function startDuelGame() {
  if (!buildEnc()) { showLoadFail(); return; }
  var pool = duelPool();
  if (pool.length < DUEL_ROUNDS * 2) { toast('词库词量不足（至少 ' + (DUEL_ROUNDS * 2) + ' 词），无法对决'); return; }
  stopDuelTimer();
  duel = {
    pool: pool,
    words: shuffle(pool).slice(0, DUEL_ROUNDS * 2),
    qi: 0, turn: 0, phase: 'handoff',
    scores: [0, 0], combos: [0, 0], maxCombo: [0, 0], correct: [0, 0],
    q: null, end: 0, paused: 0
  };
  $('duel-intro').hidden = true;
  $('duel-done').hidden = true;
  $('duel-play').hidden = false;
  $('btn-duel-start').hidden = true;
  duelHandoff();
}
function duelScoreboard() {
  if (!duel) return;
  for (var s = 0; s < 2; s++) {
    var side = $('duel-side' + s);
    if (side) side.classList.toggle('turn', duel.phase !== 'done' && (duel.turn % 2) === s);
    var sc = $('duel-score' + s);
    if (sc) sc.textContent = duel.scores[s];
    var cb = $('duel-combo' + s);
    if (cb) cb.textContent = duel.combos[s] >= 2 ? '🔥×' + duel.combos[s] : '';
  }
}
function duelHandoff() {
  if (!duel) return;
  duel.phase = 'handoff';
  var p = DUEL_PLAYERS[duel.turn % 2];
  $('duel-qarea').hidden = true;
  $('duel-handoff').hidden = false;
  $('duel-ho-face').textContent = p.icon;
  $('duel-ho-txt').textContent = '轮到 ' + p.name;
  $('duel-ho-sub').textContent = '第 ' + (Math.floor(duel.turn / 2) + 1) + '/' + DUEL_ROUNDS + ' 题 · 全场 ' +
    (DUEL_ROUNDS * 2) + ' 问 · 每题 ' + DUEL_SEC + ' 秒';
  duelScoreboard();
  /* r15 遗留清零：#duel-qarea 隐藏会带走焦点（上一题选项正持有焦点），焦点掉 BODY 后
     Tab 要从文档头重新数起；键盘作答后焦点还可能留在屏容器上，下一位玩家仍要 Tab 找按钮。
     交接横幅的唯一动作就是「我准备好了」——每次出现都把焦点显式交给它，递过设备的
     下一位玩家按 Enter/空格即开题 */
  if (!$('duel-handoff').contains(document.activeElement)) {
    try { $('btn-duel-ready').focus({ preventScroll: true }); } catch (e) { try { $('btn-duel-ready').focus(); } catch (e2) {} }
  }
}
function duelReady() {
  if (!duel || duel.phase !== 'handoff') return;
  duelShowQ();
}
/* 干扰项：同首字母 > 同词性 > 同长度 优先（轻量版 distractors，不依赖 run） */
function duelOptions(word) {
  var cands = duel.pool.filter(function (x) { return x.w !== word.w && x.m !== word.m; });
  var scored = cands.map(function (x) {
    var s = Math.random();
    if (x.w.charAt(0) === word.w.charAt(0)) s += 1.5;
    if (x.w.length === word.w.length) s += 0.5;
    var p1 = posOf(x.m), p2 = posOf(word.m);
    if (p1 && p1 === p2) s += 1;
    return { x: x, s: s };
  }).sort(function (a, b) { return b.s - a.s; });
  var words = [word.w];
  for (var i = 0; i < scored.length && words.length < 4; i++) {
    if (words.indexOf(scored[i].x.w) < 0) words.push(scored[i].x.w);
  }
  words = shuffle(words);
  return { words: words, answer: words.indexOf(word.w) };
}
function duelShowQ() {
  if (!duel) return;
  duel.phase = 'q';
  var word = duel.words[duel.qi % duel.words.length];
  var opts = duelOptions(word);
  duel.q = { word: word, options: opts.words, answer: opts.answer, locked: false };
  var p = DUEL_PLAYERS[duel.turn % 2];
  $('duel-handoff').hidden = true;
  $('duel-qarea').hidden = false;
  $('duel-qtype').textContent = p.icon + ' ' + p.name + ' · 第 ' + (duel.qi + 1) + '/' + (DUEL_ROUNDS * 2) + ' 问 · 看中文选英文';
  $('duel-prompt').textContent = word.m;
  $('duel-reveal').hidden = true;
  var wrap = $('duel-opts');
  wrap.innerHTML = '';
  wrap.className = 'q-options';
  duel.q.options.forEach(function (o, i) {
    var b = document.createElement('button');
    b.className = 'q-opt';
    b.innerHTML = '<i class="key-num">' + (i + 1) + '</i>' + o;
    b.onclick = function () { duelAnswer(i); };
    wrap.appendChild(b);
  });
  duelScoreboard();
  /* r15 遗留清零（对称）：duelHandoff 把焦点交给 #btn-duel-ready 后，本函数隐藏
     交接横幅又把焦点抖掉到 BODY。照战斗页 renderQuestion 的锚点惯例（不预选选项，
     避免读屏/视觉偏差第一项），焦点落回 #scr-duel 屏容器（tabindex=-1，不进 Tab 序），
     键盘 1-4 数字键照常作答、Tab 从屏内继续 */
  if (document.activeElement === document.body || $('duel-handoff').contains(document.activeElement)) {
    try { $('scr-duel').focus({ preventScroll: true }); } catch (e) { try { $('scr-duel').focus(); } catch (e2) {} }
  }
  duel.end = Date.now() + DUEL_SEC * 1000;
  duel.paused = 0;
  startDuelTimer();
}
function startDuelTimer() {
  stopDuelTimer();
  duelTimerIv = setInterval(function () {
    if (!duel || duel.phase !== 'q') return;
    var left = Math.max(0, duel.end - Date.now());
    var fill = $('duel-timer-fill');
    if (fill) {
      fill.style.width = (left / (DUEL_SEC * 1000) * 100) + '%';
      fill.className = 'duel-timer-fill' + (left < 3000 ? ' danger' : '');
    }
    if (left <= 0) duelAnswer(-1);
  }, 100);
}
/* 切后台暂停计时：回来后从剩余时间继续，不让对手被判超时 */
document.addEventListener('visibilitychange', function () {
  if (!duel || duel.phase !== 'q') return;
  if (document.hidden) {
    duel.paused = Math.max(0, duel.end - Date.now());
    stopDuelTimer();
  } else if (duel.paused > 0) {
    duel.end = Date.now() + duel.paused;
    duel.paused = 0;
    startDuelTimer();
  }
});
function duelAnswer(i) {
  if (!duel || duel.phase !== 'q' || !duel.q || duel.q.locked) return;
  duel.q.locked = true;
  stopDuelTimer();
  duel.phase = 'reveal';
  var q = duel.q;
  var ok = i === q.answer;
  var me = duel.turn % 2;
  duel.combos[me] = ok ? duel.combos[me] + 1 : 0;
  duel.maxCombo[me] = Math.max(duel.maxCombo[me], duel.combos[me]);
  var gain = 0;
  if (ok) {
    var speed = Math.max(0, Math.ceil((duel.end - Date.now()) / 1000));
    gain = 10 + speed + duel.combos[me] * 2;
    duel.scores[me] += gain;
    duel.correct[me]++;
  }
  /* 学习数据写回：与主战斗同一条 SRS 路径（掌握度 / 打卡 / 日志 / 混淆档案） */
  bumpToday();
  logAnswer(ok);
  updateMastery(q.word.w, ok, false);
  if (ok) { bumpTask('q_correct'); addXp(2); }
  if (!ok && i >= 0) {
    save.confuse[q.word.w] = save.confuse[q.word.w] || {};
    save.confuse[q.word.w][q.options[i]] = (save.confuse[q.word.w][q.options[i]] || 0) + 1;
  }
  var btns = $('duel-opts').children;
  for (var b = 0; b < btns.length; b++) {
    if (b === q.answer) btns[b].classList.add('correct');
    else if (b === i) btns[b].classList.add('wrong');
  }
  $('duel-opts').classList.add('locked');
  $('duel-reveal').hidden = false;
  $('duel-reveal').innerHTML = ok
    ? ('✅ <b>' + q.word.w + '</b> — ' + q.word.m + '　<span class="duel-gain">+' + gain + ' 分</span>' +
       (duel.combos[me] >= 2 ? ' 🔥×' + duel.combos[me] : ''))
    : ('❌ 正确答案：<b>' + q.word.w + '</b> — ' + q.word.m);
  duelScoreboard();
  if (ok) { Sfx.correct(duel.combos[me]); Sfx.coin(); TTS.speak(q.word.w, false); }
  else Sfx.wrong();
  persist();
  setTimeout(function () {
    if (!duel) return;
    duel.qi++;
    duel.turn++;
    if (duel.turn >= DUEL_ROUNDS * 2) { duelFinish(); return; }
    duelHandoff();
  }, ok ? 1500 : 2000);
}
function duelFinish() {
  if (!duel) return;
  duel.phase = 'done';
  stopDuelTimer();
  $('duel-qarea').hidden = true;
  $('duel-handoff').hidden = true;
  $('duel-done').hidden = false;
  var s1 = duel.scores[0], s2 = duel.scores[1];
  var winner = s1 === s2 ? -1 : (s1 > s2 ? 0 : 1);
  save.duel = save.duel || { plays: 0, p1wins: 0, p2wins: 0 };
  save.duel.plays = (save.duel.plays || 0) + 1;
  var c1 = 25, c2 = 25, verdict = '🤝 平分秋色！';
  if (winner === 0) { save.duel.p1wins = (save.duel.p1wins || 0) + 1; c1 = 40; c2 = 15; verdict = '🔥 红队获胜！'; }
  else if (winner === 1) { save.duel.p2wins = (save.duel.p2wins || 0) + 1; c1 = 15; c2 = 40; verdict = '❄️ 蓝队获胜！'; }
  save.coins += c1 + c2;
  addXp(6);
  bumpTask('run_any');
  persist();
  checkAch();
  Sfx.levelup();
  Confetti.burst(80);
  var chips = '';
  for (var p = 0; p < 2; p++) {
    chips += '<span class="chip">' + DUEL_PLAYERS[p].icon + ' ' + DUEL_PLAYERS[p].name + ' ' + duel.scores[p] +
      ' 分 · 答对 ' + duel.correct[p] + '/' + DUEL_ROUNDS + ' · 最高连击 ×' + duel.maxCombo[p] + '</span>';
  }
  /* 结算页同源布局（七种之一：热座对决）：标题（duel-verdict）→ 核心数据（result-stats，
     与 scr-result 承载的六种共用同一布局类）→ 说明 hint；按钮区沿用屏内 setup-actions */
  $('duel-result').innerHTML = '<div class="duel-verdict">' + verdict + '</div>' +
    '<div class="result-stats">' + chips + '</div>' +
    '<p class="hint">🪙 红队 +' + c1 + ' · 蓝队 +' + c2 + ' · 全部作答已写入掌握度与间隔重复</p>';
  $('btn-duel-start').hidden = false;
  $('btn-duel-start').textContent = '🔄 再来一局';
  duelScoreboard();
}

/* ========================= 键盘操作 ========================= */
function onKey(e) {
  /* Esc：接力码/分享卡/存档/词详情弹层的桌面逃生通道（生成态内容高，滚动之外多一条路；
     relayClose 会顺带续跑战斗计时。io 弹层同为高内容文本域弹层，词详情卡同类，此前漏了） */
  if (e.key === 'Escape') {
    if (!$('relay-overlay').hidden) { e.preventDefault(); relayClose(); return; }
    if (!$('share-overlay').hidden) { e.preventDefault(); closeShareOverlay(); return; }
    if (!$('io-overlay').hidden) { e.preventDefault(); closeIO(); return; }
    if (!$('word-overlay').hidden) { e.preventDefault(); closeWordOverlay(); return; }
  }
  /* 双人热座对决：1-4 选项作答（当前出题方的键盘操作） */
  if ($('scr-duel') && $('scr-duel').classList.contains('active') && duel && duel.phase === 'q' && duel.q && !duel.q.locked) {
    var dn = parseInt(e.key, 10);
    if (dn >= 1 && dn <= 4) { e.preventDefault(); duelAnswer(dn - 1); }
    return;
  }
  /* 词根合成实验室：1-4 选项作答（与战斗页键位习惯一致） */
  if ($('scr-lab') && $('scr-lab').classList.contains('active') && lab && lab.q && !lab.locked) {
    var ln = parseInt(e.key, 10);
    if (ln >= 1 && ln <= 4) {
      var lb = $('lab-opts').children[ln - 1];
      if (lb) { e.preventDefault(); labAnswer(ln - 1); }
    }
    return;
  }
  /* 搭配挑战（r21）：1-4 选项作答，与实验室同款键位 */
  if ($('scr-coll') && $('scr-coll').classList.contains('active') && coll && !coll.locked) {
    var cn = parseInt(e.key, 10);
    if (cn >= 1 && cn <= 4) {
      var cbtn = $('coll-opts').children[cn - 1];
      if (cbtn) { e.preventDefault(); collAnswer(cn - 1); }
    }
    return;
  }
  if (!run || run.ended) return;
  if (!$('memcard').hidden || !$('banner').hidden) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      /* r15 体验瑕疵修复：记忆卡与横幅共用这条按键通道，但 closeMemCard 对隐藏的
         记忆卡直接 early-return——横幅在场时 Enter/空格被吞掉却关不掉横幅，键盘玩家
         只能干等 1.5s。现在各自走各自的关闭口（横幅键盘跳过与点按跳过同一条链） */
      if (!$('memcard').hidden) closeMemCard();
      else hideBanner();
    }
    return;
  }
  if (!$('scr-battle').classList.contains('active')) return;
  var q = run.q;
  if (!q || q.locked) return;

  if (q.type === 'spell') {
    if (e.key === 'Backspace') { e.preventDefault(); spellBack(); return; }
    if (e.key === 'Enter') { e.preventDefault(); submitSpell(); return; }
    if (e.key === ' ') { e.preventDefault(); return; }  // 防止误触焦点按钮
    var ch = '';
    if (e.key === 'Process' || e.isComposing) {
      /* 中文输入法模式下 key 是 'Process'（keyCode 229），改用物理键位识别 */
      var cm = /^Key([A-Z])$/.exec(e.code || '');
      if (cm) ch = cm[1].toLowerCase();
    } else {
      ch = e.key.toLowerCase();
    }
    if (/^[a-z]$/.test(ch)) {
      for (var i = 0; i < q.shuffled.length; i++) {
        if (q.shuffled[i] === ch && spellState && spellState.picked.indexOf(i) < 0) {
          e.preventDefault();
          tapChip(i);
          return;
        }
      }
    }
    return;
  }
  if (q.type === 'c2e' || q.type === 'e2c' || q.type === 'listen') {
    var n = parseInt(e.key, 10);
    if (n >= 1 && n <= 4) {
      e.preventDefault();
      var btn = $('q-options').children[n - 1];
      if (btn) onChoice(n - 1, btn);
    }
  }
}

/* ========================= 初始化 ========================= */
function bindEvents() {
  // 主菜单
  $('btn-adventure').onclick = function () { openSetup('adventure'); };
  $('btn-guide').onclick = function () { openSetup('adventure'); };   /* 引导条 → 主线冒险 */
  $('btn-endless').onclick = function () { openSetup('endless'); };
  $('btn-review').onclick = function () { openSetup('review'); };
  $('btn-srs-review').onclick = startSrsReview;   /* r17：今日待复习（间隔重复排程入口） */
  $('btn-expedition').onclick = function () { openSetup('expedition'); };
  $('btn-dict').onclick = function () { openSetup('dictation'); };
  $('btn-codex').onclick = openCodex;
  $('btn-settings').onclick = openSettings;
  $('btn-help').onclick = function () { showScreen('scr-help'); };
  $('btn-ach').onclick = openAch;
  $('btn-ach-back').onclick = function () { showScreen('scr-home'); };
  $('btn-talent').onclick = openTalent;
  $('btn-talent-back').onclick = function () { showScreen('scr-home'); refreshHome(); };
  $('talent-grid').addEventListener('click', function (e) {
    var b = e.target.closest('.talent-buy');
    if (b) buyTalent(b.dataset.t);
  });
  $('btn-packs').onclick = openPacks;
  $('btn-packs-back').onclick = function () { showScreen('scr-home'); };
  $('pack-list').addEventListener('click', function (e) {
    var b = e.target.closest('.pack-start');
    if (b) startPackRun(b.dataset.p);
  });
  $('btn-plan').onclick = startPlan;
  $('btn-poison').onclick = function () { openIO('poison'); };
  $('btn-wrongbook').onclick = openWrongBook;
  $('btn-memreport').onclick = openMemReport;
  $('btn-memreport-back').onclick = function () { showScreen('scr-home'); refreshHome(); };
  $('btn-wrong-back').onclick = function () { showScreen('scr-home'); refreshHome(); };
  $('btn-drill').onclick = startDrill;
  $('btn-match').onclick = openMatch;
  $('btn-match-restart').onclick = startMatch;
  $('btn-match-back').onclick = function () { stopMatchTimer(); matchDragAbort(); match = null; showScreen('scr-home'); refreshHome(); };
  bindMatchDrag();   /* 记忆配对：拖拽撞击配对（点击翻牌仍可用） */
  // 词根合成实验室
  $('btn-lab').onclick = openLab;
  $('btn-lab-start').onclick = startLab;
  $('btn-lab-again').onclick = startLab;
  $('btn-lab-back').onclick = function () { showScreen('scr-home'); refreshHome(); };
  $('btn-lab-next').onclick = labNextOrFinish;
  $('lab-opts').addEventListener('click', function (e) {
    var b = e.target.closest('.q-opt');
    if (b) labAnswer(parseInt(b.dataset.i || b.getAttribute('data-i'), 10));
  });
  // 搭配挑战（r21 高频短语搭配包）
  $('btn-coll').onclick = openColl;
  $('btn-coll-start').onclick = startColl;
  $('btn-coll-again').onclick = startColl;
  $('btn-coll-back').onclick = collExit;
  $('btn-coll-next').onclick = collNextOrFinish;
  $('coll-opts').addEventListener('click', function (e) {
    var b = e.target.closest('.q-opt');
    if (b) collAnswer(parseInt(b.dataset.i || b.getAttribute('data-i'), 10));
  });
  $('daily-tasks').addEventListener('click', function (e) {
    var b = e.target.closest('.btn-claim');
    if (b) claimDaily(parseInt(b.dataset.i, 10));
  });
  // 词魂肉鸽
  $('btn-rogue').onclick = openRogue;
  $('btn-rogue-start').onclick = startRogueDraft;
  $('btn-rogue-back').onclick = function () { showScreen('scr-home'); refreshHome(); };
  $('rogue-cards').addEventListener('click', function (e) {
    var tc = e.target.closest('[data-rogue-t]');
    if (tc) { pickRogueTalent(tc.getAttribute('data-rogue-t')); return; }
    var cc = e.target.closest('[data-rogue-c]');
    if (cc) pickRogueCurse(cc.getAttribute('data-rogue-c'));
  });
  /* 键盘等效路径：天赋/诅咒卡是 div，补 tabindex/role 后 Enter/Space = 点击锁定 */
  $('rogue-cards').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var tc = e.target.closest ? e.target.closest('[data-rogue-t]') : null;
    if (tc) { e.preventDefault(); pickRogueTalent(tc.getAttribute('data-rogue-t')); return; }
    var cc = e.target.closest ? e.target.closest('[data-rogue-c]') : null;
    if (cc) { e.preventDefault(); pickRogueCurse(cc.getAttribute('data-rogue-c')); }
  });
  // 双人热座对决
  $('btn-duel').onclick = openDuel;
  $('btn-duel-start').onclick = startDuelGame;
  $('btn-duel-ready').onclick = duelReady;
  $('btn-duel-back').onclick = function () {
    /* r15 体验瑕疵修复：出题态的原生 confirm 阻塞主线程期间 duel.end 按墙钟照走
       （与战斗页 btn-quit 同类问题）——弹窗里犹豫几秒，取消退出后本题就被白吃几秒，
       临界时直接判超时。弹窗前记下剩余时长，取消时补回来（接力/暂停态 duel.end=0 不动） */
    var askConfirm = duel && duel.phase !== 'done' && duel.qi > 0;
    var qLeft = 0;
    if (askConfirm && duel.phase === 'q' && duel.q && !duel.q.locked && duel.end > 0) {
      qLeft = Math.max(0, duel.end - Date.now());
    }
    if (askConfirm && !confirm('确定退出？当前对决进度将丢弃')) {
      if (qLeft > 0) duel.end = Date.now() + qLeft;
      return;
    }
    closeDuel();
  };
  // 词境工坊
  $('btn-realm').onclick = openRealm;
  realmBind();

  // 设置页
  $('btn-setup-back').onclick = function () { showScreen('scr-home'); };
  $('btn-start').onclick = startFromSetup;
  $('setup-lists').addEventListener('change', updateSetupHint);
  $('unit-select').onchange = function () {
    save.unitMode = this.value;
    persist();
  };
  $('setup-size').onchange = function () {
    save.sessionSize = parseInt(this.value, 10) || 10;
    persist();
  };
  $('speak-toggle').onchange = function () {
    save.settings.speak = this.checked;
    persist();
  };

  // 战斗页
  /* 横幅点按跳过（r15）：关卡/Boss 横幅任意处点击即关闭并继续后续流程 */
  $('banner').addEventListener('click', hideBanner);
  $('btn-quit').onclick = function () {
    /* r15 体验瑕疵修复：原生 confirm 阻塞主线程期间 performance.now 照走——
       玩家在弹窗里犹豫 5 秒，取消退出后本题就白丢 5 秒（临界时直接被超时判负）。
       弹窗前记录剩余时长，取消时把 deadline 补回来（接力暂停态 timerEnd=0 不动） */
    var paused = run && run.q && !run.q.locked && timerEnd > 0;
    var leftMs = paused ? Math.max(0, timerEnd - performance.now()) : 0;
    if (confirm('确定退出本局？本局进度将在结算后记录')) { endRun('quit'); return; }
    if (paused) {
      timerEnd = performance.now() + leftMs;
      tickLastPct = -1;   /* 取消后下一帧强制重写进度条 */
    }
  };
  $('btn-replay').onclick = function () { if (run && run.q) TTS.speak(run.q.word.w, true); };
  $('q-prompt').onclick = function () {
    if (run && run.q && run.q.type === 'listen') TTS.speak(run.q.word.w, true);
  };
  $('btn-hint').onclick = useHint;
  $('btn-memo').onclick = function () {
    var el = $('q-memo');
    el.hidden = !el.hidden;
    this.blur();
  };
  $('btn-spell-back').onclick = spellBack;
  $('btn-spell-submit').onclick = submitSpell;
  $('btn-spell-hint').onclick = spellHint;
  // 蓄力一击：点怪物或点 ⚡ 按钮都行
  $('btn-charge').onclick = function () { this.blur(); tryStartCharge(); };
  $('monster-figure').addEventListener('pointerdown', function (e) {
    if (!canCharge()) return;
    e.preventDefault();
    tryStartCharge();
  });

  // 记忆卡片
  $('mem-ok').onclick = closeMemCard;
  $('mem-speak').onclick = function () {
    var w = $('mem-word').textContent;
    if (w) TTS.speak(w, true);
  };
  $('mem-family').addEventListener('click', function (e) {
    var chip = e.target.closest('.fam-chip');
    if (chip) TTS.speak(chip.dataset.w, true);
  });
  $('mem-speak-btn').onclick = function () {
    if (Rec.listening) return;
    var word = $('mem-word').textContent;
    var b = this;
    Rec.listening = true;
    b.disabled = true;
    b.classList.add('listening');
    b.textContent = '🎙️ 请大声朗读…';
    Rec.start(word, function (res, heard) {
      Rec.listening = false;
      b.disabled = false;
      b.classList.remove('listening');
      b.textContent = '🎤 跟读挑战 +5🪙';
      if (res === 'ok') {
        save.coins += 5;
        persist();
        Sfx.correct(6);
        Confetti.burst(28);
        toast('🎤 发音很棒！+5 🪙');
      } else if (res === 'no') {
        toast('🤔 好像读成了「' + (heard || '…') + '」，再试一次！');
      } else if (res !== 'unsupported') {
        toast('🎙️ 没有听清，点击再试一次（需要麦克风权限）');
      }
    });
  };

  // 商店
  $('btn-next-stage').onclick = function () {
    run.stage++;
    showScreen('scr-battle');
    beginStage();
  };

  // 结算
  $('btn-again').onclick = function () {
    if (run.mode === 'review') openSetup('review');
    else if (run.mode === 'dictation') openSetup('dictation');
    else if (run.mode === 'plan') { showScreen('scr-home'); refreshHome(); }
    else if (run.mode === 'srs') { showScreen('scr-home'); refreshHome(); }   /* 队列由排程决定：回主页看剩余到期数再进 */
    else if (run.mode === 'drill') { openWrongBook(); }
    else if (run.realm) startRealmBattle(run.realm);
    else if (run.poison) startNightmare(run.poison.data);
    else if (run.rogue) startRogueDraft();
    else if (run.packId) startPackRun(run.packId);
    else startRun(run.mode, run.listIds, run.diffKey);
  };
  $('btn-retry-wrong').onclick = retryWrong;
  $('btn-poison-export').onclick = doPoisonExport;
  $('btn-result-code').onclick = doResultExport;
  $('btn-share-card').onclick = openShareCardForResult;
  $('btn-result-home').onclick = function () { showScreen('scr-home'); refreshHome(); };
  /* 本次最该记住的 3 词：点击直达该词的记忆画像 */
  $('mem3-list').addEventListener('click', function (e) {
    var b = e.target.closest('.mem3-row');
    if (b && b.dataset.w) openWordDetail(b.dataset.w);
  });

  // 图鉴
  /* 图鉴内可改学习状态（详情卡「标记已掌握/重置记录」、自定义词库），返回主页要
     refreshHome 同步 chips——此前漏调，标记已掌握后主页「已掌握 N 词」停在旧值 */
  $('btn-codex-back').onclick = function () { showScreen('scr-home'); refreshHome(); };
  $('confuse-list').addEventListener('click', function (e) {
    var b = e.target.closest('.cf-duel');
    if (b) startDuel(b.dataset.a, b.dataset.b);
  });
  $('codex-list').addEventListener('click', function (e) {
    var row = e.target.closest('.cx-row');
    if (row && row.dataset.w && !e.target.closest('.fam-chip')) openWordDetail(row.dataset.w);
  });
  /* 键盘等效路径：词行补 tabindex/role 后（renderCodexList），Enter/Space = 点击打开详情 */
  $('codex-list').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var row = e.target.closest ? e.target.closest('.cx-row') : null;
    if (row && row.dataset.w) { e.preventDefault(); openWordDetail(row.dataset.w); }
  });
  $('wo-close').onclick = closeWordOverlay;
  $('wo-speak').onclick = function () { if (woWord) TTS.speak(woWord, true); };
  $('wo-family').addEventListener('click', function (e) {
    var chip = e.target.closest('.fam-chip');
    if (chip) TTS.speak(chip.dataset.w, true);
  });
  $('wo-master').onclick = function () {
    if (!woWord) return;
    var m = getM(woWord);
    m.lv = 5;
    m.due = Date.now() + IV_MIN[5] * 60000;
    /* SRS 同步（r17）：标记已掌握 → 记忆档位直升成熟并排 30 天后的保持性回归 */
    var se = srsGet(woWord);
    se.st = SRS_STAGE_MAX;
    se.due = Date.now() + SRS_INTERVAL_DAYS[SRS_STAGE_MAX - 1] * 864e5;
    se.t = Date.now();
    /* r20 FSRS 同步：FSRS 模式下把稳定性抬到成熟档水位（D 不动，下次作答照常演化） */
    if (save.settings && save.settings.scheduler === 'fsrs' && se.d !== undefined) se.s = Math.max(se.s || 0, 30);
    persist();
    closeWordOverlay();
    toast('⭐ 已标记「' + woWord + '」为已掌握');
    renderCodexStats(); drawStats(); renderCodexList();
  };
  $('wo-reset').onclick = function () {
    if (!woWord) return;
    delete save.mastery[woWord];
    delete save.srs[woWord];   /* SRS 同步（r17）：重置学习记录须连排程一起清，否则残留档位/到期 */
    persist();
    closeWordOverlay();
    toast('♻️ 已重置「' + woWord + '」的学习记录');
    renderCodexStats(); drawStats(); renderCodexList();
  };
  $('codex-search').oninput = function () { codexQuery = this.value.trim(); renderCodexList(); };
  document.querySelectorAll('#codex-filters .filter').forEach(function (b) {
    b.setAttribute('aria-pressed', b.classList.contains('active') ? 'true' : 'false');   /* 激活态此前只靠底色，读屏拿不到 */
    b.onclick = function () {
      document.querySelectorAll('#codex-filters .filter').forEach(function (x) {
        x.classList.remove('active');
        x.setAttribute('aria-pressed', 'false');
      });
      b.classList.add('active');
      b.setAttribute('aria-pressed', 'true');
      codexFilter = b.dataset.f;
      renderCodexList();
    };
  });
  $('btn-custom-save').onclick = saveCustomList;

  // 设置 / 帮助
  bindSettings();
  $('btn-poison-set').onclick = function () { openIO('poison'); };
  $('btn-relay-set').onclick = openRelay;
  $('btn-battle-relay').onclick = openRelay;   /* 战斗页入口：run 活跃时生成含对局快照的接力码 */
  relayBind();
  bindShareOverlay();
  $('btn-settings-back').onclick = function () { showScreen('scr-home'); };
  $('btn-help-back').onclick = function () { showScreen('scr-home'); };
  // 投毒战绩弹窗：行内「🖼 分享卡」按钮（事件委托在日志容器上）
  $('io-poison-log').addEventListener('click', function (e) {
    var b = e.target.closest('.io-log-share');
    if (!b) return;
    var entry = (save.poisonLog || [])[parseInt(b.getAttribute('data-idx'), 10)];
    if (entry) ShareCard.share(ShareCard.fromPoisonLog(entry));
  });

  // 键盘
  document.addEventListener('keydown', onKey);
  // 首次交互激活音频
  document.addEventListener('pointerdown', function () { Sfx.ensure(); }, { once: true });
  bindMobileKeyboard();
}

/* ========================= 移动端竖屏：键盘弹出不遮挡输入/作答区 =========================
   仅窄屏（≤480px）启用，桌面零改动。键盘弹出（visualViewport 缩小）或输入框聚焦时，
   把聚焦的输入/作答元素滚进可视区：挑战码粘贴框、图鉴搜索、自定义词库编辑。 */
function bindMobileKeyboard() {
  if (!window.visualViewport) return;
  var mq = window.matchMedia('(max-width: 480px)');
  var timer = null;
  function reveal() {
    if (mq && !mq.matches) return;
    var ae = document.activeElement;
    if (ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT') && ae.type !== 'checkbox' && ae.type !== 'radio') {
      try { ae.scrollIntoView({ block: 'center' }); } catch (e) { ae.scrollIntoView(); }
    }
  }
  window.visualViewport.addEventListener('resize', function () {
    clearTimeout(timer); timer = setTimeout(reveal, 120);
  });
  document.addEventListener('focusin', function () {
    clearTimeout(timer); timer = setTimeout(reveal, 350);
  });
}

/* ========================= 异常兜底 & 渲染看门狗 =========================
   三层防线（存档始终先 persistNow 保住，恢复动作绝不丢档）：
   ① safe(fn)：主战斗链入口与延时回调统一包裹，异常时进入 recoverBattle；
   ② 全局 window error / unhandledrejection：限频提示 + 尝试恢复可玩状态（不静默吞掉，
      console 仍留痕）；
   ③ 看门狗：每 4s 只读检查「无活动屏 / 战斗页长期无题面 / 题面锁定但计时与续问链
      全停」三种停摆特征，持续数秒即触发恢复——重出题或回主页。
   局限（如实记录）：页面主线程被同步死循环整死或渲染进程崩溃时，页内 JS 心跳同死，
   看门狗与浏览器层面都无法自愈——这类只能靠 PWA 重载（controllerchange / 用户刷新）。 */
var recoverCount = 0, lastRecoverT = 0, lastErrToastT = 0;
function noteError(where, e) {
  try { console.warn('[WQ ' + where + ']', e && (e.message || e)); } catch (x) {}
  var now = Date.now();
  if (now - lastErrToastT < 3000) return;   /* 限频：错误风暴时不刷屏 */
  lastErrToastT = now;
  try { toast('⚠️ 出现异常，已自动恢复'); } catch (x) {}
}
/* 战斗页恢复：作废旧局延时链（runEpoch++）→ 重出题；再失败就回主页。
   两处关键细节（长跑实测教训）：
   ① 限频期间不允许「静默丢恢复」——那会把冻结留到看门狗下一轮才救；
      改为挂起一个延迟重试，限频窗口一过立即补跑。
   ② 重建前给「可能仍存活的续问链」700ms 先行权：主线程短暂卡顿（如弹原生
      confirm / 渲染进程节流）后链会自己续上，此时重出题反而多跳一题；
      700ms 后若题面仍锁定+计时停摆，才作废重建。 */
var recoverPending = false;
function recoverBattle() {
  var now = Date.now();
  if (now - lastRecoverT < 2000) {
    if (!recoverPending) {
      recoverPending = true;
      setTimeout(function () { recoverPending = false; recoverBattle(); }, 2000 - (now - lastRecoverT) + 80);
    }
    return;
  }
  lastRecoverT = now;
  if (++recoverCount > 30) { goHomeSafe(); return; }
  try { persistNow(); } catch (e) {}
  try { stopTimer(); cancelCharge(); } catch (e) {}
  try { if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; } $('banner').hidden = true; } catch (e) {}
  try { $('memcard').hidden = true; memCb = null; } catch (e) {}
  try { $('io-overlay').hidden = true; } catch (e) {}
  try { if (!$('relay-overlay').hidden) relayClose(); } catch (e) {}   /* 战斗页接力弹层：异常恢复时关闭并续跑计时 */
  if (run && !run.ended) {
    try {
      showScreen('scr-battle');
      setTimeout(function () {
        if (!run || run.ended) return;
        /* 宽限期内续问链已自行接手（弹了记忆卡/横幅/弹层，或题面解锁、计时在跑）→ 不重建 */
        var busy = ($('memcard') && !$('memcard').hidden) || ($('banner') && !$('banner').hidden) || ($('io-overlay') && !$('io-overlay').hidden) ||
          ($('relay-overlay') && !$('relay-overlay').hidden) || ($('share-overlay') && !$('share-overlay').hidden);
        if (busy) return;
        if (run.q && run.q.locked && !timerRAF) { runEpoch++; askNext(false, null); }   /* 仍冻结才重建 */
      }, 700);
      return;
    } catch (e) { noteError('recoverBattle', e); }
  }
  goHomeSafe();
}
/* 安全回主页：结束当前局、停一切链路、保住存档、恢复主界面 */
function goHomeSafe() {
  try { if (run && !run.ended) run.ended = 'error'; } catch (e) {}
  try { persistNow(); } catch (e) {}
  try { stopTimer(); cancelCharge(); BGM.stop(); } catch (e) {}
  try { if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; } } catch (e) {}
  try { $('memcard').hidden = true; memCb = null; $('banner').hidden = true; } catch (e) {}
  runEpoch++;
  try { showScreen('scr-home'); } catch (e) {}
  try { refreshHome(); } catch (e) {}
  flushSwReload();
}
/* 通用恢复：按当前所处状态选择恢复动作（供全局错误钩子调用）。
   限频期间同样不丢恢复——挂起延迟重试（与 recoverBattle 同理） */
var recoverUIPending = false;
function recoverUI() {
  var now = Date.now();
  if (now - lastRecoverT < 3000) {
    if (!recoverUIPending) {
      recoverUIPending = true;
      setTimeout(function () { recoverUIPending = false; recoverUI(); }, 3000 - (now - lastRecoverT) + 80);
    }
    return;
  }
  lastRecoverT = now;
  var act = null;
  try { act = document.querySelector('.screen.active'); } catch (e) {}
  if (run && !run.ended) { recoverBattle(); return; }
  if (!act) { goHomeSafe(); return; }
  if (act.id === 'scr-battle') goHomeSafe();
}
function scheduleRecover() { try { recoverUI(); } catch (e) { try { goHomeSafe(); } catch (x) {} } }
/* safe(fn)：把任意入口/回调变成「异常即恢复」 */
function safe(fn, where) {
  return function () {
    try { return fn.apply(this, arguments); }
    catch (e) { noteError(where || 'safe', e); recoverBattle(); }
  };
}
/* 全局兜底：只处理脚本异常（带 message）；资源加载错误由 words.js 专项处理 */
window.addEventListener('error', function (e) {
  if (!e || !e.message) return;
  noteError('window.onerror: ' + (e.filename || '') + ':' + (e.lineno || ''), e.error || e.message);
  setTimeout(scheduleRecover, 50);
});
window.addEventListener('unhandledrejection', function (e) {
  noteError('unhandledrejection', e && e.reason);
  setTimeout(scheduleRecover, 50);
});

/* ---------- 渲染看门狗 ---------- */
var wdTimer = null, wdRecoveries = 0;
var wdNoScreenSince = 0, wdStuckBattleSince = 0;
function startWatchdog() {
  if (window.__wqWatchdogOff || wdTimer) return;
  wdTimer = setInterval(function () {
    if (document.hidden) return;   /* 后台节流不算停摆 */
    try { watchdogCheck(); } catch (e) {}
  }, 4000);
}
function wdRecover(kind) {
  wdNoScreenSince = 0;
  wdStuckBattleSince = 0;
  if (wdRecoveries >= 6) return;   /* 一个会话最多自动恢复 6 次，防循环 */
  wdRecoveries++;
  noteError('watchdog:' + kind, null);
  scheduleRecover();
}
function watchdogCheck() {
  var now = Date.now();
  var io = $('io-overlay'), mem = $('memcard'), ban = $('banner');
  var rlay = $('relay-overlay'), shrl = $('share-overlay');
  /* 弹层开着：交互流程中，不判停摆（含战斗页 📲 接力码——计时已暂停，题面锁定属正常） */
  if ((io && !io.hidden) || (mem && !mem.hidden) || (ban && !ban.hidden) ||
      (rlay && !rlay.hidden) || (shrl && !shrl.hidden)) {
    wdNoScreenSince = 0; wdStuckBattleSince = 0;
    return;
  }
  var act = document.querySelector('.screen.active');
  /* 特征①：全屏灭活（.screen 全无 active）——白屏形态之一 */
  if (!act) {
    if (!wdNoScreenSince) wdNoScreenSince = now;
    else if (now - wdNoScreenSince > 4000) wdRecover('blank');
    return;
  }
  wdNoScreenSince = 0;
  if (act.id !== 'scr-battle') { wdStuckBattleSince = 0; return; }
  var hasQ = $('q-options').children.length > 0 || !$('q-spell').hidden || (($('q-prompt').textContent || '').length > 0);
  var frozenSig = run && run.q && run.q.locked && !timerRAF;   /* 题面锁定且计时/续问链全停（正常至多存在 1.5s） */
  /* 特征②：战斗已结束却滞留战斗页（endRun 半途失败的历史形态）——
     无题面或有残留的锁定题面都算；还能正常作答的解锁题面不算 */
  if (!run || run.ended) {
    if (!hasQ || frozenSig) {
      if (!wdStuckBattleSince) wdStuckBattleSince = now;
      else if (now - wdStuckBattleSince > 6000) wdRecover('battle-dead');
    } else wdStuckBattleSince = 0;
    return;
  }
  /* 特征③：局还活着但 8s 无题面（startRun/renderQuestion 半渲染冻结） */
  if (!hasQ) {
    if (!wdStuckBattleSince) wdStuckBattleSince = now;
    else if (now - wdStuckBattleSince > 8000) wdRecover('battle-no-q');
    return;
  }
  /* 特征④：题面在但已锁定、计时停摆且无任何弹层/续问链在跑——主链异常后
     「永远答不动的题面」的直接形态 */
  if (frozenSig) {
    if (!wdStuckBattleSince) wdStuckBattleSince = now;
    else if (now - wdStuckBattleSince > 8000) wdRecover('battle-frozen');
    return;
  }
  wdStuckBattleSince = 0;
}

/* ---------- 词库加载失败的可恢复提示 ---------- */
function showLoadFail() {
  try {
    var exist = $('wq-loadfail');
    if (exist) { exist.hidden = false; return; }
    var ov = document.createElement('div');
    ov.id = 'wq-loadfail';
    ov.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(10,8,24,.94);color:#fff;' +
      'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;font-size:16px;text-align:center;padding:24px;';
    var ic = document.createElement('div'); ic.style.fontSize = '44px'; ic.textContent = '📖';
    var t1 = document.createElement('div'); t1.textContent = '词库资源（words.js）加载失败，游戏无法出题。';
    var t2 = document.createElement('div');
    t2.style.cssText = 'opacity:.75;font-size:13px;line-height:1.6;';
    t2.textContent = '请检查网络后刷新重试；你的存档保存在本机，不会丢失。';
    var btn = document.createElement('button');
    btn.className = 'btn btn-primary';
    btn.textContent = '🔄 刷新重试';
    btn.onclick = function () { location.reload(); };
    ov.appendChild(ic); ov.appendChild(t1); ov.appendChild(t2); ov.appendChild(btn);
    document.body.appendChild(ov);
  } catch (e) {}
}

/* ---------- SW 更新接管：战斗中挂起，结算/回主页后再刷 ----------
   index.html 的 controllerchange 自愈原本立即 location.reload()——正在战斗时触发
   会瞬间白闪并丢掉整局。这里把「是否战斗中」的判断交给游戏侧。 */
var swReloadPending = false;
window.__wqDeferReload = function () {
  var act = null;
  try { act = document.querySelector('.screen.active'); } catch (e) {}
  if (act && act.id === 'scr-battle' && run && !run.ended) {
    swReloadPending = true;
    return true;
  }
  return false;
};
function flushSwReload() {
  if (!swReloadPending) return;
  swReloadPending = false;
  var act = null;
  try { act = document.querySelector('.screen.active'); } catch (e) {}
  if (act && act.id === 'scr-battle' && run && !run.ended) { swReloadPending = true; return; }   /* 又开了一局：继续等 */
  window.__wqSelfHealed = true;
  try { location.reload(); } catch (e) {}
}

/* ========================= DEFLATE 压缩（接力码专用） =========================
   RFC1951 原始 DEFLATE 流（BTYPE=01 定长 Huffman + LZ77），自产自销：
   生成端与恢复端跑同一份代码，不依赖浏览器 CompressionStream（旧机兼容），
   也不引入新文件。inflate 只实现 stored + 定长块两种（本游戏只解码自己压的流，
   遇到动态 Huffman 块直接报错——真实场景不会出现，防御性设计）。 */
var WQ_DEFLATE = (function () {

  /* ---- 位写入器（LSB-first，DEFLATE 规定方向） ---- */
  function BitW() { this.out = []; this.cur = 0; this.n = 0; }
  BitW.prototype.put = function (val, bits) {
    this.cur |= (val << this.n);
    this.n += bits;
    while (this.n >= 8) { this.out.push(this.cur & 255); this.cur >>= 8; this.n -= 8; }
  };
  BitW.prototype.flush = function () {
    if (this.n > 0) { this.out.push(this.cur & 255); this.cur = 0; this.n = 0; }
  };

  /* 定长 Huffman 字面量/长度码（295 值），MSB-first 码先翻成 LSB-first 写入 */
  var FIXED_LIT = (function () {
    var t = [], v, len, i;
    for (i = 0; i <= 143; i++) { v = 0x30 + i; len = 8; t[i] = { v: rev(v, len), len: len }; }
    for (i = 144; i <= 255; i++) { v = 0x190 + (i - 144); len = 9; t[i] = { v: rev(v, len), len: len }; }
    for (i = 256; i <= 279; i++) { v = i - 256; len = 7; t[i] = { v: rev(v, len), len: len }; }
    for (i = 280; i <= 287; i++) { v = 0xC0 + (i - 280); len = 8; t[i] = { v: rev(v, len), len: len }; }
    return t;
  })();
  function rev(x, bits) { var r = 0; while (bits--) { r = (r << 1) | (x & 1); x >>= 1; } return r; }

  var LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  var DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

  function lenCode(len) {
    var i = 28;
    while (i > 0 && LEN_BASE[i] > len) i--;
    return i;
  }
  function distCode(dist) {
    var i = 29;
    while (i > 0 && DIST_BASE[i] > dist) i--;
    return i;
  }

  function deflate(bytes) {
    var w = new BitW();
    w.put(1, 1);   /* BFINAL=1：单块 */
    w.put(1, 2);   /* BTYPE=01：定长 Huffman */
    var n = bytes.length, head = new Int32Array(1 << 15), prev = new Int32Array(n > 0 ? n : 1);
    var i, h, j;
    for (i = 0; i < head.length; i++) head[i] = -1;
    for (i = 0; i < n; i++) prev[i] = -1;
    function hashAt(p) { return ((bytes[p] << 10) ^ (bytes[p + 1] << 5) ^ bytes[p + 2]) & 32767; }
    function insert(p) { h = hashAt(p); prev[p & 32767] = head[h]; head[h] = p; }
    var pos = 0, chain, cand, best, bestDist, l, maxLen;
    while (pos < n) {
      best = 0; bestDist = 0;
      if (pos + 3 <= n) {
        h = hashAt(pos);
        cand = head[h]; chain = 0;
        maxLen = n - pos > 258 ? 258 : n - pos;
        while (cand >= 0 && chain < 128 && pos - cand <= 32768) {
          if (bytes[cand + best] === bytes[pos + best]) {   /* 快速预筛：先比当前最优位的下一字节 */
            l = 0;
            while (l < maxLen && bytes[cand + l] === bytes[pos + l]) l++;
            if (l > best) { best = l; bestDist = pos - cand; if (l >= maxLen) break; }
          }
          cand = prev[cand & 32767];
          chain++;
        }
      }
      if (best >= 3) {
        var lc = lenCode(best);
        var lit = FIXED_LIT[257 + lc];
        w.put(lit.v, lit.len);
        if (LEN_EXTRA[lc]) w.put(best - LEN_BASE[lc], LEN_EXTRA[lc]);
        var dc = distCode(bestDist);
        w.put(rev(dc, 5), 5);   /* 距离码：5 位定长，MSB-first → 先翻转再按 LSB-first 写 */
        if (DIST_EXTRA[dc]) w.put(bestDist - DIST_BASE[dc], DIST_EXTRA[dc]);
        for (j = 0; j < best; j++) { if (pos + 2 < n) insert(pos); pos++; }
      } else {
        var lb = FIXED_LIT[bytes[pos]];
        w.put(lb.v, lb.len);
        if (pos + 2 < n) insert(pos);
        pos++;
      }
    }
    var eob = FIXED_LIT[256];
    w.put(eob.v, eob.len);
    w.flush();
    return w.out;
  }

  /* ---- 位读取器 ---- */
  function BitR(arr) { this.a = arr; this.p = 0; this.cur = 0; this.n = 0; }
  BitR.prototype.get = function (bits) {
    while (this.n < bits) {
      if (this.p >= this.a.length) throw new Error('deflate: unexpected EOF');
      this.cur |= this.a[this.p++] << this.n;
      this.n += 8;
    }
    var v = this.cur & ((1 << bits) - 1);
    this.cur >>= bits; this.n -= bits;
    return v;
  };
  BitR.prototype.align = function () { this.cur = 0; this.n = 0; };   /* 本实现对齐时无半字节缓存，直接丢 */

  function inflate(arr) {
    var r = new BitR(arr), out = [];
    for (;;) {
      var bfinal = r.get(1), btype = r.get(2);
      if (btype === 0) {                      /* stored */
        r.align();
        if (r.p + 4 > r.a.length) throw new Error('deflate: bad stored header');
        var len = r.a[r.p] | (r.a[r.p + 1] << 8); r.p += 2;
        var nlen = r.a[r.p] | (r.a[r.p + 1] << 8); r.p += 2;
        if ((len ^ 0xFFFF) !== nlen) throw new Error('deflate: stored length check failed');
        for (var s = 0; s < len; s++) out.push(r.a[r.p + s]);
        r.p += len;
      } else if (btype === 1) {               /* 定长 Huffman */
        for (;;) {
          /* 逐位读入，按定长码表判定（码长 7/8/9） */
          var code = 0, codelen = 0, sym = -1;
          for (;;) {
            code = (code << 1) | r.get(1);
            codelen++;
            if (codelen === 7) { if (code <= 0x17) { sym = 256 + code; break; } }
            else if (codelen === 8) {
              if (code >= 0x30 && code <= 0xBF) { sym = code - 0x30; break; }
              if (code >= 0xC0 && code <= 0xC7) { sym = 280 + (code - 0xC0); break; }
            } else if (codelen === 9) {
              if (code >= 0x190) { sym = 144 + (code - 0x190); break; }
              throw new Error('deflate: bad fixed code');
            }
          }
          if (sym === 256) break;
          if (sym < 256) { out.push(sym); continue; }
          var lc2 = sym - 257;
          if (lc2 > 28) throw new Error('deflate: bad length symbol');
          var len2 = LEN_BASE[lc2] + (LEN_EXTRA[lc2] ? r.get(LEN_EXTRA[lc2]) : 0);
          /* 距离码同为 Huffman 码（MSB-first）：先按 LSB-first 读 5 个原始位，再翻回码值 */
          var dc2 = rev(r.get(5), 5);
          if (dc2 > 29) throw new Error('deflate: bad dist symbol');
          var dist = DIST_BASE[dc2] + (DIST_EXTRA[dc2] ? r.get(DIST_EXTRA[dc2]) : 0);
          if (dist > out.length) throw new Error('deflate: dist too far');
          var from = out.length - dist;
          for (var k = 0; k < len2; k++) out.push(out[from + k]);   /* 重叠区逐字节复制 */
        }
      } else {
        throw new Error('deflate: dynamic Huffman block not supported');
      }
      if (bfinal) break;
    }
    return out;
  }

  /* CRC16-CCITT（0xFFFF 初值，poly 0x1021）：分片合并后校验整包完整性 */
  var CRC_TABLE = (function () {
    var t = [], i, j, c;
    for (i = 0; i < 256; i++) {
      c = i << 8;
      for (j = 0; j < 8; j++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) : (c << 1);
      t[i] = c & 0xFFFF;
    }
    return t;
  })();
  function crc16(bytes) {
    var c = 0xFFFF;
    for (var i = 0; i < bytes.length; i++) c = ((c << 8) & 0xFFFF) ^ CRC_TABLE[((c >> 8) ^ bytes[i]) & 0xFF];
    return c ^ 0xFFFF;
  }

  return { deflate: deflate, inflate: inflate, crc16: crc16 };
})();

/* ========================= 接力码（跨设备搬档，零服务器） =========================
   把 wq_save_v1 全量存档 DEFLATE 压缩 + base64url 编码，编成一张或多张二维码；
   扫码即打开本游戏网址（hash 携带 #r=分片 协议），集齐分片→CRC 校验→确认覆盖→恢复。
   语义=复制不是移动：源设备存档原样保留，两台设备各自独立继续。
   容量实测标定（本仓 libs/qrcode.min.js，ECC M）：
   - 819 字符 URL（109 模块）经 PNG 栅格化后 OpenCV 双端解码通过；
   - 每张二维码整链 URL 上限取 900 字符（模块数 ≤ ~110，手机相机稳定识别）；
   - 超出自动分片：#r=i/n.<base64url>，恢复端集齐 n 片按序拼接后整包 CRC 校验合并。
   压缩对比：同一份数据分别按「DEFLATE 压缩」与「原样存储」编码，取更小者
   （随机数据 DEFLATE 反而膨胀 ~5%，小存档也常出现，故必须对比）。 */
var RELAY_PARTS_KEY = 'wq_relay_parts';     /* localStorage：分片收集进度（逐张扫码跨页面累积，30 分钟时效） */
var RESUME_RUN_KEY = 'wq_relay_resume';     /* localStorage：恢复后待续的对局快照（读后即焚，当日有效） */
var RELAY_QR_MAX_URL = 900;                 /* 单张二维码整链 URL 上限（实测标定，见上） */
var RELAY_TEXT_PREFIX = 'R1.';              /* 文本形态接力码前缀（与成绩码 R 开头区分：R1. 固定两字符） */

/* ---------- base64url（RFC4648 §5，无填充，字节 <-> 字符串） ---------- */
var WQ_B64CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function wqB64Enc(bytes) {
  var out = '', i = 0, n = bytes.length;
  while (i < n) {
    var b0 = bytes[i], b1 = i + 1 < n ? bytes[i + 1] : -1, b2 = i + 2 < n ? bytes[i + 2] : -1;
    out += WQ_B64CH[b0 >> 2];
    out += b1 >= 0 ? WQ_B64CH[((b0 & 3) << 4) | (b1 >> 4)] : WQ_B64CH[(b0 & 3) << 4];
    if (b2 >= 0) {
      out += WQ_B64CH[((b1 & 15) << 2) | (b2 >> 6)];
      out += WQ_B64CH[b2 & 63];
    } else if (b1 >= 0) {
      out += WQ_B64CH[(b1 & 15) << 2];
    }
    i += 3;
  }
  return out;
}
function wqB64Dec(str) {
  var out = [], buf = 0, bits = 0, i;
  for (i = 0; i < str.length; i++) {
    var v = WQ_B64CH.indexOf(str.charAt(i));
    if (v < 0) throw new Error('relay: bad base64url char');
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 255);
    }
  }
  if (bits >= 6) throw new Error('relay: dangling base64 bits');   /* 4/3 对不齐=被截断 */
  return out;
}

/* ---------- UTF-8（存档 JSON -> 字节流；ES5 手写，不依赖 TextEncoder） ---------- */
function wqUtf8Enc(str) {
  var out = [];
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
    else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
      var lo = str.charCodeAt(i + 1);
      if (lo >= 0xDC00 && lo <= 0xDFFF) {
        i++;
        var cp = 0x10000 + ((c & 0x3FF) << 10) | (lo & 0x3FF);
        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
      } else out.push(0xEF, 0xBF, 0xBD);   /* 孤立代理项 -> U+FFFD */
    } else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
function wqUtf8Dec(bytes) {
  var out = '', i = 0;
  while (i < bytes.length) {
    var b = bytes[i];
    var cp;
    if (b < 0x80) { cp = b; i += 1; }
    else if (b >= 0xC0 && b < 0xE0 && i + 1 < bytes.length) { cp = ((b & 31) << 6) | (bytes[i + 1] & 63); i += 2; }
    else if (b >= 0xE0 && b < 0xF0 && i + 2 < bytes.length) { cp = ((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63); i += 3; }
    else if (b >= 0xF0 && b < 0xF8 && i + 3 < bytes.length) {
      cp = ((b & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63);
      i += 4;
      cp -= 0x10000;
      out += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
      continue;
    } else { out += '\uFFFD'; i += 1; continue; }
    out += String.fromCharCode(cp);
  }
  return out;
}

/* ========================= 接力码 编解码 =========================
   二进制 payload：'W'(0x57) 'Q'(0x51) ver flags crc16_hi crc16_lo body...
   flags bit0 = body 已 DEFLATE 压缩；bit1 = 携带对局快照（run 级接力，第二层）
   body = UTF-8 JSON：{ v:1, t:时间戳, save:{...全量存档}, run:{...对局快照或 null} }
   文本/分片形态：<text> = RELAY_TEXT_PREFIX + base64url(payload)
   hash  协议：#r=<i>/<n>.<base64url(该分片字节)>，i 从 1 起；n=1 时单片。 */
function relayBuildPayload(includeRun) {
  var obj = { v: 1, t: Date.now(), save: save, run: includeRun ? relayRunSnapshot() : null };
  var json = JSON.stringify(obj);
  var raw = wqUtf8Enc(json);
  var packed = WQ_DEFLATE.deflate(raw);
  var useDeflate = packed.length < raw.length;   /* 压缩对比取小者：随机/小存档压缩会膨胀 */
  var body = useDeflate ? packed : raw;
  var flags = (useDeflate ? 1 : 0) | (obj.run ? 2 : 0);
  var head = [0x57, 0x51, 1, flags];
  var crc = WQ_DEFLATE.crc16(body);
  head.push((crc >> 8) & 255, crc & 255);
  return head.concat(body);
}
function relayParsePayload(bytes) {
  if (bytes.length < 7 || bytes[0] !== 0x57 || bytes[1] !== 0x51) throw new Error('relay: bad magic');
  var ver = bytes[2], flags = bytes[3];
  if (ver !== 1) throw new Error('relay: unsupported version ' + ver);
  var crc = (bytes[4] << 8) | bytes[5];
  var body = bytes.slice(6);
  if (WQ_DEFLATE.crc16(body) !== crc) throw new Error('relay: CRC mismatch');
  var json = wqUtf8Dec(flags & 1 ? WQ_DEFLATE.inflate(body) : body);
  var obj = JSON.parse(json);
  if (!obj || obj.v !== 1 || !obj.save || typeof obj.save !== 'object') throw new Error('relay: bad body');
  return obj;
}
function relayBuildCode(includeRun) {
  return RELAY_TEXT_PREFIX + wqB64Enc(relayBuildPayload(includeRun));
}
/* 文本 -> 完整 payload（接受：R1.xxx 原文 / 含 #r=i/n.xxx 的链接 / i=n 的单分片） */
function relayTextToPayload(text) {
  var t = (text || '').trim();
  if (!t) throw new Error('relay: empty');
  var m = /#r=([0-9]{1,3})\/([0-9]{1,3})\.([A-Za-z0-9_-]+)/.exec(t);
  if (m) {
    if (m[2] !== '1' || m[1] !== '1') return { needShards: parseInt(m[2], 10) };   /* 多片文本：交给分片收集 */
    return wqB64Dec(m[3]);
  }
  if (t.indexOf(RELAY_TEXT_PREFIX) === 0) return wqB64Dec(t.slice(RELAY_TEXT_PREFIX.length));
  var m2 = /^([0-9]{1,3})\/([0-9]{1,3})\.([A-Za-z0-9_-]+)$/.exec(t);
  if (m2) {
    if (m2[2] !== '1' || m2[1] !== '1') return { needShards: parseInt(m2[2], 10) };
    return wqB64Dec(m2[3]);
  }
  throw new Error('relay: unrecognized text');
}

/* ---------- 分片协议（#r=i/n.<b64>）：按字节均分，恢复端集齐按序拼接 ---------- */
function relayShardPayload(bytes, total) {
  var n = Math.max(1, total | 0);
  var per = Math.ceil(bytes.length / n);
  var shards = [];
  for (var i = 0; i < n; i++) shards.push(bytes.slice(i * per, Math.min((i + 1) * per, bytes.length)));
  return shards;
}
/* 生成端：按单码 URL 上限算分片数，返回 {shards:[{i,n,b64}], n} */
function relayPlanShards(payload, baseLen) {
  var b64 = wqB64Enc(payload);
  var b64Total = b64.length;
  var avail = RELAY_QR_MAX_URL - baseLen - 10;   /* '#r=' + 'i/n.' 最长 '99/99.' 共 9，留 1 余量 */
  if (avail < 200) avail = 200;                  /* 极长部署路径兜底：至少给出可用分片 */
  var n = Math.max(1, Math.ceil(b64Total / avail));
  var bytes = payload;
  var shards = [];
  if (n === 1) {
    shards.push(b64);
  } else {
    var per = Math.ceil(bytes.length / n);
    for (var i = 0; i < n; i++) shards.push(wqB64Enc(bytes.slice(i * per, Math.min((i + 1) * per, bytes.length))));
  }
  return { shards: shards, n: n, b64Total: b64Total };
}
function relayPartsLoad() {
  try {
    var v = JSON.parse(localStorage.getItem(RELAY_PARTS_KEY) || 'null');
    /* 时效：30 分钟内未集齐视为弃单（部分浏览器/隐私模式可能跨页清空收集进度，
       用 localStorage 而非 sessionStorage 已实测更稳；过期自动重来，不留半包） */
    if (v && typeof v.n === 'number' && v.parts && typeof v.parts === 'object') {
      if (v.t && Date.now() - v.t > 30 * 60000) return { n: 0, parts: {} };
      return v;
    }
  } catch (e) {}
  return { n: 0, parts: {} };
}
function relayPartsSave(p) {
  try { p.t = Date.now(); localStorage.setItem(RELAY_PARTS_KEY, JSON.stringify(p)); } catch (e) {}
}
function relayPartsClear() { try { localStorage.removeItem(RELAY_PARTS_KEY); } catch (e) {} }
/* 收下一片：返回 {done:false, got:i, n} 或 {done:true, obj} 或抛错 */
function relayAcceptShard(i, n, b64) {
  if (!n || n < 1 || n > 99 || !i || i < 1 || i > n) throw new Error('relay: bad shard header');
  wqB64Dec(b64);   /* 严格解码即校验本片完整性 */
  var st = relayPartsLoad();
  if (st.n !== n) st = { n: n, parts: {} };   /* 换了新的一批：重新收集 */
  st.parts[i] = b64;
  relayPartsSave(st);
  var got = Object.keys(st.parts).length;
  if (got < n) return { done: false, got: got, n: n };
  var all = [];
  for (var k = 1; k <= n; k++) {
    var part = st.parts[k];
    if (!part) return { done: false, got: got - 1, n: n };
    all = all.concat(wqB64Dec(part));
  }
  var obj = relayParsePayload(all);   /* 整包 CRC 在此把关 */
  relayPartsClear();
  return { done: true, obj: obj };
}

/* 恢复存档（reload）后：localStorage 里带着对局快照（读后即焚）→ 直接续接。
   修复（第 7 轮）：此前这里还会再弹一次原生 confirm「现在续接吗？」——但恢复确认框
   里用户已通过勾选「同时续接接力码里进行中的对局」+「✅ 确认恢复」明确表态过，
   二次弹窗的「取消」会悄悄推翻用户已确认的选择（确认/取消与文案相反）。
   现在勾选框是唯一闸门：勾了=恢复后自动续接（快照仅当日有效），没勾=只恢复存档。 */
function relayResumeAfterReload() {
  var raw = null;
  try {
    raw = localStorage.getItem(RESUME_RUN_KEY);
    localStorage.removeItem(RESUME_RUN_KEY);   /* 读后即焚，无论续不续都不再问 */
  } catch (e) {}
  if (!raw) return;
  var snap = null;
  try { snap = JSON.parse(raw); } catch (e) {}
  var s = relaySanitizeSnapshot(snap && snap.run ? snap.run : snap);
  if (!s) return;
  /* 当日有效：隔天的对局快照不再续接（城防/横幅状态早过期了） */
  if (snap && snap.t && new Date(snap.t).toDateString() !== new Date().toDateString()) return;
  relayResumeRun(s);
}

/* ---------- 对局快照（大胆层：run 级接力，第二层） ----------
   只覆盖低风险通道：冒险/无尽（含词魂肉鸽、主题挑战包）。毒池局由挑战码承载、
   远征局词池按日期种子生成，二者不做 run 级接力（帮助页已如实标注）。 */
function relayRunSnapshot() {
  if (!run || run.ended) return null;
  if (run.mode !== 'adventure' && run.mode !== 'endless') return null;
  if (run.poison || run.realm) return null;
  return {
    mode: run.mode,
    diffKey: run.diffKey || 'normal',
    listIds: (run.listIds || []).slice(0, 8),
    stage: Math.max(1, run.stage | 0),
    killedInStage: Math.max(0, run.killedInStage | 0),
    stageSize: Math.max(0, run.stageSize | 0),
    bossStage: !!run.bossStage,
    bossMod: run.bossMod || '',
    pressure: Math.max(0, Math.min(100, Math.round(run.pressure || 0))),
    combo: Math.max(0, run.combo | 0),
    maxCombo: Math.max(0, run.maxCombo | 0),
    kills: Math.max(0, run.kills | 0),
    coinsEarned: Math.max(0, run.coinsEarned | 0),
    answered: Math.max(0, run.answered | 0),
    correct: Math.max(0, run.correct | 0),
    shields: Math.max(0, run.shields | 0),
    hints: Math.max(0, run.hints | 0),
    recent: (run.recent || []).slice(-3),
    rogue: run.rogue ? { talent: run.rogue.talent, curse: run.rogue.curse, chainN: run.rogue.chainN | 0 } : null,
    packId: run.packId || ''
  };
}
function relaySanitizeSnapshot(s) {
  if (!s || typeof s !== 'object') return null;
  if (s.mode !== 'adventure' && s.mode !== 'endless') return null;
  if ((typeof BOSS_MODS === 'undefined') || (s.bossMod && !BOSS_MODS[s.bossMod])) s.bossMod = '';
  var ids = (s.listIds instanceof Array ? s.listIds : []).filter(function (id) {
    return typeof id === 'string' && typeof listById === 'function' && !!listById(id);
  }).slice(0, 8);
  if (!ids.length) return null;
  return {
    mode: s.mode,
    diffKey: typeof s.diffKey === 'string' ? s.diffKey : 'normal',
    listIds: ids,
    stage: intOr(s.stage, 1, 1, 999),
    killedInStage: intOr(s.killedInStage, 0, 0, 100),
    stageSize: intOr(s.stageSize, 0, 0, 100),
    bossStage: !!s.bossStage,
    bossMod: s.bossMod || '',
    pressure: intOr(s.pressure, 0, 0, 99),
    combo: intOr(s.combo, 0, 0, 9999),
    maxCombo: intOr(s.maxCombo, 0, 0, 9999),
    kills: intOr(s.kills, 0, 0, 99999),
    coinsEarned: intOr(s.coinsEarned, 0, 0, 9999999),
    answered: intOr(s.answered, 0, 0, 99999),
    correct: intOr(s.correct, 0, 0, 99999),
    shields: intOr(s.shields, 0, 0, 50),
    hints: intOr(s.hints, 0, 0, 50),
    recent: (s.recent instanceof Array ? s.recent : []).filter(function (w) { return typeof w === 'string'; }).slice(-3),
    rogue: (s.rogue && typeof s.rogue === 'object') ? { talent: String(s.rogue.talent || ''), curse: String(s.rogue.curse || ''), chainN: intOr(s.rogue.chainN, 0, 0, 999) } : null,
    packId: typeof s.packId === 'string' ? s.packId : ''
  };
}
/* 恢复后续局：startRun 重建词池与 UI，再回拨到快照关卡/城防/连击（第二次 beginStage
   会顶掉第一块横幅——showBanner 内部 clearTimeout 保证单回调） */
function relayResumeRun(snap) {
  var s = relaySanitizeSnapshot(snap);
  if (!s) { toast('对局快照不可用，已恢复存档部分'); return; }
  var rogueCfg = s.rogue && s.rogue.talent ? { talent: s.rogue.talent, curse: s.rogue.curse } : null;
  startRun(s.mode, s.listIds, s.diffKey, null, rogueCfg);
  if (!run || run.ended) { toast('对局续接失败，可从主页重新开局'); return; }
  run.stage = s.stage;
  run.packId = s.packId && typeof packById === 'function' && packById(s.packId) ? s.packId : '';
  runEpoch++;                     /* startRun 第一块横幅的续问链作废 */
  beginStage();                   /* 在正确关卡重新起手（横幅文本/词缀/主题随之刷新） */
  if (s.bossStage) run.bossStage = true;
  if (s.bossMod && BOSS_MODS[s.bossMod]) run.bossMod = s.bossMod;
  if (run.bossStage && !run.bossMod && run.mode === 'adventure' && !run.rogue) run.bossMod = rnd(Object.keys(BOSS_MODS));
  if (s.stageSize > 0) run.stageSize = s.stageSize;
  /* 快照的关卡内击杀数钳到 [0, stageSize-1]：stageSize<=1（BOSS 关）或越界时归 0 */
  run.killedInStage = (run.stageSize > 1) ? Math.max(0, Math.min(run.stageSize - 1, s.killedInStage)) : 0;
  run.pressure = s.pressure;
  run.combo = s.combo;
  run.maxCombo = Math.max(s.maxCombo, s.combo);
  run.kills = s.kills;
  run.coinsEarned = s.coinsEarned;
  run.answered = s.answered;
  run.correct = s.correct;
  run.shields = s.shields;
  run.hints = s.hints;
  run.recent = s.recent.slice();
  updateHUD();
  toast('⏩ 已续接对局：第 ' + s.stage + ' 关 · 城防 ' + s.pressure + '% · 连击 ×' + s.combo);
}

/* ---------- 二维码绘制（libs/qrcode.min.js · MIT，模块级自绘保持像素感） ---------- */
function relayQrAvailable() { return typeof qrcode === 'function'; }
function drawQrTo(canvas, text, cssSize) {
  if (!relayQrAvailable()) throw new Error('qrcode lib missing');
  var q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  var n = q.getModuleCount(), quiet = 4;
  var dpr = Math.min(2, window.devicePixelRatio || 1);
  var px = Math.round(cssSize * dpr);
  canvas.width = px;
  canvas.height = px;
  canvas.style.width = cssSize + 'px';
  canvas.style.height = cssSize + 'px';
  var c = canvas.getContext('2d');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#fdfcff';
  c.fillRect(0, 0, px, px);
  c.fillStyle = '#1a1440';
  var cell = Math.floor(px / (n + quiet * 2));
  var off = Math.floor((px - cell * n) / 2);
  for (var r = 0; r < n; r++) {
    for (var col = 0; col < n; col++) {
      if (q.isDark(r, col)) c.fillRect(off + col * cell, off + r * cell, cell, cell);
    }
  }
  return n;
}

/* ---------- 接力码 UI ---------- */
var relayUi = { shards: null, n: 1, page: 1, baseLen: 0, incoming: null };
function relayBaseUrlLen() {
  try {
    return (location.origin + location.pathname).length;
  } catch (e) { return 40; }
}
/* 战斗中打开接力弹层：答题计时与压境推进必须真暂停（否则二维码还没扫完城墙先破）。
   两个窗口都要盖住：① 打开瞬间已有题在倒计时——只停 rAF 不够，timerEnd 仍按墙钟
   逼近，长暂停后一关闭当前题立即超时扣城防，故暂停时记下剩余毫秒、续跑时重设
   timerEnd=now+剩余（deadline 冻结）；② 打开瞬间正逢关卡横幅（run.q 为空）——
   横幅回调随后出的新题在 startTimer 里被抑制闸暂存时长、不起算 deadline，续跑时
   从关闭瞬间起算全额时间。 */

var relayBattlePaused = false, relayPausedLeftMs = 0;
function relayTimerSuppressed() {
  return relayBattlePaused && !$('relay-overlay').hidden;
}
function relayPauseBattleTimer() {
  var act = null;
  try { act = document.querySelector('.screen.active'); } catch (e) {}
  if (run && !run.ended && act && act.id === 'scr-battle') {
    /* 真暂停：冻结 deadline——只停 rAF 的话 timerEnd 仍按墙钟逼近，
       弹窗停留超过剩余时间后一关闭当前题立即超时扣城防（与「计时自动暂停」
       的承诺不符）。这里记下此刻剩余毫秒，续跑时重设 timerEnd=now+剩余。 */
    relayPausedLeftMs = (run.q && !run.q.locked && timerRAF && timerEnd > 0)
      ? Math.max(0, timerEnd - performance.now()) : 0;
    stopTimer();
    try { cancelCharge(); } catch (e) {}   /* 暂停期间蓄力链也一并取消 */
    relayBattlePaused = true;
  } else {
    relayBattlePaused = false;
    relayPausedLeftMs = 0;
  }
}
function relayResumeBattleTimer() {
  if (!relayBattlePaused) return;
  relayBattlePaused = false;
  if (!run || run.ended || !run.q || run.q.locked || timerRAF) { relayPausedLeftMs = 0; timerPendingSec = 0; return; }
  /* 暂停期间新出的题（startTimer 暂存时长未起算）优先：从现在起算全额时间 */
  if (timerPendingSec > 0) {
    timerEnd = performance.now() + timerPendingSec * 1000;
    timerPendingSec = 0;
  } else if (relayPausedLeftMs > 0) {
    timerEnd = performance.now() + relayPausedLeftMs;   /* 冻结的剩余值起算 */
  }
  relayPausedLeftMs = 0;
  if (timerEnd > performance.now()) { lastTickT = 0; tick(); }
}
function relayClose() {
  $('relay-overlay').hidden = true;
  overlayFocusBack();
  relayResumeBattleTimer();
}

/* ---------- 页面后台冻结（与接力弹窗的计时暂停同一套机制） ----------
   页面不可见（切后台/锁屏/切应用）时 rAF 停摆，倒计时画面不动，但 timerEnd 是
   墙钟 deadline——后台待几分钟再回来，剩余时间早被吃光，一回来当前题立刻超时
   扣城防。这里与 relayPauseBattleTimer 同构：hide 时记下此刻剩余毫秒并停表
   （hiddenPausedLeftMs 冻结 deadline），show 时用冻结的剩余值重设 timerEnd 续跑；
   后台期间若横幅回调出了新题，startTimer 的抑制闸会把时长暂存到 timerPendingSec，
   回前台从零起算全额时间。压境推进由 tick 的 rAF 驱动，后台天然停摆，无需补偿。 */
var hiddenBattlePaused = false, hiddenPausedLeftMs = 0;
document.addEventListener('visibilitychange', function () {
  var act = null;
  try { act = document.querySelector('.screen.active'); } catch (e) {}
  if (document.hidden) {
    if (run && !run.ended && act && act.id === 'scr-battle') {
      hiddenPausedLeftMs = (run.q && !run.q.locked && timerRAF && timerEnd > 0)
        ? Math.max(0, timerEnd - performance.now()) : 0;
      stopTimer();
      hiddenBattlePaused = true;
    }
  } else if (hiddenBattlePaused) {
    hiddenBattlePaused = false;
    if (!run || run.ended || !run.q || run.q.locked || timerRAF) { hiddenPausedLeftMs = 0; timerPendingSec = 0; return; }
    /* 接力弹层仍在暂停中：续跑交给 relayResumeBattleTimer，避免两处抢着起表 */
    if (relayBattlePaused) return;
    if (timerPendingSec > 0) {
      timerEnd = performance.now() + timerPendingSec * 1000;
      timerPendingSec = 0;
    } else if (hiddenPausedLeftMs > 0) {
      timerEnd = performance.now() + hiddenPausedLeftMs;   /* 冻结的剩余值起算（恢复补偿） */
    }
    hiddenPausedLeftMs = 0;
    if (timerEnd > performance.now()) { lastTickT = 0; tick(); }
  }
});
function openRelay() {
  relayUi.incoming = null;
  $('relay-gen').hidden = false;
  $('relay-recv').hidden = false;
  $('relay-confirm').hidden = true;
  $('relay-qr-wrap').hidden = true;
  $('relay-text').value = '';
  $('relay-in-text').value = '';
  $('relay-cap').textContent = '';
  $('relay-parts-note').textContent = relayPartsNote();
  $('relay-run-opt').hidden = !(run && !run.ended && (run.mode === 'adventure' || run.mode === 'endless') && !run.poison);
  $('relay-include-run').checked = true;
  $('relay-overlay').hidden = false;
  overlayFocusIn('relay-overlay', '#btn-relay-gen');
  relayPauseBattleTimer();   /* 战斗页 📲 入口：打开即暂停计时，关闭/取消时续跑 */
}
function relayPartsNote() {
  var st = relayPartsLoad();
  if (!st.n) return '';
  var got = Object.keys(st.parts).length;
  return '已收集 ' + got + '/' + st.n + ' 片（本浏览器内自动暂存，集齐后合并校验）';
}
function relayGenerate() {
  try {
    if (!relayQrAvailable()) { toast('二维码库未加载（libs/qrcode.min.js）'); return; }
    var includeRun = !$('relay-run-opt').hidden && $('relay-include-run').checked;
    var payload = relayBuildPayload(includeRun);
    relayUi.baseLen = relayBaseUrlLen();
    var plan = relayPlanShards(payload, relayUi.baseLen);
    relayUi.shards = plan.shards;
    relayUi.n = plan.n;
    relayUi.page = 1;
    var rawLen = wqUtf8Enc(JSON.stringify({ v: 1, t: 0, save: save, run: null })).length;
    $('relay-cap').textContent = '存档 ' + (rawLen / 1024).toFixed(1) + 'KB → 压缩后 ' +
      (payload.length / 1024).toFixed(1) + 'KB · 分 ' + plan.n + ' 张码';
    $('relay-text').value = RELAY_TEXT_PREFIX + wqB64Enc(payload);
    $('relay-qr-wrap').hidden = false;
    relayShowPage();
  } catch (e) {
    noteError('relayGenerate', e);
    try { toast('接力码生成失败：' + (e && e.message)); } catch (x) {}
  }
}
function relayShowPage() {
  var i = relayUi.page;
  var url = relayShardUrl(i, relayUi.n, relayUi.shards[i - 1]);
  drawQrTo($('relay-qr'), url, 280);
  $('relay-page-info').textContent = '第 ' + i + '/' + relayUi.n + ' 片';
}
function relayShardUrl(i, n, b64) {
  var base = location.origin + location.pathname;
  return base + '#r=' + i + '/' + n + '.' + b64;
}
/* hash 到货（页面加载后 init 调一次；也支持手动粘贴同样的文本） */
function relayCheckHash() {
  var m = /#r=([0-9]{1,3})\/([0-9]{1,3})\.([A-Za-z0-9_-]+)/.exec(location.hash || '');
  if (!m) return false;
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  try {
    var res = relayAcceptShard(parseInt(m[1], 10), parseInt(m[2], 10), m[3]);
    if (res.done) { relayShowConfirm(res.obj); return true; }
    openRelay();
    $('relay-parts-note').textContent = '已收到第 ' + m[1] + '/' + m[2] + ' 片 · 共收集 ' + res.got + '/' + res.n +
      ' 片——请继续扫下一张（进度已暂存，中途刷新不丢）';
    return true;
  } catch (e) {
    openRelay();
    $('relay-parts-note').textContent = '接力码解析失败：' + (e && e.message);
    return true;
  }
}
function relayRestorePaste() {
  var t = $('relay-in-text').value;
  try {
    var payload = relayTextToPayload(t);
    if (payload && payload.needShards) {
      toast('这是 ' + payload.needShards + ' 片分片码：请按顺序逐张扫码（或粘贴完整 R1. 文本）');
      return;
    }
    var obj = relayParsePayload(payload);
    relayShowConfirm(obj);
  } catch (e) {
    toast('接力码无效：' + (e && e.message));
  }
}
/* 恢复确认：先把接收设备现有存档导出为一次性备份接力码（防误覆盖丢档）。
   注意必须自己打开 #relay-overlay：hash 扫码集齐最后一片时（relayCheckHash 的
   done 路径）此前从未走过 openRelay，只切内部 section 会停在「弹层关着、确认框
   备好却没人看见」的死胡同——单片码同一条路径同样命中。 */
function relayShowConfirm(obj) {
  $('relay-overlay').hidden = false;
  overlayFocusIn('relay-overlay', '#btn-relay-apply');   /* 扫码集齐弹确认框：焦点直达「确认恢复」 */
  var cleaned = sanitizeSave(obj.save);
  relayUi.incoming = { save: cleaned, run: relaySanitizeSnapshot(obj.run), t: obj.t };
  $('relay-gen').hidden = true;
  $('relay-recv').hidden = true;
  $('relay-confirm').hidden = false;
  var m = cleaned.mastery || {};
  var words = 0;
  for (var k in m) if (ownKey(m, k)) words++;
  var when = obj.t ? new Date(obj.t) : null;
  $('relay-warn').innerHTML = '收到存档：🪙 ' + cleaned.coins + ' · ⭐ Lv.' + cleaned.level + ' · 📚 已学 ' + words +
    ' 词' + (when ? ' · 存档时间 ' + when.toLocaleString() : '') +
    '<br><b>恢复将覆盖本机现有进度</b>。下方已自动生成一次性备份接力码——复制保存后，本机进度随时可以再搬回来。' +
    '（接力=复制不是移动：发送设备的存档不受影响，两台设备各自独立继续。）';
  try {
    $('relay-backup-text').value = relayBuildCode(false);
  } catch (e) {
    $('relay-backup-text').value = '（备份码生成失败：' + (e && e.message) + '）';
  }
  var hasRun = !!relayUi.incoming.run;
  $('relay-resume-opt').hidden = !hasRun;
  if (hasRun) {
    $('relay-resume-stage').textContent = String(relayUi.incoming.run.stage);
    $('relay-resume-run').checked = true;   /* 每次恢复重置为勾选：上一次的取消勾选不泄漏到这次 */
  }
}
function relayApply() {
  var inc = relayUi.incoming;
  if (!inc) return;
  try {
    persistCancel();   /* 撤销挂起写入：防旧档在 reload 前覆盖恢复档 */
    localStorage.setItem(SAVE_KEY, JSON.stringify(inc.save));
    try {
      if (!$('relay-resume-opt').hidden && $('relay-resume-run').checked && inc.run) {
        localStorage.setItem(RESUME_RUN_KEY, JSON.stringify({ run: inc.run, t: Date.now() }));
      } else {
        localStorage.removeItem(RESUME_RUN_KEY);
      }
    } catch (e) {}
    location.reload();
  } catch (e) {
    toast('恢复失败：' + (e && e.message));
  }
}
function relayBind() {
  $('btn-relay-gen').onclick = relayGenerate;
  $('btn-relay-prev').onclick = function () {
    if (!relayUi.shards) return;
    relayUi.page = relayUi.page <= 1 ? relayUi.n : relayUi.page - 1;
    relayShowPage();
  };
  $('btn-relay-next').onclick = function () {
    if (!relayUi.shards) return;
    relayUi.page = relayUi.page >= relayUi.n ? 1 : relayUi.page + 1;
    relayShowPage();
  };
  $('btn-relay-copy').onclick = function () {
    var ta = $('relay-text');
    ta.focus(); ta.select();
    try { document.execCommand('copy'); toast('已复制完整接力码文本'); } catch (e) { toast('请手动全选复制'); }
  };
  $('btn-relay-restore').onclick = relayRestorePaste;
  $('btn-relay-backup-copy').onclick = function () {
    var ta = $('relay-backup-text');
    ta.focus(); ta.select();
    try { document.execCommand('copy'); toast('备份码已复制，粘贴保存到备忘录/聊天即可'); } catch (e) { toast('请手动全选复制'); }
  };
  $('btn-relay-cancel').onclick = function () {
    relayUi.incoming = null;
    relayClose();
  };
  $('btn-relay-apply').onclick = relayApply;
  $('btn-relay-close').onclick = relayClose;
  $('relay-include-run').onchange = relayGenerate;   /* 勾选变化即时重生成 */
}

/* ========================= 词境工坊（玩家自制关卡 · UGC，零服务器） =========================
   三步构建一个词境：① 选词源（4 个主题包/错题本勾选，或粘贴自定义词表，上限 30 词
   且必须存在于内置 2909 词词典）→ ② 选 BOSS 词缀（≤2 条，复用词缀池与战斗钩子）
   → ③ 调参数（城防血量/怪物血量/每题时限倍率 + 可选开场引言 ≤50 字）。
   词境码复用接力码的分片与 CRC 管线（DEFLATE + CRC16 + base64url + #m=i/n 分片 hash），
   文本形态前缀 RM.（与接力码 R1./挑战码 W·R 区分）；30 词+参数+引言单码可承载，超长自动分片。
   开战走 startRun 显式词池 + 词缀注入（同投毒通道），战斗照常写回 updateMastery/SRS。
   「我的词境」存 localStorage（wq_realms_v1），读取时逐条清洗，坏档自动丢弃自愈。 */
var REALMS_KEY = 'wq_realms_v1';        /* 我的词境列表 */
var REALM_TEXT_PREFIX = 'RM.';          /* 词境码文本前缀 */
var REALM_PARTS_KEY = 'wq_realm_parts'; /* 词境码分片收集进度（同接力码 30 分钟时效） */
var REALM_MAX_WORDS = 30;
var REALM_SRC_PACKS = null;             /* 惰性：[{id:'pack:roots',...}]，随 PACKS 生成 */

function realmEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* 词境数据清洗：词必须都在内置词典内（跨设备词库一致才互通），参数夹取合法区间 */
function sanitizeRealm(src) {
  if (!src || typeof src !== 'object' || src instanceof Array) return null;
  if (!buildEnc()) return null;
  var seen = {}, words = [];
  (src.words instanceof Array ? src.words : []).forEach(function (w) {
    if (typeof w !== 'string') return;
    w = w.toLowerCase();
    if (!seen[w] && ENC_INDEX[w] !== undefined) { seen[w] = 1; words.push(w); }
  });
  if (words.length < 4) return null;   /* 少于 4 词出不了像样的题（干扰项/词量都吃紧） */
  var mods = [];
  (src.mods instanceof Array ? src.mods : []).forEach(function (m) {
    if (typeof m === 'string' && BOSS_MODS[m] && mods.indexOf(m) < 0) mods.push(m);
  });
  mods = mods.slice(0, 2);
  return {
    v: 1,
    words: words.slice(0, REALM_MAX_WORDS),
    mods: mods,
    castle: numOr(src.castle, 1, 0.5, 2),
    monhp: numOr(src.monhp, 1, 0.5, 3),
    time: numOr(src.time, 1, 0.5, 2),
    intro: typeof src.intro === 'string' ? src.intro.slice(0, 50) : '',
    t: intOr(src.t, 0, 0, 8.64e15)
  };
}

/* ---------- 词境码编解码（复用接力码的 DEFLATE/CRC/base64/分片管线） ----------
   二进制 payload：'R'(0x52) 'M'(0x4D) ver flags crc16_hi crc16_lo body...
   flags bit0 = body 已 DEFLATE 压缩；body = UTF-8 JSON：{ v:1, realm:{...} } */
function realmBuildPayload(realm) {
  var json = JSON.stringify({ v: 1, realm: realm });
  var raw = wqUtf8Enc(json);
  var packed = WQ_DEFLATE.deflate(raw);
  var useDeflate = packed.length < raw.length;
  var body = useDeflate ? packed : raw;
  var head = [0x52, 0x4D, 1, useDeflate ? 1 : 0];
  var crc = WQ_DEFLATE.crc16(body);
  head.push((crc >> 8) & 255, crc & 255);
  return head.concat(body);
}
function realmParsePayload(bytes) {
  if (bytes.length < 7 || bytes[0] !== 0x52 || bytes[1] !== 0x4D) throw new Error('realm: bad magic');
  var ver = bytes[2], flags = bytes[3];
  if (ver !== 1) throw new Error('realm: unsupported version ' + ver);
  var crc = (bytes[4] << 8) | bytes[5];
  var body = bytes.slice(6);
  if (WQ_DEFLATE.crc16(body) !== crc) throw new Error('realm: CRC mismatch');
  var json = wqUtf8Dec(flags & 1 ? WQ_DEFLATE.inflate(body) : body);
  var obj = JSON.parse(json);
  var r = obj && obj.v === 1 ? sanitizeRealm(obj.realm) : null;
  if (!r) throw new Error('realm: bad body');
  return r;
}
function realmBuildCode(realm) {
  return REALM_TEXT_PREFIX + wqB64Enc(realmBuildPayload(realm));
}
/* 词境码文本 -> payload（接受：RM.xxx 原文 / 含 #m=i/n.xxx 的链接 / i=n 单分片） */
function realmTextToPayload(text) {
  var t = (text || '').trim();
  if (!t) throw new Error('realm: empty');
  var m = /#m=([0-9]{1,3})\/([0-9]{1,3})\.([A-Za-z0-9_-]+)/.exec(t);
  if (m) {
    if (m[2] !== '1' || m[1] !== '1') return { needShards: parseInt(m[2], 10) };
    return wqB64Dec(m[3]);
  }
  if (t.indexOf(REALM_TEXT_PREFIX) === 0) return wqB64Dec(t.slice(REALM_TEXT_PREFIX.length));
  var m2 = /^([0-9]{1,3})\/([0-9]{1,3})\.([A-Za-z0-9_-]+)$/.exec(t);
  if (m2) {
    if (m2[2] !== '1' || m2[1] !== '1') return { needShards: parseInt(m2[2], 10) };
    return wqB64Dec(m2[3]);
  }
  throw new Error('realm: unrecognized text');
}

/* ---------- 分片收集（同接力码：localStorage 暂存 30 分钟，集齐按序拼接+CRC 整包校验） ---------- */
function realmPartsLoad() {
  try {
    var v = JSON.parse(localStorage.getItem(REALM_PARTS_KEY) || 'null');
    if (v && typeof v.n === 'number' && v.parts && typeof v.parts === 'object') {
      if (v.t && Date.now() - v.t > 30 * 60000) return { n: 0, parts: {} };
      return v;
    }
  } catch (e) {}
  return { n: 0, parts: {} };
}
function realmPartsSave(p) {
  try { p.t = Date.now(); localStorage.setItem(REALM_PARTS_KEY, JSON.stringify(p)); } catch (e) {}
}
function realmPartsClear() { try { localStorage.removeItem(REALM_PARTS_KEY); } catch (e) {} }
function realmAcceptShard(i, n, b64) {
  if (!n || n < 1 || n > 99 || !i || i < 1 || i > n) throw new Error('realm: bad shard header');
  wqB64Dec(b64);   /* 严格解码即校验本片完整性 */
  var st = realmPartsLoad();
  if (st.n !== n) st = { n: n, parts: {} };
  st.parts[i] = b64;
  realmPartsSave(st);
  var got = Object.keys(st.parts).length;
  if (got < n) return { done: false, got: got, n: n };
  var all = [];
  for (var k = 1; k <= n; k++) {
    var part = st.parts[k];
    if (!part) return { done: false, got: got - 1, n: n };
    all = all.concat(wqB64Dec(part));
  }
  var realm = realmParsePayload(all);   /* 整包 CRC 在此把关 */
  realmPartsClear();
  return { done: true, realm: realm };
}
/* hash 到货（#m=i/n.<b64>）：扫码打开即收片，集齐弹确认框 */
function realmCheckHash() {
  var m = /#m=([0-9]{1,3})\/([0-9]{1,3})\.([A-Za-z0-9_-]+)/.exec(location.hash || '');
  if (!m) return false;
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  try {
    var res = realmAcceptShard(parseInt(m[1], 10), parseInt(m[2], 10), m[3]);
    if (res.done) { openRealm(); realmShowConfirm(res.realm); return true; }
    openRealm();
    $('realm-parts-note').textContent = '已收到词境码第 ' + m[1] + '/' + m[2] + ' 片 · 共收集 ' + res.got + '/' + res.n +
      ' 片——请继续扫下一张（进度已暂存，中途刷新不丢）';
    return true;
  } catch (e) {
    openRealm();
    $('realm-parts-note').textContent = '词境码解析失败：' + (e && e.message);
    return true;
  }
}

/* ---------- 我的词境（localStorage，坏档自愈） ---------- */
function loadRealms() {
  var out = [];
  try {
    var raw = JSON.parse(localStorage.getItem(REALMS_KEY) || '[]');
    if (raw instanceof Array) {
      raw.forEach(function (e, i) {
        var r = (e && typeof e === 'object' && !(e instanceof Array)) ? sanitizeRealm(e.realm) : null;
        if (r) out.push({ id: typeof e.id === 'string' && e.id ? e.id : ('r' + (i + 1)), realm: r, t: intOr(e.t, 0, 0, 8.64e15) });
      });
    }
  } catch (e) { out = []; }   /* 整包损坏：当作空列表（自愈），不炸启动 */
  return out.slice(0, 20);
}
function saveRealms(list) {
  try { localStorage.setItem(REALMS_KEY, JSON.stringify(list.slice(0, 20))); } catch (e) {}
}

/* ---------- 工坊界面 ---------- */
var realmUi = { shards: null, n: 1, page: 1, baseLen: 0, incoming: null };
var realmDraft = { mods: [] };   /* {mods:[], castle, monhp, time, intro}，词源每次实时收集 */

function realmSrcOptions() {
  if (!REALM_SRC_PACKS) {
    REALM_SRC_PACKS = PACKS.map(function (p) { return { id: 'pack:' + p.id, label: p.icon + ' ' + p.name }; });
    REALM_SRC_PACKS.push({ id: 'wrong', label: '📕 错题本（' + Object.keys(save.wrongBook || {}).length + ' 词）' });
  }
  /* r21 自定义词书进词境词源（导入/清除后实时增减选项） */
  var cb = customBookList();
  var cbOpt = REALM_SRC_PACKS.filter(function (o) { return o.id === 'book:custom'; })[0];
  if (cb && !cbOpt) REALM_SRC_PACKS.push({ id: 'book:custom', label: '📖 自定义词书 · ' + save.customBook.name });
  else if (!cb && cbOpt) REALM_SRC_PACKS = REALM_SRC_PACKS.filter(function (o) { return o.id !== 'book:custom'; });
  return REALM_SRC_PACKS;
}
/* 自定义词表解析：每行一词（词与释义用空格/冒号/制表符分隔均可），必须命中内置词典 */
function realmParseCustom(text) {
  var out = [], bad = [], seen = {};
  String(text || '').split(/\r?\n/).forEach(function (line) {
    var w = line.trim().split(/[\s:：,，;；\t]+/)[0] || '';
    w = w.toLowerCase().replace(/[^a-z'-]/g, '');
    if (!w) return;
    if (ENC_INDEX[w] === undefined) { if (bad.indexOf(w) < 0 && bad.length < 8) bad.push(w); return; }
    if (!seen[w]) { seen[w] = 1; out.push(w); }
  });
  return { words: out, bad: bad };
}
/* 词源勾选 -> 确定性抽样补足（同一组勾选恒出同一份词表，词境码可复现） */
function realmSampleSources(ids, need) {
  var pool = [], seen = {};
  ids.forEach(function (id) {
    if (id === 'wrong') {
      Object.keys(save.wrongBook || {}).forEach(function (w) {
        if (!seen[w] && ENC_INDEX[w] !== undefined) { seen[w] = 1; pool.push(w); }
      });
      return;
    }
    /* r21 自定义词书词源（book:custom） */
    if (id === 'book:custom') {
      var cb = customBookList();
      if (cb) cb.words.forEach(function (p) {
        if (!seen[p[0]] && ENC_INDEX[p[0]] !== undefined) { seen[p[0]] = 1; pool.push(p[0]); }
      });
      return;
    }
    var p = packById(id.slice(5));
    if (!p) return;
    packWords(p).forEach(function (x) {
      if (!seen[x.w] && ENC_INDEX[x.w] !== undefined) { seen[x.w] = 1; pool.push(x.w); }
    });
  });
  var seed = 0;
  ids.slice().sort().forEach(function (s) { seed = ((seed * 31 + hashStr(s)) | 0) >>> 0; });
  seededShuffle(pool, mulberry32(seed || 1));
  return pool.slice(0, need);
}
/* 收集当前草稿的完整词表：自定义词优先，来源勾选确定性补足到 30 */
function realmCollectDraft() {
  var srcIds = [];
  document.querySelectorAll('#realm-src-list input[type=checkbox]').forEach(function (cb) {
    if (cb.checked) srcIds.push(cb.getAttribute('data-src'));
  });
  var custom = realmParseCustom($('realm-custom-text').value);
  var words = custom.words.slice(0, REALM_MAX_WORDS);
  if (words.length < REALM_MAX_WORDS && srcIds.length) {
    realmSampleSources(srcIds, REALM_MAX_WORDS - words.length).forEach(function (w) {
      if (words.indexOf(w) < 0 && words.length < REALM_MAX_WORDS) words.push(w);
    });
  }
  return { words: words, srcIds: srcIds, customBad: custom.bad, customN: custom.words.length };
}
function realmDraftPreview() {
  var d = realmCollectDraft();
  var bits = [];
  if (d.customN) bits.push('自定义 ' + d.customN + ' 词');
  if (d.srcIds.length) bits.push('来源勾选 ' + d.srcIds.length + ' 项');
  var head = d.words.length ? ('当前词表 ' + d.words.length + ' 词（' + bits.join(' + ') + '）：' +
    d.words.slice(0, 10).join(', ') + (d.words.length > 10 ? ' …' : '')) : '尚未选够词（至少 4 词）';
  if (d.customBad.length) head += '；⚠️ 不在词典的行已忽略：' + d.customBad.join(', ');
  return head;
}
function realmDraftBuild() {
  var d = realmCollectDraft();
  if (d.words.length < 4) { toast('词境至少需要 4 个有效词（' + d.words.length + ' 个）——勾选词源或粘贴自定义词表'); return null; }
  var r = sanitizeRealm({
    words: d.words,
    mods: realmDraft.mods,
    castle: parseFloat($('realm-castle').value),
    monhp: parseFloat($('realm-monhp').value),
    time: parseFloat($('realm-time').value),
    intro: $('realm-intro').value,
    t: Date.now()
  });
  if (!r) { toast('词境参数无效'); return null; }
  return r;
}
function realmSummaryHtml(r) {
  var mods = r.mods.length ? r.mods.map(function (id) { return BOSS_MODS[id].icon + BOSS_MODS[id].name; }).join(' + ') : '无词缀';
  return '📚 词量 ' + r.words.length + ' · ⚠️ ' + mods +
    ' · 🏰 城防×' + r.castle + ' 👾 怪血×' + r.monhp + ' ⏱ 时限×' + r.time +
    (r.intro ? '<br>💬 「' + realmEsc(r.intro) + '」' : '');
}
function renderRealmSrc() {
  var wrap = $('realm-src-list');
  var html = '';
  realmSrcOptions().forEach(function (o) {
    var cnt = '';
    if (o.id === 'wrong') {
      var n = Object.keys(save.wrongBook || {}).length;
      cnt = n + ' 词';
    } else if (o.id === 'book:custom') {
      var cb = customBookList();
      cnt = cb ? (cb.words.length + ' 词') : '';
    } else {
      var p = packById(o.id.slice(5));
      cnt = p ? (packWords(p).length + ' 词') : '';
    }
    html += '<label class="list-opt realm-src-opt"><input type="checkbox" data-src="' + o.id + '">' +
      '<div><div class="lst-name">' + o.label + '</div>' + (cnt ? '<div class="lst-sub">' + cnt + '</div>' : '') + '</div></label>';
  });
  wrap.innerHTML = html;
}
function renderRealmMods() {
  var wrap = $('realm-mod-list');
  var html = '';
  Object.keys(BOSS_MODS).forEach(function (id) {
    var m = BOSS_MODS[id];
    var on = realmDraft.mods.indexOf(id) >= 0;
    html += '<button class="btn btn-tiny realm-mod-chip' + (on ? ' on' : '') + '" data-mod="' + id +
      '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + realmEsc(m.desc) + '">' + m.icon + ' ' + m.name + '</button>';
  });
  wrap.innerHTML = html;
  $('realm-mod-note').textContent = '已选 ' + realmDraft.mods.length + '/2 条词缀';
}
function renderRealmList() {
  var list = loadRealms();
  var wrap = $('realm-saved-list');
  if (!list.length) {
    wrap.innerHTML = '<p class="hint">还没有保存的词境——完成三步构建后点「💾 保存到我的词境」。</p>';
    return;
  }
  var html = '';
  list.forEach(function (e, i) {
    html += '<div class="realm-saved-row"><div class="realm-saved-info"><b>🌌 词境 #' + (list.length - i) +
      '</b><small>' + (e.t ? new Date(e.t).toLocaleDateString() : '') + '</small>' +
      '<div class="realm-saved-sum">' + realmSummaryHtml(e.realm) + '</div></div>' +
      '<div class="realm-saved-acts">' +
      '<button class="btn btn-tiny btn-primary" data-realm-play="' + e.id + '">▶ 重玩</button>' +
      '<button class="btn btn-tiny" data-realm-share="' + e.id + '">📤 分享</button>' +
      '<button class="btn btn-tiny danger" data-realm-del="' + e.id + '" aria-label="删除词境 #' + (list.length - i) + '">🗑️</button>' +
      '</div></div>';
  });
  wrap.innerHTML = html;
}
function openRealm() {
  if (!buildEnc()) { showLoadFail(); return; }
  showScreen('scr-realm');
  /* 重进一律恢复默认草稿：词源勾选（下方 renderRealmSrc 重建即全不勾）、自定义词表、
     词缀、三个参数旋钮、开场引言全部复位——上一次编辑的半成品不再悄悄带进下一次生成 */
  realmDraft.mods = [];
  $('realm-custom-text').value = '';
  $('realm-castle').value = '1';
  $('realm-monhp').value = '1';
  $('realm-time').value = '1';
  $('realm-castle-val').textContent = '×1.0';
  $('realm-monhp-val').textContent = '×1.0';
  $('realm-time-val').textContent = '×1.0';
  $('realm-intro').value = '';
  $('realm-intro-count').textContent = '0/50';
  realmUi.incoming = null;
  realmUi.shards = null;
  $('realm-share').hidden = true;
  $('realm-confirm').hidden = true;
  $('realm-in-text').value = '';
  $('realm-parts-note').textContent = '';
  /* 词表草稿的清空必须先于摘要行重渲染：renderRealmSrc 重建词源列表（全部不勾）才是
     真正的「清空词表」，之后再按复位后的 DOM 算摘要——顺序反了会把旧勾选的词表
     残留在摘要行（「当前词表 N 词」谎报），点生成时与 UI 不一致。 */
  renderRealmSrc();
  $('realm-src-note').textContent = realmDraftPreview();
  renderRealmMods();
  renderRealmList();
}

/* ---------- 生成 / 分享（复用接力码分片与二维码绘制） ---------- */
function realmGenerate() {
  try {
    var r = realmDraftBuild();
    /* 词数不足/参数无效时 realmDraftBuild 必已 toast（「词境至少需要 4 个有效词…」/
       「词境参数无效」），这里 return 不构成静默路径 */
    if (!r) return;
    if (!relayQrAvailable()) { toast('二维码库未加载（libs/qrcode.min.js），仍可复制文本词境码'); }
    realmShowShare(r);
  } catch (e) {
    noteError('realmGenerate', e);
    try { toast('词境码生成失败：' + (e && e.message)); } catch (x) {}
  }
}
function realmShowShare(r) {
  var payload = realmBuildPayload(r);
  realmUi.baseLen = relayBaseUrlLen();
  var plan = relayPlanShards(payload, realmUi.baseLen);   /* 复用接力码分片规划（超长自动分片） */
  realmUi.shards = plan.shards;
  realmUi.n = plan.n;
  realmUi.page = 1;
  $('realm-share').hidden = false;
  $('realm-share-sum').innerHTML = realmSummaryHtml(r);
  $('realm-text').value = realmBuildCode(r);
  var qrWrap = $('realm-qr-wrap');
  if (relayQrAvailable()) {
    qrWrap.hidden = false;
    realmShowPage();
  } else {
    qrWrap.hidden = true;
  }
  try { $('realm-share').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
  toast('🌌 词境码已生成' + (plan.n > 1 ? '（超长自动分片：共 ' + plan.n + ' 张码）' : '（单码承载）') + '，复制文本或扫码分享');
}
function realmShowPage() {
  var i = realmUi.page;
  var url = location.origin + location.pathname + '#m=' + i + '/' + realmUi.n + '.' + realmUi.shards[i - 1];
  drawQrTo($('realm-qr'), url, 260);
  $('realm-page-info').textContent = '第 ' + i + '/' + realmUi.n + ' 片';
}

/* ---------- 粘贴 / 扫码 -> 摘要确认 -> 开战 ---------- */
function realmRestorePaste() {
  try {
    var payload = realmTextToPayload($('realm-in-text').value);
    if (payload && payload.needShards) {
      toast('这是 ' + payload.needShards + ' 片分片词境码：请按顺序逐张扫码（或粘贴完整 RM. 文本）');
      return;
    }
    realmShowConfirm(realmParsePayload(payload));
  } catch (e) {
    toast('词境码无效：' + (e && e.message));
  }
}
function realmShowConfirm(r) {
  openRealm();
  realmUi.incoming = r;
  $('realm-confirm').hidden = false;
  $('realm-confirm-body').innerHTML = '<div class="realm-warn">📥 收到词境</div>' +
    '<div class="realm-sum-box">' + realmSummaryHtml(r) + '</div>' +
    '<p class="hint">开战将严格按词境词表与参数出题（词缀照常生效），学习进度与间隔重复照常写回。</p>';
  try { $('realm-confirm').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
}

/* ---------- 开战：显式词池 + 词缀注入（复用投毒管线） ---------- */
function startRealmBattle(realm) {
  var r = sanitizeRealm(realm);
  if (!r) { toast('词境数据无效'); return; }
  var pool = [];
  r.words.forEach(function (w) {
    var m = meaningOfAny(w);
    if (m && !pool.some(function (x) { return x.w === w; })) pool.push({ w: w, m: m });
  });
  if (pool.length < 4) { toast('词境词量不足，无法开战'); return; }
  var ids = (save.lastLists || []).filter(function (id) { return !!listById(id); });
  if (!ids.length) ids = [activeBookId()];   // r21 词书分桶：默认词表跟当前词书走
  startRun('adventure', ids, 'normal', pool);   /* 显式词池（同投毒通道），SRS 照常写回 */
  run.realm = r;
  run.stageSize = pool.length;   /* 单一词境一战定胜负 */
  run.unitCtx = null;
  run.unitSet = null;
  r.mods.forEach(markModSeen);   /* 词缀图鉴：词境遭遇也记账 */
  updateHUD();
  var modTxt = r.mods.length ? ('⚠️ ' + r.mods.map(function (id) {
    var m = BOSS_MODS[id];
    return m.icon + ' ' + m.name + '：' + m.desc;
  }).join('　')) : '';
  showBanner('🌌 词境开启', (r.intro ? '💬 ' + realmEsc(r.intro) + '<br>' : '') +
    '词量 ' + pool.length + ' · 🏰 城防×' + r.castle + ' · 👾 怪血×' + r.monhp + ' · ⏱ 时限×' + r.time +
    (modTxt ? '<br>' + modTxt : ''),
    function () { nextMonster(); }, 2600);
}

/* ---------- 词境屏事件绑定 ---------- */
function realmBind() {
  $('btn-realm-back').onclick = function () { showScreen('scr-home'); refreshHome(); };
  $('realm-src-list').addEventListener('change', function () {
    $('realm-src-note').textContent = realmDraftPreview();
  });
  $('realm-custom-text').addEventListener('input', function () {
    $('realm-src-note').textContent = realmDraftPreview();
  });
  $('realm-mod-list').addEventListener('click', function (e) {
    var b = e.target.closest('.realm-mod-chip');
    if (!b) return;
    var id = b.getAttribute('data-mod');
    var i = realmDraft.mods.indexOf(id);
    if (i >= 0) realmDraft.mods.splice(i, 1);
    else if (realmDraft.mods.length >= 2) { toast('词缀最多选 2 条，先取消一条再选'); return; }
    else realmDraft.mods.push(id);
    renderRealmMods();
  });
  [['realm-castle', 'realm-castle-val'], ['realm-monhp', 'realm-monhp-val'], ['realm-time', 'realm-time-val']]
    .forEach(function (pair) {
      var input = $(pair[0]), val = $(pair[1]);
      var sync = function () { val.textContent = '×' + parseFloat(input.value).toFixed(1); };
      input.addEventListener('input', sync);
      sync();
    });
  $('realm-intro').addEventListener('input', function () {
    if (this.value.length > 50) this.value = this.value.slice(0, 50);
    $('realm-intro-count').textContent = this.value.length + '/50';
  });
  $('btn-realm-save').onclick = function () {
    var r = realmDraftBuild();
    if (!r) return;
    var list = loadRealms();
    list.unshift({ id: 'r' + Date.now().toString(36) + Math.floor(Math.random() * 1000), realm: r, t: Date.now() });
    saveRealms(list);
    renderRealmList();
    toast('💾 词境已保存到「我的词境」');
  };
  $('btn-realm-gen').onclick = realmGenerate;
  $('btn-realm-play').onclick = function () {
    var r = realmDraftBuild();
    if (!r) return;
    startRealmBattle(r);
  };
  $('btn-realm-copy').onclick = function () {
    var ta = $('realm-text');
    ta.focus(); ta.select();
    try { document.execCommand('copy'); toast('已复制完整词境码文本'); } catch (e) { toast('请手动全选复制'); }
  };
  $('btn-realm-prev').onclick = function () {
    if (!realmUi.shards) return;
    realmUi.page = realmUi.page <= 1 ? realmUi.n : realmUi.page - 1;
    realmShowPage();
  };
  $('btn-realm-next').onclick = function () {
    if (!realmUi.shards) return;
    realmUi.page = realmUi.page >= realmUi.n ? 1 : realmUi.page + 1;
    realmShowPage();
  };
  $('btn-realm-parse').onclick = realmRestorePaste;
  $('btn-realm-confirm-cancel').onclick = function () {
    realmUi.incoming = null;
    $('realm-confirm').hidden = true;
  };
  $('btn-realm-confirm-play').onclick = function () {
    var r = realmUi.incoming;
    realmUi.incoming = null;
    $('realm-confirm').hidden = true;
    if (r) startRealmBattle(r);
  };
  /* 我的词境列表：重玩 / 分享 / 删除（事件委托） */
  $('realm-saved-list').addEventListener('click', function (e) {
    var play = e.target.closest('[data-realm-play]');
    if (play) {
      var hit = loadRealms().filter(function (x) { return x.id === play.getAttribute('data-realm-play'); })[0];
      if (hit) startRealmBattle(hit.realm);
      return;
    }
    var share = e.target.closest('[data-realm-share]');
    if (share) {
      var hit2 = loadRealms().filter(function (x) { return x.id === share.getAttribute('data-realm-share'); })[0];
      if (hit2) realmShowShare(hit2.realm);
      return;
    }
    var del = e.target.closest('[data-realm-del]');
    if (del) {
      var id = del.getAttribute('data-realm-del');
      if (!confirm('删除这个词境？（不影响学习进度）')) return;
      saveRealms(loadRealms().filter(function (x) { return x.id !== id; }));
      /* 删除 = 列表整体重建，正被点的删除键随 innerHTML 销毁 → 焦点掉 BODY（r14）。
         还回同位次词境行的第一个可用按钮；列表删空则退回工坊返回键 */
      var delIdx = Array.prototype.indexOf.call($('realm-saved-list').querySelectorAll('[data-realm-del]'), del);
      renderRealmList();
      var nb = $('realm-saved-list').querySelectorAll('button')[delIdx * 3];
      if (nb) { try { nb.focus(); } catch (e2) {} }
      else { try { $('btn-realm-back').focus(); } catch (e3) {} }
    }
  });
}

/* ========================= 分享卡（离屏 canvas 战报合成） =========================
   900×1200 竖版，风格沿用游戏配色（深紫底/金色标题/像素描边）。三种战绩：
   投毒战绩（毒词×N/攻克数/胜负/日期）、远征成绩（积分/三枚章/日期）、
   词魂肉鸽战绩（到达关卡/天赋/诅咒）。同一战绩复用同一画布与 dataURL。 */
var ShareCard = {
  W: 900, H: 1200,
  cache: {},        /* key -> { canvas, dataURL, key } */
  lastKey: '',
  homeUrl: function () {
    try { return location.origin + location.pathname; } catch (e) { return ''; }
  },
  dateStr: function (t) {
    var d = t ? new Date(t) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    return d.getFullYear() + '.' + (d.getMonth() + 1) + '.' + d.getDate();
  },
  /* ---- 数据构造 ---- */
  fromPoisonLog: function (entry) {
    var e = entry || {};
    var words = e.words || [];
    var pending = !!e.pending;
    var title = e.role === 'set' ? '☠️ 毒池挑战 · 我布的毒' : '🗡️ 毒池挑战 · 我闯的毒';
    var outcome = pending ? '等待好友回贴战报'
      : (e.role === 'set' ? (e.win ? '毒计被破解' : '毒计成功！') : (e.win ? '通关成功！' : '未能通关'));
    return {
      kind: 'poison',
      title: title,
      outcome: outcome,
      rows: [
        ['毒词', '×' + (e.total || words.length || 0)],
        ['攻克', (pending && e.cleared === undefined) ? '—' : ((e.cleared || 0) + '/' + (e.total || words.length || 0))],
        ['战果', outcome],
        ['日期', this.dateStr(e.t)]
      ],
      qrText: this.homeUrl(),
      qrLabel: '扫码打开 · 单词大冒险'
    };
  },
  fromExpedition: function (runData) {
    var clearedStages = Math.min(3, (runData.stage - 1) + (runData.ended === 'done' ? 1 : 0));
    var medals = [];
    for (var i = 0; i < 3; i++) medals.push(i < clearedStages ? '🏆' : '·');
    return {
      kind: 'expedition',
      title: '🚀 每日远征战报',
      outcome: runData.ended === 'done' ? '远征告捷！' : '远征撤退',
      rows: [
        ['远征积分', String(runData.expScore || 0)],
        ['击杀敌军', (runData.kills || 0) + ' / 19'],
        ['最高连击', '×' + (runData.maxCombo || 0)],
        ['三枚章', medals.join(' ')],
        ['城堡', '🏰 Lv.' + (typeof castleLevel === 'function' ? castleLevel() : 1)],
        ['日期', this.dateStr(Date.now())]
      ],
      qrText: this.homeUrl(),
      qrLabel: '扫码应战 · 全员同题'
    };
  },
  fromRogue: function (runData) {
    var rgt = (typeof rogueTalent === 'function') ? rogueTalent(runData.rogue && runData.rogue.talent) : null;
    var curse = (runData.rogue && runData.rogue.curse && typeof BOSS_MODS !== 'undefined') ? BOSS_MODS[runData.rogue.curse] : null;
    return {
      kind: 'rogue',
      title: '🎲 词魂肉鸽战报',
      outcome: runData.ended === 'done' ? '👑 词魂加冕！' : '止步第 ' + (runData.stage || 1) + ' 关',
      rows: [
        ['到达关卡', '第 ' + (runData.stage || 1) + ' / 6 关'],
        ['天赋', rgt ? (rgt.icon + ' ' + rgt.name) : '—'],
        ['诅咒', curse ? (curse.icon + ' ' + curse.name) : '—'],
        ['击杀', String(runData.kills || 0)],
        ['城堡', '🏰 Lv.' + (typeof castleLevel === 'function' ? castleLevel() : 1)],
        ['日期', this.dateStr(Date.now())]
      ],
      qrText: this.homeUrl(),
      qrLabel: '扫码挑战 · 词魂肉鸽'
    };
  },
  fromPoisonRun: function (runData) {
    var cleared = Object.keys(runData.poisonCleared || {}).length;
    var total = (runData.poison && runData.poison.words.length) || 0;
    var code = '';
    try { code = buildResultCode() || ''; } catch (e) { code = ''; }
    return {
      kind: 'poison-run',
      title: '☠️ 噩梦毒池战报',
      outcome: runData.ended === 'done' ? '通关成功！' : '未能通关',
      rows: [
        ['毒词', '×' + total],
        ['攻克', cleared + '/' + total],
        ['战果', runData.ended === 'done' ? '通关成功！' : '未能通关'],
        ['城堡', '🏰 Lv.' + (typeof castleLevel === 'function' ? castleLevel() : 1)],
        ['日期', this.dateStr(Date.now())]
      ],
      qrText: code || this.homeUrl(),
      qrLabel: code ? '扫码得成绩码 · 粘贴回给出题者' : '扫码打开 · 单词大冒险'
    };
  },
  /* ---- 绘制（复用：同 key 直接返回缓存） ---- */
  ensure: function (data) {
    var key = data.kind + '|' + JSON.stringify(data.rows) + '|' + data.qrText;
    if (this.cache[key]) { this.lastKey = key; return this.cache[key]; }
    var cv = this.cache[key] && this.cache[key].canvas ? this.cache[key].canvas : null;
    if (!cv) cv = document.createElement('canvas');
    this.draw(cv, data);
    var item = { canvas: cv, dataURL: cv.toDataURL('image/png'), key: key };
    /* 缓存上限：只保留最近 4 张（内存友好） */
    var keys = Object.keys(this.cache);
    if (keys.length >= 4) delete this.cache[keys[0]];
    this.cache[key] = item;
    this.lastKey = key;
    return item;
  },
  draw: function (cv, data) {
    var W = this.W, H = this.H;
    cv.width = W; cv.height = H;
    var c = cv.getContext('2d');
    /* 底：游戏同款深紫渐变 */
    var g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2a2070');
    g.addColorStop(0.55, '#1a1440');
    g.addColorStop(1, '#0c0a20');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    /* 像素网格 + 顶部光晕（像素感） */
    c.strokeStyle = 'rgba(255,255,255,.035)';
    c.lineWidth = 2;
    for (var gx = 0; gx <= W; gx += 30) { c.beginPath(); c.moveTo(gx + .5, 0); c.lineTo(gx + .5, H); c.stroke(); }
    for (var gy = 0; gy <= H; gy += 30) { c.beginPath(); c.moveTo(0, gy + .5); c.lineTo(W, gy + .5); c.stroke(); }
    var glow = c.createRadialGradient(W / 2, 150, 30, W / 2, 150, 480);
    glow.addColorStop(0, 'rgba(124,92,255,.5)');
    glow.addColorStop(1, 'rgba(124,92,255,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, W, 700);
    /* 角标：游戏名（左上） */
    c.fillStyle = '#ffd166';
    c.font = '900 34px "PingFang SC", "Microsoft YaHei", sans-serif';
    c.textAlign = 'left';
    c.fillText('⚔️ 单词大冒险', 56, 92);
    /* 大字标题 */
    c.textAlign = 'center';
    c.fillStyle = '#f2efff';
    c.font = '900 78px "PingFang SC", "Microsoft YaHei", sans-serif';
    c.fillText(data.title, W / 2, 260);
    /* 战果横条 */
    c.font = '800 44px "PingFang SC", "Microsoft YaHei", sans-serif';
    c.fillStyle = '#3ddc84';
    c.fillText(data.outcome, W / 2, 340);
    /* 数据块（像素质感卡片）：行高按行数自适应，底部给二维码留固定区 */
    var qy = H - 430, qs = 280;                       /* 二维码白底区 */
    var ry = 410, rowsBottom = qy - 40;
    var n2 = data.rows.length;
    var gap = n2 > 4 ? 12 : 18;
    var rh = Math.floor((rowsBottom - ry - gap * (n2 - 1)) / n2);
    if (rh > 92) rh = 92;
    var labSize = rh >= 64 ? 38 : 30, valSize = rh >= 64 ? 42 : 34;
    c.textAlign = 'left';
    for (var i = 0; i < n2; i++) {
      var y = ry + i * (rh + gap);
      c.fillStyle = 'rgba(255,255,255,.07)';
      this.pxRect(c, 90, y, W - 180, rh, 14);
      c.fillStyle = '#a9a3d6';
      c.font = '700 ' + labSize + 'px "PingFang SC", "Microsoft YaHei", sans-serif';
      c.fillText(data.rows[i][0], 130, y + rh / 2 + labSize * 0.36);
      c.textAlign = 'right';
      c.fillStyle = '#ffd166';
      c.font = '900 ' + valSize + 'px Consolas, "Courier New", monospace';
      c.fillText(data.rows[i][1], W - 130, y + rh / 2 + valSize * 0.36);
      c.textAlign = 'left';
    }
    /* 二维码（白底像素块） */
    var qx = W / 2 - qs / 2;
    c.fillStyle = '#fdfcff';
    this.pxRect(c, qx - 14, qy - 14, qs + 28, qs + 28, 18);
    try {
      var qq = qrcode(0, 'M');
      qq.addData(data.qrText, 'Byte');
      qq.make();
      var n = qq.getModuleCount();
      var cell = Math.floor(qs / n);
      var off = (qs - cell * n) / 2;
      c.fillStyle = '#1a1440';
      for (var r2 = 0; r2 < n; r2++) {
        for (var c2 = 0; c2 < n; c2++) {
          if (qq.isDark(r2, c2)) c.fillRect(qx + off + c2 * cell, qy + off + r2 * cell, cell, cell);
        }
      }
    } catch (e) {   /* 二维码库缺失/内容超容：降级画占位框 */
      c.strokeStyle = '#a9a3d6';
      c.lineWidth = 4;
      c.strokeRect(qx, qy, qs, qs);
    }
    c.textAlign = 'center';
    c.fillStyle = '#a9a3d6';
    c.font = '700 24px "PingFang SC", "Microsoft YaHei", sans-serif';
    c.fillText(data.qrLabel, W / 2, qy + qs + 44);
    /* 底部口号 */
    c.fillStyle = 'rgba(169,163,214,.75)';
    c.font = '700 24px "PingFang SC", "Microsoft YaHei", sans-serif';
    c.fillText('打怪 · 闯关 · 记单词', W / 2, H - 52);
  },
  pxRect: function (c, x, y, w, h, r) {   /* 关掉平滑的圆角矩形，像素感 */
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
    c.fill();
  },
  /* ---- 分发：Web Share 优先（带图），不支持/失败自动降级到预览+下载 ---- */
  share: function (data) {
    var item;
    try { item = this.ensure(data); }
    catch (e) { toast('分享卡生成失败：' + (e && e.message)); return; }
    var self = this;
    var tryShare = function (file) {
      try {
        var ok = file && navigator.canShare && navigator.canShare({ files: [file] });
        if (!ok) { self.preview(item); return; }
        var settled = false;
        /* 2s 竞速兜底：个别环境（无 UI 的 headless/受限 WebView）share() 永远挂起，
           真机上系统分享面板毫秒级弹出，竞速永不触发 */
        var race = setTimeout(function () {
          if (!settled) { settled = true; self.preview(item); }
        }, 2000);
        navigator.share({ files: [file], title: '单词大冒险 · 战报', text: data.title }).then(function () {
          if (!settled) { settled = true; clearTimeout(race); }
        }, function (err) {
          if (settled) return;
          settled = true; clearTimeout(race);
          /* 用户主动取消（AbortError）不打扰；环境拒绝/失败回落预览下载 */
          if (err && err.name === 'AbortError') return;
          self.preview(item);
        });
      } catch (e) { self.preview(item); }
    };
    if (!navigator.share) { this.preview(item); return; }
    try {
      if (item.canvas.toBlob) {
        item.canvas.toBlob(function (blob) {
          if (!blob) { self.preview(item); return; }
          try { tryShare(new File([blob], 'word-quest-battle-card.png', { type: 'image/png' })); }
          catch (x) { self.preview(item); }
        }, 'image/png');
        return;
      }
      this.preview(item);   /* toBlob 不可用：直接预览下载 */
    } catch (e) { this.preview(item); }
  },
  preview: function (item) {
    $('share-img').src = item.dataURL;
    var dl = $('btn-share-download');
    dl.onclick = function () {
      var a = document.createElement('a');
      a.href = item.dataURL;
      a.download = 'word-quest-battle-card.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast('PNG 已开始下载');
    };
    $('share-overlay').hidden = false;
    overlayFocusIn('share-overlay', '#btn-share-download');
  }
};
function closeShareOverlay() {
  $('share-overlay').hidden = true;
  overlayFocusBack();
}
function bindShareOverlay() {
  $('btn-share-close').onclick = closeShareOverlay;
}
/* 结算页入口：按本局类型构造分享卡数据 */
function openShareCardForResult() {
  if (!run) return;
  var data = null;
  if (run.poison) data = ShareCard.fromPoisonRun(run);
  else if (run.mode === 'expedition') data = ShareCard.fromExpedition(run);
  else if (run.rogue) data = ShareCard.fromRogue(run);
  if (!data) { toast('本局类型暂不支持分享卡'); return; }
  ShareCard.share(data);
}

function init() {
  var wordsOk = !!buildEnc();
  makeDeco($('home-deco'), ['🌲', '✨', '🍄', '🦋', '🌟', '⛰️'], 10);
  Parallax.bind();           /* 背景分层视差（r18）：指针驱动双层景深，懒渲染 */
  TTS.init();
  bindEvents();
  refreshHome();
  showScreen('scr-home');
  startWatchdog();
  relayCheckHash();          /* 带接力码 hash 打开：收片/恢复流程（#r=i/n.<b64>） */
  realmCheckHash();          /* 带词境码 hash 打开：收片/确认开战流程（#m=i/n.<b64>） */
  relayResumeAfterReload();  /* 恢复存档后若带有对局快照，按勾选自动续接（run 级接力第二层） */
  if (!wordsOk) showLoadFail();   /* 词库加载失败：给可恢复提示，而不是无声死页 */
  /* PWA：本地服务 / https 下注册离线缓存（双击 file:// 打开时自动跳过）。
     updateViaCache:'none'：SW 脚本的更新检查绕过 HTTP 缓存——否则 sw.js 自身被
     启发式新鲜缓存时（本地 python 服务器只发 Last-Modified 不发 Cache-Control），
     浏览器会连续多次加载都用旧 SW 字节，版本更新迟迟不生效 */
  if ('serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    try { navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(function () {}); } catch (e) {}
  }
}

init();

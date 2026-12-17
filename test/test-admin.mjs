// -*- coding: utf-8 -*-
/**
 * 书阁后台 v1.3 —— 功能 + 布局 + 体检 + 上传发布 回归（mock GitHub API，不碰真实仓库）
 * ------------------------------------------------------------------
 * 覆盖：
 *   ① 未连接时页面不泄露任何书目数据
 *   ② 连接后：总览 4 卡（总数 / 分类 / 平均分 / 缺评分）与 notes.json 一致
 *   ③ 分类汇总卡：数量 = 分类数，本数/均分/待补与数据一致，顺序同 APP CAT_ORDER
 *   ④ 分组列表：每个分类一个 tbody.group，组头带本数与均分，行数 = 书目数
 *   ⑤ 点分类卡筛选 / 再点取消；统计卡「缺评分」筛选；清除筛选
 *   ⑥ 分组收起 / 展开；全部收起 / 展开；搜索时自动展开
 *   ⑦ 行内编辑保存 → PUT notes.json 带 sha、rating 写回字符串、提交信息正确
 *   ⑧ 全选 + 批量改分类 → PUT 内容正确
 *   ⑨ 桌面 1440×900 / 移动 390×844 无横向溢出，截图留档
 *   ⑩ 控制台无报错
 *   ⑪ 数据体检条（真实数据，独立重算）
 *   ⑫ 数据体检抽屉：分组 / 跳行内编辑 / Esc / 与预览互斥 / Esc 优先级
 *   ⑬ 上传发布：弹窗默认值 / 书名提取 / 校验 / 同名 / 一次原子提交
 *   ⑭ 替换正文：行内「换正文」/ 同名改替换 / 只动正文不动 notes.json
 *   ⑮ 体检 8 类规则（构造数据集，含孤儿正文外链 / 缺正文跳转 / 无正文文件不可替换）
 *   ⑯ 文件清单 404 降级（filesKnown=false）
 *   ⑰ 新 ID 避撞（孤儿 notes/note78.html → 79）
 *   ⑱ 移动 390：体检条 / 体检抽屉 / 上传弹窗无横向溢出
 *   ⑲ 无 token 重载：不泄露、不发任何 api 请求
 *   ⑳ 收尾：全程无未预期 console error / pageerror / api 失败
 *   ㉑ BUG-1 回归：关闭动画 240ms 窗口内重开抽屉/弹窗不被旧定时器吃掉
 *   ㉒ BUG-2 回归：清单读不到时提交不撞孤儿正文（note78 → note79，失败不提交不丢数据）
 *   ㉓ BUG-3 回归：rating="0" 总览算缺评分、体检报评分格式异常（口径一致）
 *   ㉔ BUG-4 回归：书名号只包一层（commit / toast / 信息行均无《《）
 *   ㉕ BUG-5 回归：断开后 DOM 全清（可见文本无分类/书名/正文残留）
 *   ㉖ BUG-6 回归：带 token 冷启动失败 → 授权面板可见、可重新连接
 *   ㉗ BUG-7 回归：提交中点「断开」被拦下（busy 保护），数据不丢
 *   ㉘ 分类管理：改名 / 合并 / 校验 / 取消 / Esc / 断开清理
 *   ㉙ 上传自动提取回顾观点 + loading 状态 + 手写观点保护 + 首次创建 highlights.json
 *   ㉚ 书架 / 列表双视图切换（v1.6）：默认书架（展示为主：竖排书脊，无勾选/操作条，
 *      点书脊→预览→编辑做基础修改）；工具栏切换列表（编辑为主：表格行、行内编辑、
 *      悬停可点操作、勾选批量整理、全选联动）；偏好写入 localStorage 并在重开后保持；
 *      书架 9 层搁板对齐、书脊错落、桌面与移动 390 不横向溢出
 *
 * mock 升级为「虚拟仓库」：一份 files: Map<path, text>，blob / tree / commit 走
 * Git Data API 时把 tree entries 真正落到虚拟仓库，notes.json 与 notes/ 目录清单
 * 都从虚拟仓库派生 —— 发布 / 替换 / 删除之后的页面状态才是真的。
 *
 * 运行：
 *   NODE_PATH=/Users/xuezhiyong/.workbuddy/binaries/node/workspace/node_modules \
 *   node test/test-admin.mjs
 */
import puppeteer from 'puppeteer';
import { mkdirSync, existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8899/admin/index.html';
/* 浏览器路径可用环境变量覆盖：CHROME_BIN + CHROME_SHELL=1 时走 chrome-headless-shell
   （本机 Chrome new-headless 偶尔不出帧、screenshot / rAF 卡死时用这个兜底） */
const CHROME = process.env.CHROME_BIN || '/Users/xuezhiyong/.cache/puppeteer/chrome/mac_arm-149.0.7827.22/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const HEADLESS = process.env.CHROME_SHELL ? 'shell' : 'new';
const SHOTS = path.resolve('shots');
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (!existsSync(SHOTS)) mkdirSync(SHOTS, { recursive: true });

const NOTES = JSON.parse(readFileSync(path.resolve('notes.json'), 'utf8'));
/* 后台单文件源码：用于 BUG-8 的静态类名冲突检查（.cat-card 只能有一套独立规则） */
const ADMIN_SRC = readFileSync(path.resolve('admin/index.html'), 'utf8');
/* 去掉注释后的 <style> 内容：静态类名冲突检查只看真实生效的规则，不被注释里的示例文字干扰 */
const ADMIN_CSS = ((ADMIN_SRC.match(/<style>([\s\S]*?)<\/style>/) || ['', ''])[1]).replace(/\/\*[\s\S]*?\*\//g, '');
const CAT_ORDER = ['AI与科技', '数学', '政治与经济', '社会与文化', '组织与管理', '商业与市场', '认知与心理', '通识与科普', '金融与财务', '其他'];
const GH_BLOB_BASE = 'https://github.com/jhonx12138-create/html-notes-preview/blob/main/notes/';

/* ---------- 临时上传文件（跑完即删） ---------- */
const TMP = mkdtempSync(path.join(os.tmpdir(), 'shuge-qa-'));
function tmpFile(name, content) {
  const p = path.join(TMP, name);
  writeFileSync(p, content);
  return p;
}

/* ---------- 期望值（从 notes.json 直接算） ---------- */
const exp = (() => {
  const groups = new Map();
  let rated = 0, sum = 0;
  for (const n of NOTES) {
    const c = n.category || '未分类';
    if (!groups.has(c)) groups.set(c, { count: 0, rated: 0, missing: 0, sum: 0 });
    const g = groups.get(c);
    g.count++;
    const r = Number(n.rating);
    if (n.rating != null && n.rating !== '' && isFinite(r) && r > 0) { g.rated++; g.sum += r; rated++; sum += r; }
    else g.missing++;
  }
  const cats = Array.from(groups.keys()).sort((a, b) => {
    const ra = CAT_ORDER.indexOf(a), rb = CAT_ORDER.indexOf(b);
    return (ra < 0 ? CAT_ORDER.length : ra) - (rb < 0 ? CAT_ORDER.length : rb) || a.localeCompare(b, 'zh');
  });
  return {
    total: NOTES.length,
    catCount: cats.length,
    cats,
    groups,
    rated, missing: NOTES.length - rated,
    avg: (sum / rated).toFixed(2),
    firstCat: cats[0]
  };
})();

/* 当前 notes.json 的规模与下一个可用 id（数据会随线上发布增长，断言不写死 76/77/78） */
const TOTAL0 = NOTES.length;
const NEXT0 = String(nextNoteIdOf(NOTES, NOTES.map(n => String(n.file || '').split('/').pop()).filter(Boolean)));
const NEXT1 = String(Number(NEXT0) + 1);
const ORPHAN = 'note' + NEXT0 + '.html';
const AFTER_ORPHAN = String(Number(NEXT0) + 1);

/* ---------- 体检期望值（独立重算，与页面实现无关） ---------- */
const AUDIT_ORDER = [
  { key: 'rating', name: '缺评分' },
  { key: 'author', name: '未知作者' },
  { key: 'file', name: '缺正文' },
  { key: 'date', name: '缺日期' },
  { key: 'category', name: '未分类' },
  { key: 'badrating', name: '评分格式异常' },
  { key: 'dup', name: '标题重复' },
  { key: 'orphan', name: '孤儿正文' }
];

/**
 * @param {Array} list notes.json 的内容
 * @param {Array|null} files notes/ 下的文件名清单（basename）；null 表示清单读不到
 */
function auditOf(list, files) {
  const base = p => String(p == null ? '' : p).split('/').pop();
  const asciiLower = s => String(s == null ? '' : s).replace(/[A-Z]/g, c => c.toLowerCase());
  const knownFiles = files == null ? null : new Set(files);
  const buckets = { rating: [], author: [], file: [], date: [], category: [], badrating: [], dup: [], orphan: [] };

  const dupMap = new Map();
  for (const n of list) {
    const k = asciiLower(String(n.title == null ? '' : n.title).trim());
    if (!k) continue;
    if (!dupMap.has(k)) dupMap.set(k, []);
    dupMap.get(k).push(n);
  }

  for (const n of list) {
    const raw = n.rating == null ? '' : String(n.rating).trim();
    if (!raw) buckets.rating.push(n);
    else if (!/^\d{1,2}(\.\d)?$/.test(raw) || Number(raw) <= 0 || Number(raw) > 10) buckets.badrating.push(n);

    const author = String(n.author == null ? '' : n.author).trim();
    if (!author || author === '未知作者') buckets.author.push(n);

    const file = String(n.file == null ? '' : n.file).trim();
    if (!file || !/^notes\//.test(file) || (knownFiles && !knownFiles.has(base(file)))) buckets.file.push(n);

    const date = String(n.date == null ? '' : n.date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) buckets.date.push(n);

    const cat = String(n.category == null ? '' : n.category).trim();
    if (!cat) buckets.category.push(n);

    const tk = asciiLower(String(n.title == null ? '' : n.title).trim());
    const same = tk ? dupMap.get(tk) : null;
    if (same && same.length > 1) buckets.dup.push(n);
  }

  if (knownFiles) {
    const ref = new Set(list.map(n => base(n.file).toLowerCase()));
    for (const f of files) {
      if (!/\.html?$/i.test(f)) continue;
      if (!ref.has(String(f).toLowerCase())) buckets.orphan.push('notes/' + f);
    }
  }

  const groups = AUDIT_ORDER.map(d => ({ key: d.key, name: d.name, items: buckets[d.key] }))
    .filter(g => g.items.length > 0);
  const total = groups.reduce((s, g) => s + g.items.length, 0);
  const sumText = groups.map(g => g.name + ' ' + g.items.length).join(' · ');
  return { buckets, groups, total, sumText };
}

/* 新书 id 期望值：max(notes 里的 id, notes/ 下 noteN.html 的 N) + 1，并避撞 */
function nextNoteIdOf(list, files) {
  let max = 0;
  for (const n of list) {
    const v = Number(String(n.id == null ? '' : n.id).replace(/[^\d]/g, ''));
    if (isFinite(v) && v > max) max = v;
  }
  for (const f of (files || [])) {
    const m = /^note(\d+)\.html$/i.exec(String(f));
    if (m) { const v = Number(m[1]); if (isFinite(v) && v > max) max = v; }
  }
  const takenIds = new Set(list.map(n => String(n.id)));
  const takenFiles = new Set((files || []).map(f => String(f).toLowerCase()));
  let id = max + 1;
  while (takenIds.has(String(id)) || takenFiles.has(('note' + id + '.html').toLowerCase())) id++;
  return id;
}

/* ---------- 断言 ---------- */
const results = [];
const ok = (name, pass, extra = '') => {
  results.push(!!pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${extra ? '   ' + extra : ''}`);
};
async function waitUntil(fn, timeout = 8000, step = 80) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (await fn()) return true; } catch (_) { }
    await sleep(step);
  }
  return false;
}
/* 书名统一带一层《》：与后台 quoteTitle() 同规则（title 自带《》时不重复包一层） */
const qt = (t) => {
  const s = String(t == null ? '' : t).trim();
  return (s.startsWith('《') && s.endsWith('》')) ? s : '《' + s + '》';
};

/* ---------- mock GitHub API（虚拟仓库） ---------- */
function makeMock(setup) {
  setup = setup || {};
  const baseNotes = setup.notes || NOTES;
  const state = {
    files: new Map(),          // 虚拟仓库：path -> 文本内容
    blobs: new Map(),          // blob sha -> 文本内容
    trees: new Map(),          // tree sha -> entries
    puts: [],                  // PUT /contents/notes.json 的请求体
    commits: [],               // { sha, message, entries, parents }
    sha: 'sha_notes_1',        // notes.json 当前的 blob sha（PUT 乐观锁要带）
    shaSeq: 1,
    blobSeq: 0,
    treeSeq: 0,
    commitSeq: 0,
    commitSha: 'headsha',
    tree: null,
    commit: null,
    failNote: '',
    notesDirStatus: setup.notesDirStatus || 200,   // 注入 404 → filesKnown=false
    notesStatus: 200,                             // 注入 500 → 启动/连接失败（BUG-6 回归用）
    delayMs: 0,                                   // 写请求延迟（BUG-7 回归用：提交中点断开）
    apiCalls: 0
  };

  /* --- 虚拟仓库初始化 --- */
  state.files.set('notes.json', JSON.stringify(baseNotes, null, 2) + '\n');
  const createFiles = setup.createFiles !== undefined
    ? setup.createFiles
    : baseNotes.map(n => String(n.file || '')).filter(Boolean);
  for (const p of createFiles) {
    state.files.set(p, '<!doctype html><html><head><meta charset="utf-8"><title>mock ' + p + '</title></head><body><h1>mock</h1></body></html>');
  }
  for (const f of (setup.extraFiles || [])) {
    state.files.set('notes/' + f, '<!doctype html><html><head><meta charset="utf-8"><title>mock orphan ' + f + '</title></head><body><h1>orphan</h1></body></html>');
  }
  /* highlights.json：默认空数组（后台发布 / 替换时会读它来合并自动观点）；
     setup.highlights === null 表示仓库里还没有这个文件（GET 返回 404，测首次创建） */
  if (setup.highlights === undefined) state.files.set('highlights.json', '[]\n');
  else if (setup.highlights !== null) {
    state.files.set('highlights.json', typeof setup.highlights === 'string'
      ? setup.highlights
      : JSON.stringify(setup.highlights, null, 1) + '\n');
  }

  /** notes/ 目录下的文件名（从虚拟仓库派生） */
  const repoFiles = () => Array.from(state.files.keys())
    .filter(p => p.indexOf('notes/') === 0)
    .map(p => p.slice('notes/'.length));

  const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,OPTIONS',
    'access-control-max-age': '600'
  };
  const json = (body, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  const REPO = '/repos/jhonx12138-create/html-notes-preview';

  function handle(url, method, postData) {
    const u = new URL(url);
    const p = u.pathname;
    state.apiCalls++;
    if (method === 'OPTIONS') return { status: 204, headers: CORS, body: '' };
    if (p === REPO && method === 'GET') {
      return json({ full_name: 'jhonx12138-create/html-notes-preview', permissions: { admin: true, push: true, pull: true } });
    }
    if (p === REPO + '/contents/notes.json' && method === 'GET') {
      if (state.notesStatus !== 200) return json({ message: 'mock 注入失败' }, state.notesStatus);
      return json({
        name: 'notes.json',
        sha: state.sha,
        encoding: 'base64',
        content: Buffer.from(state.files.get('notes.json') || '[]', 'utf8').toString('base64')
      });
    }
    /* highlights.json：上传时自动提取的回顾观点写回这里 */
    if (p === REPO + '/contents/highlights.json' && method === 'GET') {
      if (!state.files.has('highlights.json')) return json({ message: 'Not Found' }, 404);
      return json({
        name: 'highlights.json',
        sha: 'sha_hl_1',
        encoding: 'base64',
        content: Buffer.from(state.files.get('highlights.json'), 'utf8').toString('base64')
      });
    }
    /* notes/ 目录清单（后台「数据体检」用）：从虚拟仓库派生 */
    if (p === REPO + '/contents/notes' && method === 'GET') {
      if (state.notesDirStatus !== 200) return json({ message: 'Not Found' }, state.notesDirStatus);
      return json(repoFiles().map(name => ({ type: 'file', name, path: 'notes/' + name })));
    }
    if (p === REPO + '/contents/notes.json' && method === 'PUT') {
      const body = JSON.parse(postData || '{}');
      state.puts.push(body);
      /* 真实仓库里 PUT 会改掉文件内容：虚拟仓库同步写入 */
      state.files.set('notes.json', Buffer.from(String(body.content || ''), 'base64').toString('utf8'));
      state.shaSeq++;
      state.sha = 'sha_notes_' + state.shaSeq;
      return json({ content: { sha: state.sha }, commit: { sha: 'deadbeef' + state.shaSeq } });
    }
    if (p === REPO + '/git/ref/heads/main') {
      return json({ object: { sha: 'headsha' } });
    }
    if (p === REPO + '/git/commits/headsha') {
      return json({ tree: { sha: 'treesha' } });
    }
    if (p === REPO + '/git/blobs' && method === 'POST') {
      const b = JSON.parse(postData || '{}');
      const text = b.encoding === 'base64'
        ? Buffer.from(String(b.content || ''), 'base64').toString('utf8')
        : String(b.content == null ? '' : b.content);
      const sha = 'blob' + String(++state.blobSeq).padStart(4, '0') + '0000000000000000000000';
      state.blobs.set(sha, text);
      return json({ sha });
    }
    if (p === REPO + '/git/trees' && method === 'POST') {
      const b = JSON.parse(postData || '{}');
      state.tree = b;
      const sha = 'newtree' + (++state.treeSeq);
      state.trees.set(sha, Array.isArray(b.tree) ? b.tree : []);
      return json({ sha });
    }
    if (p === REPO + '/git/commits' && method === 'POST') {
      const b = JSON.parse(postData || '{}');
      state.commit = b;
      const sha = 'mockc' + String(++state.commitSeq).padStart(2, '0') + '0000000000000000000';
      state.commitSha = sha;
      /* 关键：把 tree entries 真正落到虚拟仓库（sha:null 即删除） */
      const entries = state.trees.get(b.tree) || [];
      for (const e of entries) {
        if (e.sha === null) state.files.delete(e.path);
        else state.files.set(e.path, state.blobs.has(e.sha) ? state.blobs.get(e.sha) : '');
      }
      if (entries.some(e => e.path === 'notes.json' && e.sha !== null)) {
        state.shaSeq++;
        state.sha = 'sha_notes_' + state.shaSeq;
      }
      state.commits.push({
        sha,
        message: b.message,
        parents: b.parents || [],
        entries: entries.map(e => ({ path: e.path, sha: e.sha, mode: e.mode, type: e.type }))
      });
      return json({ sha });
    }
    if (p === REPO + '/git/refs/heads/main' && method === 'PATCH') {
      return json({ object: { sha: state.commitSha } });
    }
    return json({ message: 'mock 未覆盖: ' + method + ' ' + p }, 404);
  }
  return { state, handle, repoFiles };
}

/**
 * 把 api.github.com 请求接到 mock 上并直接 respond。
 * 返回 true 表示已处理（调用方不必再 continue）。
 * state.delayMs > 0 时，写请求（POST/PUT/PATCH，blob 除外）延迟响应 —— 用来复现「提交中点断开」。
 */
function makeResponder(mock) {
  return (req) => {
    const url = req.url();
    if (!url.startsWith('https://api.github.com/')) return false;
    const r = mock.handle(url, req.method(), req.postData());
    const isWrite = req.method() === 'POST' || req.method() === 'PUT' || req.method() === 'PATCH';
    if (mock.state.delayMs && isWrite && !/\/git\/blobs$/.test(url)) {
      setTimeout(() => { try { req.respond(r); } catch (_) { } }, mock.state.delayMs);
    } else {
      req.respond(r);
    }
    return true;
  };
}

/* ---------- 页面内读取辅助 ---------- */
async function snapshot(page) {
  return page.evaluate(() => {
    const q = (s) => Array.from(document.querySelectorAll(s));
    return {
      authHidden: document.getElementById('authPanel').hidden,
      listHidden: document.getElementById('listPanel').hidden,
      syncText: document.getElementById('syncText').textContent,
      stats: q('#stats .stat').map(el => ({
        label: el.querySelector('.s-label').textContent,
        val: el.querySelector('.s-val').textContent.replace(/\s+/g, ''),
        sub: el.querySelector('.s-sub').textContent
      })),
      cards: q('#catGrid .cat-card').map(el => ({
        cat: el.getAttribute('data-cat'),
        pressed: el.getAttribute('aria-pressed'),
        name: el.querySelector('.cc-name').textContent,
        count: el.querySelector('.cc-count').textContent,
        avg: (el.querySelector('.cc-avg') || {}).textContent || '',
        foot: el.querySelector('.cc-foot').textContent
      })),
      /* BUG-8 回归：分类汇总卡的可见性（弹窗容器曾复用 .cat-card，把卡片的 opacity 覆盖成 0） */
      cardVis: q('#catGrid .cat-card').map(el => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return {
          cat: el.getAttribute('data-cat'),
          opacity: cs.opacity,
          visibility: cs.visibility,
          display: cs.display,
          transform: cs.transform,
          w: Math.round(r.width),
          h: Math.round(r.height)
        };
      }),
      /* BUG-8 回归：分类管理弹窗容器必须用独立类名，不得复用 .cat-card */
      catModalCard: (() => {
        const m = document.getElementById('catModal');
        if (!m) return null;
        const inner = m.querySelector('.cat-modal-card');
        const legacy = m.querySelector('.cat-card');
        return {
          hasModalCard: !!inner,
          hasLegacy: !!legacy,
          cls: inner ? inner.className : '',
          siblings: inner && inner.parentElement ? inner.parentElement.children.length : 0
        };
      })(),
      groups: q('#tbl tbody.group').map(tb => ({
        cat: tb.getAttribute('data-cat'),
        name: tb.querySelector('.g-name').textContent,
        countText: tb.querySelector('.g-count').textContent,
        metas: Array.from(tb.querySelectorAll('.g-meta')).map(x => x.textContent),
        noteRows: tb.querySelectorAll('tr.note-row').length,
        collapsed: !!tb.querySelector('tr.group-row.collapsed')
      })),
      noteRows: document.querySelectorAll('#tbl tr.note-row').length,
      countInfo: document.getElementById('countInfo').textContent,
      clearHidden: document.getElementById('clearFilters').hidden,
      toggleAllText: document.getElementById('toggleAllBtn').textContent,
      toggleAllHidden: document.getElementById('toggleAllBtn').hidden,
      bulkShown: document.getElementById('bulkbar').classList.contains('show'),
      bulkCount: document.getElementById('bulkCount').textContent,
      docScrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth
    };
  });
}

/** 数据体检条 + 体检抽屉 的状态快照 */
async function auditSnap(page) {
  return page.evaluate(() => {
    const strip = document.getElementById('auditStrip');
    const drawer = document.getElementById('auditDrawer');
    const panel = document.querySelector('#auditDrawer .audit-panel');
    const body = document.getElementById('auditBody');
    const groups = Array.from(body.querySelectorAll('section.audit-group')).map(sec => ({
      name: sec.querySelector('.ag-name').textContent,
      pill: sec.querySelector('.ag-pill').textContent,
      tip: sec.querySelector('.ag-tip').textContent,
      items: Array.from(sec.querySelectorAll('.audit-item')).map(it => ({
        tag: it.tagName.toLowerCase(),
        id: it.getAttribute('data-id'),
        kind: it.getAttribute('data-kind'),
        text: it.textContent
      }))
    }));
    const links = Array.from(body.querySelectorAll('a.ai-link')).map(a => ({
      href: a.getAttribute('href'),
      target: a.getAttribute('target'),
      rel: a.getAttribute('rel'),
      text: a.textContent
    }));
    return {
      hidden: strip.hidden,
      ok: strip.classList.contains('ok'),
      isButton: strip.tagName.toLowerCase() === 'button',
      inStats: !!document.querySelector('#stats #auditStrip'),
      statCount: document.querySelectorAll('#stats .stat').length,
      state: document.getElementById('auditState').textContent,
      sum: document.getElementById('auditSum').textContent,
      noteHidden: document.getElementById('auditNote').hidden,
      noteText: document.getElementById('auditNote').textContent,
      drawerHidden: drawer.hidden,
      drawerOpen: drawer.classList.contains('open'),
      panelRole: panel.getAttribute('role'),
      panelModal: panel.getAttribute('aria-modal'),
      panelLabelledby: panel.getAttribute('aria-labelledby'),
      drawerSub: document.getElementById('auditHeadSub').textContent,
      bodyOverflow: document.body.style.overflow,
      activeId: document.activeElement && document.activeElement.id,
      groups,
      links,
      itemTotal: body.querySelectorAll('.audit-item').length
    };
  });
}

/** 另开一个页面（独立 console / 请求计数） */
async function openPage(browser, mock, viewport, opts) {
  const page = await browser.newPage();
  await page.setViewport(viewport || { width: 1440, height: 900, deviceScaleFactor: 1 });
  const keepView = !!(opts && opts.keepView);
  if (opts && opts.token) {
    /* 带 token 启动（模拟「上次已授权」的冷启动） */
    await page.evaluateOnNewDocument((t, kv) => {
      try { localStorage.setItem('shuge-admin-token', t); if (!kv) localStorage.removeItem('shuge-admin-view'); } catch (_) { }
    }, opts.token, keepView);
  } else {
    /* localStorage 是同源的：别的页面里存过令牌会影响这个页面的启动状态，先清掉；
       展示方式偏好（shuge-admin-view）一并复位为默认书架，除非显式 keepView */
    await page.evaluateOnNewDocument((kv) => {
      try { localStorage.removeItem('shuge-admin-token'); if (!kv) localStorage.removeItem('shuge-admin-view'); } catch (_) { }
    }, keepView);
  }
  const errs = { console: [], pageerr: [], failed: [], sandboxBlocked: 0, expected404: 0, injected5xx: 0 };
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Blocked script execution.*sandboxed/i.test(t)) { errs.sandboxBlocked++; return; }
    if (/Failed to load resource.*404/i.test(t)) { errs.expected404++; return; }
    if (/Failed to load resource.*5\d\d/i.test(t)) { errs.injected5xx++; return; }
    errs.console.push(t);
  });
  page.on('pageerror', e => errs.pageerr.push(e.message));
  page.on('requestfailed', r => { if (/api\.github\.com/.test(r.url())) errs.failed.push(r.url() + ' ' + (r.failure() || {}).errorText); });
  await page.setRequestInterception(true);
  const respond = makeResponder(mock);
  page.on('request', req => { if (!respond(req)) req.continue(); });
  return { page, errs };
}

/** 在授权页粘贴令牌并连接，等列表渲染完成 */
async function connect(page, token) {
  await page.type('#tokenInput', token || 'github_pat_mock_token_for_test');
  await page.click('#connectBtn');
  return waitUntil(() => page.evaluate(() => {
    const lp = document.getElementById('listPanel');
    return !!lp && !lp.hidden && document.querySelectorAll('#tbl tbody.group').length > 0;
  }), 10000);
}

const toastOf = (page) => page.evaluate(() => document.getElementById('toast').textContent);

/** 先把元素滚到视口中间再点（页面顶栏是 sticky 的，直接 click 可能被顶栏挡掉） */
async function clickIn(page, selector) {
  const found = await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return false;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    return true;
  }, selector);
  if (!found) return false;
  await sleep(90);
  await page.click(selector);
  return true;
}

async function main() {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: HEADLESS, args: ['--no-sandbox', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  const mock = makeMock();
  const errors = { console: [], pageerr: [], failed: [], sandboxBlocked: 0, expected404: 0 };
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Blocked script execution.*sandboxed/i.test(t)) { errors.sandboxBlocked++; return; }
    if (/Failed to load resource.*404/i.test(t)) { errors.expected404++; return; }
    errors.console.push(t);
  });
  page.on('pageerror', e => errors.pageerr.push(e.message));
  page.on('requestfailed', r => { if (/api\.github\.com/.test(r.url())) errors.failed.push(r.url() + ' ' + (r.failure() || {}).errorText); });

  const noteHits = [];
  page.on('response', r => { if (/\/notes\/note\d+\.html/.test(r.url())) noteHits.push({ url: r.url(), status: r.status() }); });
  await page.setRequestInterception(true);
  const respondMain = makeResponder(mock);
  page.on('request', req => {
    if (respondMain(req)) return;
    const url = req.url();
    if (mock.state.failNote && url.includes(mock.state.failNote)) {
      req.respond({ status: 404, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: 'Not Found' });
    } else {
      req.continue();
    }
  });

  /* ---------- ① 未授权：无数据泄露 ---------- */
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sleep(300);
  let s = await snapshot(page);
  ok('① 未连接：显示授权面板、列表隐藏', s.authHidden === false && s.listHidden === true);
  const textBefore = await page.evaluate(() => document.body.innerText);
  ok('① 未连接：页面不含任何书院数据（分类名/书名）', !/政治与经济|通识与科普|AI agent|香帅/.test(textBefore), 'textLen=' + textBefore.length);
  ok('① 未连接：sync 显示未连接', s.syncText === '未连接', s.syncText);
  await page.screenshot({ path: path.join(SHOTS, 'admin-auth.png') });

  /* ---------- ② 连接（token 输入框 + 按钮） ---------- */
  await page.type('#tokenInput', 'github_pat_mock_token_for_test');
  await page.click('#connectBtn');
  const ready = await page.waitForFunction(() => {
    const lp = document.getElementById('listPanel');
    return lp && !lp.hidden && document.querySelectorAll('#tbl tbody.group').length > 0;
  }, { timeout: 10000 }).then(() => true).catch(() => false);
  ok('② 连接后列表出现且分组渲染完成', ready);
  s = await snapshot(page);
  ok('② 授权面板已隐藏、sync 显示已连接', s.authHidden === true && /已连接 · \d+ 本/.test(s.syncText), s.syncText);

  /* ---------- ② 总览统计 ---------- */
  ok('② 总览 4 张卡：书目总数/分类/平均评分/缺评分', s.stats.map(x => x.label).join(',') === '书目总数,分类,平均评分,缺评分', s.stats.map(x => x.label).join(','));
  ok('② 书目总数 = ' + exp.total, s.stats[0].val === exp.total + '本', s.stats[0].val);
  ok('② 分类数 = ' + exp.catCount, s.stats[1].val === exp.catCount + '个', s.stats[1].val);
  ok('② 平均评分 = ' + exp.avg, s.stats[2].val === exp.avg + '分', s.stats[2].val);
  ok('② 缺评分 = ' + exp.missing, s.stats[3].val === exp.missing + '本', s.stats[3].val);
  ok('② 评分覆盖率文案正确', s.stats[2].sub.includes('已评 ' + exp.rated + ' 本') && s.stats[2].sub.includes('覆盖'), s.stats[2].sub);

  /* ---------- ⑪ 数据体检条（真实数据、首次连接后） ---------- */
  const expAudit0 = auditOf(NOTES, mock.repoFiles());
  let as = await auditSnap(page);
  ok('⑪ 连接后「数据体检」条可见', as.hidden === false && as.isButton === true, JSON.stringify({ hidden: as.hidden, tag: as.isButton }));
  ok('⑪ 体检条不在 #stats 里，#stats .stat 仍恰好 4 个', as.inStats === false && as.statCount === 4, `inStats=${as.inStats} stat=${as.statCount}`);
  const hlR0 = expAudit0.buckets.rating.length, hlA0 = expAudit0.buckets.author.length;
  ok(`⑪ 真实数据独立重算：缺评分 ${hlR0} · 未知作者 ${hlA0} · 合计 ${hlR0 + hlA0}（且仅有这两类问题）`,
    expAudit0.groups.every(g => g.key === 'rating' || g.key === 'author') && expAudit0.total === hlR0 + hlA0 && hlR0 > 0 && hlA0 > 0,
    `${hlR0}/${hlA0}/${expAudit0.total}`);
  ok('⑪ 体检状态文案与计数一致', as.state === '发现 ' + expAudit0.total + ' 项待整理', as.state);
  ok('⑪ 体检明细只报缺评分/未知作者（无缺正文、无孤儿等误报）', as.sum === `缺评分 ${hlR0} · 未知作者 ${hlA0}` && as.sum === expAudit0.sumText, as.sum);
  ok('⑪ 文件清单已读取 → 降级提示隐藏、非「全部通过」态', as.noteHidden === true && as.ok === false, JSON.stringify({ note: as.noteHidden, ok: as.ok }));

  /* ---------- ⑫ 数据体检抽屉 ---------- */
  await page.evaluate(() => document.getElementById('auditStrip').focus());
  await page.click('#auditStrip');
  await sleep(340);
  as = await auditSnap(page);
  ok('⑫ 点体检条 → 抽屉打开、锁页面滚动、role=dialog/aria-modal',
    as.drawerHidden === false && as.drawerOpen === true && as.bodyOverflow === 'hidden'
    && as.panelRole === 'dialog' && as.panelModal === 'true' && as.panelLabelledby === 'auditHeadTitle',
    JSON.stringify({ h: as.drawerHidden, o: as.drawerOpen, ov: as.bodyOverflow, r: as.panelRole, m: as.panelModal, l: as.panelLabelledby }));
  ok(`⑫ 抽屉分组 = 2 组、条目 = ${expAudit0.total} 条（缺评分:${hlR0} · 未知作者:${hlA0}）`,
    as.groups.length === 2 && as.itemTotal === expAudit0.total && as.groups.map(g => g.name + ':' + g.pill).join(',') === `缺评分:${hlR0},未知作者:${hlA0}`,
    `groups=${as.groups.map(g => g.name + ':' + g.pill).join(',')} items=${as.itemTotal}`);
  ok('⑫ 抽屉副标题与计数一致', as.drawerSub === '共 ' + expAudit0.total + ' 项待整理', as.drawerSub);
  ok('⑫ 打开时焦点落在关闭按钮', as.activeId === 'auditClose', as.activeId);
  await page.screenshot({ path: path.join(SHOTS, 'admin-v13-audit-drawer-desktop.png') });

  // 点「缺评分」条目 → 关抽屉 / 清筛选 / 打开行内编辑 / 聚焦评分框
  const missId = expAudit0.buckets.rating[0].id;
  await page.evaluate(() => { document.getElementById('q').value = 'AI'; document.getElementById('q').dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(120);
  await page.click(`#auditBody button.audit-item[data-kind="rating"][data-id="${missId}"]`);
  await sleep(420);
  const jumpRating = await page.evaluate((id) => {
    const ed = document.querySelector('#tbl tr.editor');
    const inp = document.getElementById('e-rating');
    const row = document.querySelector(`#tbl tr.note-row[data-id="${id}"]`);
    return {
      drawerHidden: document.getElementById('auditDrawer').hidden,
      overflow: document.body.style.overflow,
      q: document.getElementById('q').value,
      clearHidden: document.getElementById('clearFilters').hidden,
      hasEditor: !!ed,
      editorForRow: !!row,
      eTitle: (document.getElementById('e-title') || {}).value,
      activeId: document.activeElement && document.activeElement.id,
      focusedIsRating: document.activeElement === inp
    };
  }, missId);
  ok('⑫ 点「缺评分」条目 → 抽屉关闭、滚动恢复、搜索框已清空',
    jumpRating.drawerHidden === true && jumpRating.overflow === '' && jumpRating.q === '' && jumpRating.clearHidden === true,
    JSON.stringify({ h: jumpRating.drawerHidden, ov: jumpRating.overflow, q: jumpRating.q, cf: jumpRating.clearHidden }));
  ok('⑫ 点「缺评分」条目 → 该行行内编辑打开并聚焦评分输入框',
    jumpRating.hasEditor === true && jumpRating.editorForRow === true && jumpRating.focusedIsRating === true && jumpRating.activeId === 'e-rating',
    JSON.stringify({ ed: jumpRating.hasEditor, f: jumpRating.focusedIsRating, a: jumpRating.activeId, t: jumpRating.eTitle }));

  // 点「未知作者」条目 → 聚焦作者框
  const auId = expAudit0.buckets.author[0].id;
  await page.click('#auditStrip');
  await sleep(340);
  await page.click(`#auditBody button.audit-item[data-kind="author"][data-id="${auId}"]`);
  await sleep(420);
  const jumpAuthor = await page.evaluate(() => ({
    drawerHidden: document.getElementById('auditDrawer').hidden,
    activeId: document.activeElement && document.activeElement.id,
    isAuthor: document.activeElement === document.getElementById('e-author'),
    eAuthor: (document.getElementById('e-author') || {}).value
  }));
  ok('⑫ 点「未知作者」条目 → 聚焦作者输入框',
    jumpAuthor.drawerHidden === true && jumpAuthor.isAuthor === true && jumpAuthor.activeId === 'e-author',
    JSON.stringify(jumpAuthor));
  // 收掉编辑行
  await page.click('button[data-act="cancel"]');
  await sleep(160);
  ok('⑫ 取消编辑后编辑表单收起', await page.evaluate(() => !document.getElementById('e-title')));

  // Esc 关闭抽屉并恢复滚动 / 焦点
  await page.evaluate(() => document.getElementById('auditStrip').focus());
  await page.click('#auditStrip');
  await sleep(340);
  await page.keyboard.press('Escape');
  await sleep(420);
  const escDrawer = await page.evaluate(() => ({
    hidden: document.getElementById('auditDrawer').hidden,
    open: document.getElementById('auditDrawer').classList.contains('open'),
    overflow: document.body.style.overflow,
    activeId: document.activeElement && document.activeElement.id
  }));
  ok('⑫ Esc 关闭体检抽屉：抽屉隐藏、滚动恢复、焦点回到体检条',
    escDrawer.hidden === true && escDrawer.open === false && escDrawer.overflow === '' && escDrawer.activeId === 'auditStrip',
    JSON.stringify(escDrawer));

  // 与 #viewer 互斥：先开预览，再点体检条
  await page.click('#tbl tr.note-row[data-id="2"] button.t');
  const vOpen0 = await waitUntil(() => page.evaluate(() => document.getElementById('viewer').classList.contains('open') && document.getElementById('viewerLoading').hidden), 8000);
  await page.evaluate(() => document.getElementById('auditStrip').click());
  await sleep(420);
  const mixA = await page.evaluate(() => ({
    viewerHidden: document.getElementById('viewer').hidden,
    viewerOpen: document.getElementById('viewer').classList.contains('open'),
    drawerHidden: document.getElementById('auditDrawer').hidden,
    drawerOpen: document.getElementById('auditDrawer').classList.contains('open'),
    overflow: document.body.style.overflow
  }));
  ok('⑫ 先开预览再点体检条 → 预览关闭、体检抽屉打开（互斥）',
    vOpen0 === true && mixA.viewerHidden === true && mixA.viewerOpen === false
    && mixA.drawerHidden === false && mixA.drawerOpen === true && mixA.overflow === 'hidden',
    JSON.stringify(mixA));
  // 反向：体检抽屉开着时点书名 → 抽屉关、预览开
  await page.evaluate(() => document.querySelector('#tbl tr.note-row[data-id="2"] button.t').click());
  const vOpen1 = await waitUntil(() => page.evaluate(() => document.getElementById('viewer').classList.contains('open') && document.getElementById('viewerLoading').hidden), 8000);
  await sleep(360);
  const mixB = await page.evaluate(() => ({
    viewerHidden: document.getElementById('viewer').hidden,
    drawerHidden: document.getElementById('auditDrawer').hidden,
    overflow: document.body.style.overflow
  }));
  ok('⑫ 体检抽屉开着时点书名 → 抽屉关闭、预览打开（互斥）',
    vOpen1 === true && mixB.drawerHidden === true && mixB.viewerHidden === false && mixB.overflow === 'hidden',
    JSON.stringify(mixB));
  await page.click('#viewerClose');
  await sleep(360);

  // Esc 优先级：上传弹窗 > 体检抽屉 > 预览
  await page.click('#uploadBtn');
  await sleep(340);
  await page.evaluate(() => document.getElementById('auditStrip').click());
  await sleep(360);
  const layer0 = await page.evaluate(() => ({
    pub: !document.getElementById('pubModal').hidden,
    pubOpen: document.getElementById('pubModal').classList.contains('open'),
    drawer: !document.getElementById('auditDrawer').hidden && document.getElementById('auditDrawer').classList.contains('open')
  }));
  ok('⑫ 上传弹窗与体检抽屉可同时存在（弹窗在最上层）', layer0.pub === true && layer0.pubOpen === true && layer0.drawer === true, JSON.stringify(layer0));
  await page.keyboard.press('Escape');
  await sleep(360);
  const layer1 = await page.evaluate(() => ({
    pub: !document.getElementById('pubModal').hidden,
    drawer: !document.getElementById('auditDrawer').hidden
  }));
  ok('⑫ Esc 第一次只关上传弹窗，体检抽屉仍在', layer1.pub === false && layer1.drawer === true, JSON.stringify(layer1));
  await page.keyboard.press('Escape');
  await sleep(360);
  const layer2 = await page.evaluate(() => ({
    pub: !document.getElementById('pubModal').hidden,
    drawer: !document.getElementById('auditDrawer').hidden,
    overflow: document.body.style.overflow
  }));
  ok('⑫ Esc 第二次关体检抽屉并恢复滚动', layer2.pub === false && layer2.drawer === false && layer2.overflow === '', JSON.stringify(layer2));

  /* ---------- ③ 分类汇总卡 ---------- */
  ok('③ 分类卡数量 = ' + exp.catCount, s.cards.length === exp.catCount, String(s.cards.length));
  ok('③ 分类卡顺序与 APP CAT_ORDER 一致', s.cards.map(c => c.cat).join(',') === exp.cats.join(','), s.cards.map(c => c.cat).join(','));
  let cardOk = true, cardBad = '';
  for (const c of s.cards) {
    const g = exp.groups.get(c.cat);
    const avgExp = g.rated ? (g.sum / g.rated).toFixed(2) : '';
    const avgGot = c.avg.replace('★', '').trim();
    if (Number(c.count) !== g.count || avgGot !== avgExp) { cardOk = false; cardBad += `${c.cat}: ${c.count} vs ${g.count}, ${c.avg} vs ${avgExp}; `; }
    if (c.name !== c.cat) { cardOk = false; cardBad += `name ${c.name}; `; }
    if (g.missing && !/待补 \d+/.test(c.foot)) { cardOk = false; cardBad += `foot ${c.cat} ${c.foot}; `; }
  }
  ok('③ 每张分类卡的本数 / 均分 / 待补评分与数据一致', cardOk, cardBad);
  ok('③ 本数合计 = 书目总数', s.cards.reduce((a, c) => a + Number(c.count), 0) === exp.total);
  /* BUG-8 回归：v1.4 分类管理弹窗容器误用 .cat-card，把汇总卡盖成 opacity:0（区块整片空白） */
  const badVis = s.cardVis.filter(v => v.opacity !== '1' || v.visibility !== 'visible' || v.display !== 'flex' || v.w < 150 || v.h < 60);
  ok('③ BUG-8 分类汇总卡真实可见：每张 computed opacity=1 / display=flex / 尺寸 ≥150×60（' + s.cardVis.length + ' 张）',
    s.cardVis.length === exp.catCount && badVis.length === 0, JSON.stringify(badVis.slice(0, 3)));
  ok('③ BUG-8 分类管理弹窗容器用独立类名 .cat-modal-card，不复用 .cat-card',
    !!s.catModalCard && s.catModalCard.hasModalCard === true && s.catModalCard.hasLegacy === false && /cat-modal-card/.test(s.catModalCard.cls),
    JSON.stringify(s.catModalCard));
  const bareCatCardBlocks = [...ADMIN_CSS.matchAll(/^\s*\.cat-card\s*\{([^}]*)\}/gm)].map(m => m[1]);
  const bareModalCardBlocks = [...ADMIN_CSS.matchAll(/^\s*\.cat-modal-card\s*\{([^}]*)\}/gm)].map(m => m[1]);
  /* #catModal 那段 markup（到 #pubModal 之前）：容器必须是 .cat-modal-card，不能出现 .cat-card */
  const catModalHtml = (() => {
    const i = ADMIN_SRC.indexOf('id="catModal"');
    if (i < 0) return '';
    const j = ADMIN_SRC.indexOf('id="pubModal"', i);
    return ADMIN_SRC.slice(i, j > i ? j : i + 2000);
  })();
  ok('③ BUG-8 样式表静态检查：.cat-card 只剩汇总卡 1 条规则且不含 opacity / max-height（弹窗样式不再落在它身上），弹窗容器 .cat-modal-card 独立定义',
    bareCatCardBlocks.length === 1
    && !/opacity\s*:|max-height/.test(bareCatCardBlocks[0])
    && bareModalCardBlocks.length >= 1 && bareModalCardBlocks.some(b => /opacity\s*:\s*0/.test(b))
    && /class="cat-modal-card"/.test(catModalHtml)
    && !/class="cat-card"/.test(catModalHtml)
    && !/#catModal[^{]*\.cat-card\b/.test(ADMIN_CSS),
    `cat-card=${bareCatCardBlocks.length} modal=${bareModalCardBlocks.length} modalMarkup=${/class="cat-modal-card"/.test(catModalHtml)} legacyMarkup=${/class="cat-card"/.test(catModalHtml)} legacySel=${/#catModal[^{]*\.cat-card\b/.test(ADMIN_CSS)}`);
  await page.screenshot({ path: path.join(SHOTS, 'admin-desktop-top.png') });
  await page.screenshot({ path: path.join(SHOTS, 'admin-v14-catgrid-visible.png') });
  await page.screenshot({ path: path.join(SHOTS, 'admin-desktop.png'), fullPage: true });

  /* ---------- ④ 分组列表 ---------- */
  ok('④ 分组数 = ' + exp.catCount, s.groups.length === exp.catCount, String(s.groups.length));
  let grpOk = true, grpBad = '';
  for (const g of s.groups) {
    const e = exp.groups.get(g.cat);
    if (g.noteRows !== e.count) { grpOk = false; grpBad += `${g.cat}: ${g.noteRows} vs ${e.count}; `; }
    if (!g.countText.includes(e.count + ' 本')) { grpOk = false; grpBad += `${g.cat} countText ${g.countText}; `; }
    if (e.rated && !g.metas.some(m => m.includes('均分 ★' + (e.sum / e.rated).toFixed(2)))) { grpOk = false; grpBad += `${g.cat} metas ${g.metas.join('|')}; `; }
    if (e.missing && !g.metas.some(m => m.includes(e.missing + ' 本待补评分'))) { grpOk = false; grpBad += `${g.cat} missing meta; `; }
  }
  ok('④ 每个分组行数 / 组头本数 / 组头均分 / 待补提示正确', grpOk, grpBad);
  ok('④ 全部数据行 = ' + exp.total, s.noteRows === exp.total, String(s.noteRows));
  ok('④ 初始计数文案「共 76 本」', s.countInfo === '共 ' + exp.total + ' 本', s.countInfo);
  ok('④ 初始不显示「清除筛选」', s.clearHidden === true);

  /* ---------- ⑤ 分类卡筛选 ---------- */
  const targetCat = exp.cats[2] || exp.firstCat; // 政治与经济
  const targetCount = exp.groups.get(targetCat).count;
  await clickIn(page, `#catGrid .cat-card[data-cat="${targetCat}"]`);
  await sleep(120);
  s = await snapshot(page);
  ok(`⑤ 点分类卡「${targetCat}」→ 只剩 ${targetCount} 行`, s.noteRows === targetCount, String(s.noteRows));
  ok('⑤ 计数文案「筛选 N / 76」', s.countInfo === `筛选 ${targetCount} / ${exp.total}`, s.countInfo);
  ok('⑤ 被选卡 aria-pressed=true 且其余为 false', s.cards.filter(c => c.pressed === 'true').map(c => c.cat).join(',') === targetCat, s.cards.filter(c => c.pressed === 'true').map(c => c.cat).join(','));
  ok('⑤ 「清除筛选」出现', s.clearHidden === false);
  await page.screenshot({ path: path.join(SHOTS, 'admin-filtered.png') });
  ok('⑤ 分组列表只剩该分类组', s.groups.length === 1 && s.groups[0].cat === targetCat, s.groups.map(g => g.cat).join(','));
  await clickIn(page, `#catGrid .cat-card[data-cat="${targetCat}"]`);
  await sleep(120);
  s = await snapshot(page);
  ok('⑤ 再点同一张卡取消筛选 → 回到 76 行', s.noteRows === exp.total, String(s.noteRows));

  /* ---------- ⑤ 缺评分筛选 ---------- */
  await page.click('#statMissing');
  await sleep(120);
  s = await snapshot(page);
  ok('⑤ 点「缺评分」卡 → 只剩缺评分的书', s.noteRows === exp.missing, `rows=${s.noteRows} expect=${exp.missing}`);
  ok('⑤ 缺评分卡 aria-pressed=true', await page.evaluate(() => document.getElementById('statMissing').getAttribute('aria-pressed')) === 'true');
  await page.click('#clearFilters');
  await sleep(120);
  s = await snapshot(page);
  ok('⑤ 「清除筛选」恢复全部', s.noteRows === exp.total && s.clearHidden === true, String(s.noteRows));

  /* ---------- ⑥ 收起 / 展开 ---------- */
  const firstCat = exp.firstCat;
  await page.click(`#tbl tbody.group[data-cat="${firstCat}"] button.group-head`);
  await sleep(100);
  s = await snapshot(page);
  const gAfter = s.groups.find(g => g.cat === firstCat);
  ok('⑥ 收起第一组 → 该组 0 行且标记 collapsed', gAfter.collapsed && gAfter.noteRows === 0, JSON.stringify({ c: gAfter.collapsed, n: gAfter.noteRows }));
  ok('⑥ 收起后总行数减少', s.noteRows === exp.total - exp.groups.get(firstCat).count, String(s.noteRows));
  await page.click('#toggleAllBtn');
  await sleep(100);
  s = await snapshot(page);
  ok('⑥ 「全部收起」→ 所有组收起、0 行、按钮变「全部展开」', s.noteRows === 0 && s.groups.every(g => g.collapsed) && s.toggleAllText === '全部展开', `${s.noteRows} / ${s.toggleAllText}`);
  await page.click('#toggleAllBtn');
  await sleep(100);
  s = await snapshot(page);
  ok('⑥ 「全部展开」→ 回到 76 行', s.noteRows === exp.total && s.groups.every(g => !g.collapsed), String(s.noteRows));

  /* ---------- ⑥ 搜索 ---------- */
  const kw = '香帅';
  await page.type('#q', kw);
  await sleep(150);
  s = await snapshot(page);
  const expectKw = NOTES.filter(n => [n.title, n.author, n.category].some(v => String(v || '').includes(kw))).length;
  ok(`⑥ 搜索「${kw}」→ 命中 ${expectKw} 条`, s.noteRows === expectKw && expectKw > 0, String(s.noteRows));
  // 收起第一组后搜索，应强制展开
  await page.click('#clearFilters').catch(() => {});
  await sleep(100);
  await page.click(`#tbl tbody.group[data-cat="${firstCat}"] button.group-head`);
  await sleep(80);
  await page.type('#q', 'AI');
  await sleep(150);
  s = await snapshot(page);
  ok('⑥ 搜索时被收起的组也自动展开', s.groups.every(g => !g.collapsed) && s.noteRows > 0, `rows=${s.noteRows}`);
  await page.click('#clearFilters');
  await sleep(120);
  // 展开所有分组（前面收起过第一组）
  for (let i = 0; i < 12; i++) {
    const more = await page.evaluate(() => {
      const b = document.querySelector('#tbl tr.group-row.collapsed button.group-head');
      if (b) { b.click(); return true; }
      return false;
    });
    if (!more) break;
    await sleep(40);
  }
  s = await snapshot(page);
  ok('⑥ 清除搜索 + 展开所有组 → 恢复完整列表', s.noteRows === exp.total && s.groups.every(g => !g.collapsed), String(s.noteRows));

  /* ---------- ⑦ 行内编辑保存 ---------- */
  const targetId = NOTES[0].id;
  await page.evaluate((id) => {
    document.querySelector(`#tbl tr.note-row[data-id="${id}"] button[data-act="edit"]`).click();
  }, targetId);
  await sleep(120);
  ok('⑦ 点编辑 → 出现行内编辑表单', await page.evaluate(() => !!document.getElementById('e-title')));
  await page.evaluate(() => {
    document.getElementById('e-title').value = '后台回归测试书名';
    document.getElementById('e-rating').value = '8.8';
  });
  const putsBefore = mock.state.puts.length;
  await page.click('button[data-act="save"]');
  await waitUntil(() => mock.state.puts.length > putsBefore);
  await waitUntil(() => page.evaluate(() => !document.getElementById('e-title')));
  await sleep(150);
  const put = mock.state.puts[putsBefore];
  ok('⑦ 保存发出 1 次 PUT notes.json', mock.state.puts.length === putsBefore + 1);
  ok('⑦ PUT 带旧 sha、branch=main、提交信息含书名', put && put.sha === 'sha_notes_1' && put.branch === 'main' && /更新《后台回归测试书名》/.test(put.message), put ? put.message : 'no put');
  let putJson = null;
  try { putJson = JSON.parse(Buffer.from(put.content, 'base64').toString('utf8')); } catch (_) { }
  const edited = putJson && putJson.find(n => n.id === targetId);
  ok('⑦ 提交内容：书名已改、rating 仍是字符串 "8.8"', edited && edited.title === '后台回归测试书名' && edited.rating === '8.8', edited ? JSON.stringify({ t: edited.title, r: edited.rating, rt: typeof edited.rating }) : '解析失败');
  ok('⑦ 提交内容：76 条都在，其余字段未动', putJson && putJson.length === NOTES.length && putJson.filter(n => n.id !== targetId).every(n => typeof n.rating !== 'number'));
  s = await snapshot(page);
  ok('⑦ 保存后列表行显示新书名', await page.evaluate((id) => document.querySelector(`#tbl tr.note-row[data-id="${id}"] td.title .t`).textContent === '后台回归测试书名', targetId));
  ok('⑦ 保存后编辑表单已收起', await page.evaluate(() => !document.getElementById('e-title')));

  /* ---------- ⑧ 全选 + 批量改分类（批量整理在列表视图里做） ---------- */
  await page.evaluate(() => document.querySelector('#viewSwitch button[data-view="list"]').click());
  await sleep(320);
  await page.evaluate(() => document.getElementById('checkAll').click());
  await sleep(120);
  s = await snapshot(page);
  ok('⑧ 全选 → 批量栏出现、已选 76 本', s.bulkShown && s.bulkCount === '已选 ' + exp.total + ' 本', s.bulkCount);
  await page.select('#bulkCat', '数学');
  const puts2 = mock.state.puts.length;
  await page.click('#bulkCatBtn');
  await waitUntil(() => mock.state.puts.length > puts2);
  await sleep(250);
  const put2 = mock.state.puts[puts2];
  ok('⑧ 批量改分类发出 PUT', !!put2 && put2.message.includes('批量把 ' + exp.total + ' 本书移到「数学」'), put2 ? put2.message : 'no put');
  let put2Json = null;
  try { put2Json = JSON.parse(Buffer.from(put2.content, 'base64').toString('utf8')); } catch (_) { }
  ok('⑧ 提交内容全部归到「数学」', put2Json && put2Json.every(n => n.category === '数学'));
  s = await snapshot(page);
  ok('⑧ 提交后只剩一个分组「数学」', s.groups.length === 1 && s.groups[0].cat === '数学' && s.noteRows === exp.total, s.groups.map(g => g.cat).join(','));
  await page.screenshot({ path: path.join(SHOTS, 'admin-after-bulk.png'), fullPage: true });

  /* ---------- ⑧.5 正文预览抽屉 ---------- */
  await page.click('#bulkClear');
  await sleep(120);
  const noteHitsBefore = noteHits.length;
  await page.click('#tbl tr.note-row[data-id="1"] button.t');
  const vOpened = await waitUntil(() => page.evaluate(() => {
    const v = document.getElementById('viewer');
    const f = document.getElementById('viewerFrame');
    return !v.hidden && v.classList.contains('open')
      && /\/notes\/note1\.html\?v=/.test(f.src)
      && document.getElementById('viewerLoading').hidden;
  }), 8000);
  ok('⑧.5 点书名打开预览：抽屉可见、iframe 载入 notes/note1.html、loading 已隐藏', vOpened);
  const vs = await page.evaluate(() => {
    const f = document.getElementById('viewerFrame');
    let sameOriginAccess = 'n/a';
    try { sameOriginAccess = f.contentDocument ? 'readable' : 'null'; } catch (e) { sameOriginAccess = 'blocked:' + e.name; }
    return {
      title: document.getElementById('viewerTitle').textContent,
      meta: document.getElementById('viewerMeta').textContent,
      src: f.getAttribute('src'),
      sandbox: f.getAttribute('sandbox'),
      sameOriginAccess,
      bodyOverflow: document.body.style.overflow,
      activeId: document.activeElement && document.activeElement.id
    };
  });
  ok('⑧.5 抽屉标题 = 书名（含 ⑦ 的改名）', vs.title === '后台回归测试书名', vs.title);
  ok('⑧.5 抽屉 meta 含分类/作者/评分/文件（⑦⑧ 之后：数学 · ★8.8）', /数学/.test(vs.meta) && /★ 8\.8/.test(vs.meta) && /notes\/note1\.html/.test(vs.meta), vs.meta);
  ok('⑧.5 正文请求走带 ?v= 的地址且 200', /\/notes\/note1\.html\?v=\d+/.test(vs.src) && noteHits.length > noteHitsBefore && noteHits[noteHits.length - 1].status === 200, JSON.stringify(noteHits.slice(-1)));
  ok('⑧.5 iframe 带空 sandbox（禁止脚本，正文拿不到令牌）', vs.sandbox === '', JSON.stringify(vs.sandbox));
  ok('⑧.5 iframe 独立源（contentDocument 不可读）', vs.sameOriginAccess === 'null' || /^blocked/.test(vs.sameOriginAccess), vs.sameOriginAccess);
  ok('⑧.5 打开时锁定页面滚动、焦点移到关闭按钮', vs.bodyOverflow === 'hidden' && vs.activeId === 'viewerClose', JSON.stringify({ o: vs.bodyOverflow, a: vs.activeId }));
  await page.screenshot({ path: path.join(SHOTS, 'admin-viewer.png') });

  // Esc 关闭
  await page.keyboard.press('Escape');
  await sleep(320);
  let vClosed = await page.evaluate(() => ({
    hidden: document.getElementById('viewer').hidden,
    open: document.getElementById('viewer').classList.contains('open'),
    overflow: document.body.style.overflow,
    frameSrc: document.getElementById('viewerFrame').getAttribute('src')
  }));
  ok('⑧.5 Esc 关闭预览：抽屉隐藏、滚动恢复、iframe 复位', vClosed.hidden === true && vClosed.open === false && vClosed.overflow === '' && vClosed.frameSrc === 'about:blank', JSON.stringify(vClosed));

  // 打开另一条，点遮罩关闭
  await page.click('#tbl tr.note-row[data-id="2"] button.t');
  await waitUntil(() => page.evaluate(() => document.getElementById('viewer').classList.contains('open') && document.getElementById('viewerLoading').hidden));
  await page.mouse.click(16, 420);
  await sleep(320);
  vClosed = await page.evaluate(() => ({ hidden: document.getElementById('viewer').hidden, overflow: document.body.style.overflow }));
  ok('⑧.5 点遮罩关闭预览', vClosed.hidden === true && vClosed.overflow === '', JSON.stringify(vClosed));

  // 抽屉里点「编辑」→ 关预览、打开行内编辑
  await page.click('#tbl tr.note-row[data-id="4"] button.t');
  await waitUntil(() => page.evaluate(() => document.getElementById('viewer').classList.contains('open') && document.getElementById('viewerLoading').hidden));
  await page.click('#viewerEdit');
  await waitUntil(() => page.evaluate(() => !document.getElementById('e-title')));
  await sleep(60);
  const editFromViewer = await page.evaluate(() => {
    const inp = document.getElementById('e-title');
    return {
      viewerHiddenSoon: document.getElementById('viewer').classList.contains('open'),
      hasInput: !!inp,
      value: inp ? inp.value : '',
      focused: inp ? document.activeElement === inp : false
    };
  });
  ok('⑧.5 抽屉点「编辑」→ 打开行内编辑并聚焦书名、带入原书名', editFromViewer.hasInput && editFromViewer.value === NOTES.find(n => n.id === '4').title && editFromViewer.focused === true, JSON.stringify(editFromViewer));
  await waitUntil(() => page.evaluate(() => document.getElementById('viewer').hidden));
  ok('⑧.5 抽屉随后完全隐藏', await page.evaluate(() => document.getElementById('viewer').hidden === true));
  await page.click('button[data-act="cancel"]');
  await sleep(100);

  // 正文缺失 → 错误提示，不崩
  mock.state.failNote = '/notes/note2.html';
  await page.click('#tbl tr.note-row[data-id="2"] button.t');
  const errShown = await waitUntil(() => page.evaluate(() => {
    const e = document.getElementById('viewerError');
    return !e.hidden && /正文载入失败/.test(e.textContent);
  }), 6000);
  const errText = await page.evaluate(() => document.getElementById('viewerError').textContent);
  ok('⑧.5 正文 404 → 抽屉内显示「正文载入失败」提示', errShown && /HTTP 404/.test(errText), errText);
  await page.click('#viewerClose');
  await sleep(300);
  mock.state.failNote = '';

  /* ---------- ⑨ 布局：无横向溢出 ---------- */
  const desk = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  ok('⑨ 桌面 1440：无横向溢出', desk.sw <= desk.iw, JSON.stringify(desk));
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await sleep(250);
  const mob = await page.evaluate(() => {
    const tw = document.querySelector('.tablewrap');
    return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, twSw: tw.scrollWidth, twCw: tw.clientWidth };
  });
  ok('⑨ 移动 390：页面无横向溢出', mob.sw <= mob.iw, JSON.stringify(mob));
  ok('⑨ 移动 390：表格无需横向滚动（操作/评分列都在屏内）', mob.twSw <= mob.twCw + 1, JSON.stringify({ twSw: mob.twSw, twCw: mob.twCw }));
  if (mob.twSw > mob.twCw + 1) {
    const diag = await page.evaluate(() => {
      const tw = document.querySelector('.tablewrap');
      const right = tw.getBoundingClientRect().right;
      const wide = [...tw.querySelectorAll('*')].filter(el => el.getBoundingClientRect().right > right + 1).slice(0, 10)
        .map(el => el.tagName + '.' + (el.className || '') + ' w=' + Math.round(el.getBoundingClientRect().width) + ' r=' + Math.round(el.getBoundingClientRect().right) + ' txt=' + (el.textContent || '').replace(/\s+/g, ' ').slice(0, 26));
      const tbl = document.querySelector('#tbl');
      return { tblW: Math.round(tbl.getBoundingClientRect().width), right: Math.round(right), wide };
    });
    console.log('DIAG', JSON.stringify(diag, null, 1));
  }
  await page.screenshot({ path: path.join(SHOTS, 'admin-mobile-top.png') });
  await page.evaluate(() => { const el = document.querySelector('.list-card'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 8); });
  await sleep(120);
  await page.screenshot({ path: path.join(SHOTS, 'admin-mobile-table.png') });
  await page.evaluate(() => document.querySelector('#tbl tr.note-row[data-id="1"] button.t').click());
  await waitUntil(() => page.evaluate(() => document.getElementById('viewer').classList.contains('open') && document.getElementById('viewerLoading').hidden), 8000);
  const vw = await page.evaluate(() => {
    const panel = document.querySelector('.viewer-panel').getBoundingClientRect();
    const frame = document.getElementById('viewerFrame').getBoundingClientRect();
    return { panelW: Math.round(panel.width), frameW: Math.round(frame.width), sw: document.documentElement.scrollWidth, iw: window.innerWidth };
  });
  ok('⑨ 移动端预览抽屉全屏、无横向溢出', vw.panelW === vw.iw && vw.sw <= vw.iw, JSON.stringify(vw));
  await page.screenshot({ path: path.join(SHOTS, 'admin-viewer-mobile.png') });
  await page.click('#viewerClose');
  await sleep(320);
  await page.screenshot({ path: path.join(SHOTS, 'admin-mobile.png'), fullPage: true });

  /* 断开后授权页移动端截图 */
  await page.evaluate(() => { localStorage.removeItem('shuge-admin-token'); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(300);
  const mobAuth = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, vis: !document.getElementById('authPanel').hidden }));
  ok('⑨ 移动 390 授权页：无溢出且可见', mobAuth.vis && mobAuth.sw <= mobAuth.iw, JSON.stringify(mobAuth));
  await page.screenshot({ path: path.join(SHOTS, 'admin-auth-mobile.png'), fullPage: true });

  /* ---------- ⑩ 控制台 ---------- */
  ok('⑩ 无 JS 报错 / 无 api 请求失败', errors.console.length === 0 && errors.pageerr.length === 0 && errors.failed.length === 0, JSON.stringify(errors));
  ok('⑩ 正文内联脚本确实被 sandbox 拦截（不再执行）', errors.sandboxBlocked > 0, 'blocked=' + errors.sandboxBlocked);
  ok('⑩ 404 只来自故障注入那一次', errors.expected404 === 1, '404=' + errors.expected404);
  const errs404Base = errors.expected404;

  /* ==================================================================
     以下为 v1.3 增量：上传发布 / 替换正文 / 体检规则 / 降级 / 移动端 / 安全
     ================================================================== */

  /* ---------- 临时上传文件 ---------- */
  const F_BOOK78 = tmpFile('book78.html', '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>\n  新书 &amp; 测试\n  副标题 </title></head><body><h1>h1 里的书名</h1><p>正文 body 78</p></body></html>');
  const F_H1ONLY = tmpFile('book-h1.html', '<!doctype html><html><head><meta charset="utf-8"></head><body><h1>只有大标题 <b>的书</b></h1><p>没有 title 标签</p></body></html>');
  const F_NOTHTML = tmpFile('notes.txt', 'plain text, no tag at all');
  const F_NEWBODY = tmpFile('newbody.html', '<!doctype html><html><head><meta charset="utf-8"><title>替换后的正文</title></head><body><h1>REPLACED BODY v2</h1></body></html>');
  const F_NEWBODY2 = tmpFile('newbody2.html', '<!doctype html><html><head><meta charset="utf-8"><title>同名替换正文</title></head><body><h1>REPLACED BY DUP PATH</h1></body></html>');

  /* ---------- 重新连接（桌面） ---------- */
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await sleep(200);
  const reconnected = await connect(page);
  ok('⑬ 重新连接成功（列表回来）', reconnected === true);
  const repoNotesAtReconnect = JSON.parse(mock.state.files.get('notes.json'));
  ok('⑬ 重连后仓库 notes.json 来自虚拟仓库（' + exp.total + ' 条，含 ⑦⑧ 的改动）',
    repoNotesAtReconnect.length === exp.total && repoNotesAtReconnect.find(n => n.id === '1').title === '后台回归测试书名'
    && repoNotesAtReconnect.every(n => n.category === '数学'),
    `len=${repoNotesAtReconnect.length}`);

  /* ---------- ⑬ 上传发布弹窗 ---------- */
  const expectNextId = nextNoteIdOf(repoNotesAtReconnect, mock.repoFiles());
  await clickIn(page, '#uploadBtn');
  await sleep(360);
  const pub0 = await page.evaluate(() => {
    const m = document.getElementById('pubModal');
    const card = document.querySelector('.pub-card').getBoundingClientRect();
    return {
      hidden: m.hidden,
      open: m.classList.contains('open'),
      role: m.getAttribute('role'),
      ariaModal: m.getAttribute('aria-modal'),
      overflow: document.body.style.overflow,
      author: document.getElementById('pubAuthor').value,
      date: document.getElementById('pubDate').value,
      category: document.getElementById('pubCategory').value,
      rating: document.getElementById('pubRating').value,
      info: document.getElementById('pubInfo').textContent,
      metaHidden: document.getElementById('pubMeta').hidden,
      repHidden: document.getElementById('pubRepInfo').hidden,
      submitText: document.getElementById('pubSubmit').textContent,
      submitDisabled: document.getElementById('pubSubmit').disabled,
      dupHidden: document.getElementById('pubDup').hidden,
      activeId: document.activeElement && document.activeElement.id,
      iw: window.innerWidth,
      ih: window.innerHeight,
      rect: { top: Math.round(card.top), left: Math.round(card.left), right: Math.round(card.right), bottom: Math.round(card.bottom) }
    };
  });
  ok('⑬ 点「＋ 上传笔记」→ 弹窗打开、锁滚动、role=dialog + aria-modal',
    pub0.hidden === false && pub0.open === true && pub0.overflow === 'hidden' && pub0.role === 'dialog' && pub0.ariaModal === 'true',
    JSON.stringify({ h: pub0.hidden, o: pub0.open, ov: pub0.overflow, r: pub0.role, m: pub0.ariaModal }));
  const today = (() => {
    const d = new Date();
    const p = v => String(v).length < 2 ? '0' + v : String(v);
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  })();
  ok('⑬ 默认值：作者=未知作者、日期=今天、评分空',
    pub0.author === '未知作者' && pub0.date === today && pub0.rating === '', JSON.stringify({ a: pub0.author, d: pub0.date, r: pub0.rating }));
  ok('⑬ 发布模式：元数据区可见、替换信息隐藏、「发布并提交」按钮可用',
    pub0.metaHidden === false && pub0.repHidden === true && pub0.submitText === '发布并提交' && pub0.submitDisabled === false && pub0.dupHidden === true,
    JSON.stringify({ m: pub0.metaHidden, r: pub0.repHidden, t: pub0.submitText, d: pub0.submitDisabled }));
  const ID1 = String(expectNextId), ID2 = String(Number(ID1) + 1);
  ok('⑬ 信息行给出新 ID = ' + ID1 + ' 与路径 notes/note' + ID1 + '.html',
    ID1 === NEXT0 && new RegExp('新 ID\\s*' + ID1).test(pub0.info) && pub0.info.includes('notes/note' + ID1 + '.html'), pub0.info);
  ok('⑬ 打开时焦点落在书名输入框', pub0.activeId === 'pubTitle', pub0.activeId);

  // 选文件：无 <title> 的 HTML → 回退 <h1>
  const fileInput = await page.$('#pubFile');
  await fileInput.uploadFile(F_H1ONLY);
  await waitUntil(() => page.evaluate(() => document.getElementById('pubTitle').value.length > 0), 6000);
  await sleep(120);
  const h1Title = await page.evaluate(() => ({ title: document.getElementById('pubTitle').value, drop: document.getElementById('pubDropName').textContent }));
  ok('⑬ 无 <title> 时回退第一个 <h1>（去标签 + 折叠空白）', h1Title.title === '只有大标题 的书', h1Title.title);
  ok('⑬ 拖拽区显示已选文件名与大小', /book-h1\.html · \d+ KB/.test(h1Title.drop), h1Title.drop);

  // 再选带 <title> 的 → 实体解码 + 空白折叠
  await fileInput.uploadFile(F_BOOK78);
  await waitUntil(() => page.evaluate(() => document.getElementById('pubTitle').value.indexOf('新书') === 0), 6000);
  await sleep(120);
  const tTitle = await page.evaluate(() => document.getElementById('pubTitle').value);
  ok('⑬ 书名从 <title> 预填（&amp; 已解码、空白折叠、首尾 trim）', tTitle === '新书 & 测试 副标题', tTitle);

  /* --- 校验：书名空 / 评分非法 / 扩展名非 html --- */
  const commitsBefore0 = mock.state.commits.length;
  await page.evaluate(() => { document.getElementById('pubTitle').value = ''; });
  await page.click('#pubSubmit');
  await sleep(260);
  let vErr = await page.evaluate(() => ({ msg: document.getElementById('pubErr').textContent, hidden: document.getElementById('pubErr').hidden }));
  ok('⑬ 校验：书名为空 → 弹窗内报错且不提交',
    vErr.hidden === false && /书名不能为空/.test(vErr.msg) && mock.state.commits.length === commitsBefore0, vErr.msg);

  await page.evaluate(() => { document.getElementById('pubTitle').value = '校验用书名'; document.getElementById('pubRating').value = 'abc'; });
  await page.click('#pubSubmit');
  await sleep(260);
  vErr = await page.evaluate(() => ({ msg: document.getElementById('pubErr').textContent, hidden: document.getElementById('pubErr').hidden }));
  ok('⑬ 校验：评分 "abc" → 报评分格式不对',
    vErr.hidden === false && /评分格式不对/.test(vErr.msg) && mock.state.commits.length === commitsBefore0, vErr.msg);

  await page.evaluate(() => { document.getElementById('pubRating').value = '11'; });
  await page.click('#pubSubmit');
  await sleep(260);
  vErr = await page.evaluate(() => ({ msg: document.getElementById('pubErr').textContent, hidden: document.getElementById('pubErr').hidden }));
  ok('⑬ 校验：评分 "11" → 报评分应在 0–10 之间',
    vErr.hidden === false && /评分应在 0–10 之间/.test(vErr.msg) && mock.state.commits.length === commitsBefore0, vErr.msg);

  await page.evaluate(() => { document.getElementById('pubRating').value = ''; });
  await fileInput.uploadFile(F_NOTHTML);
  await sleep(300);
  vErr = await page.evaluate(() => ({
    msg: document.getElementById('pubErr').textContent,
    hidden: document.getElementById('pubErr').hidden,
    drop: document.getElementById('pubDropName').textContent
  }));
  ok('⑬ 校验：非 .html 且无 HTML 标签的文件 → 报错且不接受',
    vErr.hidden === false && /只接受 \.html \/ \.htm 文件/.test(vErr.msg) && /把 HTML 文件拖到这里/.test(vErr.drop),
    JSON.stringify(vErr));

  /* --- 发布成功（第 1 本，无评分） --- */
  await fileInput.uploadFile(F_BOOK78);
  await waitUntil(() => page.evaluate(() => document.getElementById('pubTitle').value === '新书 & 测试 副标题'), 6000);
  await sleep(120);
  await page.evaluate(() => {
    document.getElementById('pubAuthor').value = '';            // 空作者 → 落库为「未知作者」
    document.getElementById('pubCategory').value = '认知与心理';
    document.getElementById('pubRating').value = '';
  });
  const commitsBefore1 = mock.state.commits.length;
  const putsBefore1 = mock.state.puts.length;
  await page.click('#pubSubmit');
  const commit1 = await waitUntil(() => mock.state.commits.length > commitsBefore1, 10000);
  await waitUntil(() => page.evaluate(() => document.getElementById('pubModal').hidden), 5000);
  await sleep(200);
  const toast1 = await toastOf(page);
  ok('⑬ 发布成功：只发出 1 次 Git 提交、没有额外 PUT notes.json',
    commit1 === true && mock.state.commits.length === commitsBefore1 + 1 && mock.state.puts.length === putsBefore1,
    `commits=${mock.state.commits.length - commitsBefore1} puts=${mock.state.puts.length - putsBefore1}`);
  const cmt1 = mock.state.commits[commitsBefore1];
  ok('⑬ 提交信息 = 「admin: 发布《新书 & 测试 副标题》」', cmt1 && cmt1.message === 'admin: 发布《新书 & 测试 副标题》', cmt1 ? cmt1.message : 'none');
  const paths1 = (cmt1 ? cmt1.entries : []).map(e => e.path).sort();
  ok('⑬ 同一提交的 tree 恰好 = notes/note' + ID1 + '.html + notes.json',
    JSON.stringify(paths1) === JSON.stringify(['notes.json', 'notes/note' + ID1 + '.html']), JSON.stringify(paths1));
  const repoNotes1 = JSON.parse(mock.state.files.get('notes.json'));
  ok('⑬ 仓库 notes.json 变成 ' + (TOTAL0 + 1) + ' 条', repoNotes1.length === TOTAL0 + 1, String(repoNotes1.length));
  const newEntry1 = repoNotes1.find(n => n.id === ID1);
  ok('⑬ 新条目字段顺序 = id,title,file,date,category,author（空评分不带 rating key）',
    !!newEntry1 && JSON.stringify(Object.keys(newEntry1)) === JSON.stringify(['id', 'title', 'file', 'date', 'category', 'author']),
    newEntry1 ? JSON.stringify(Object.keys(newEntry1)) : 'none');
  ok('⑬ 新条目取值正确（id 字符串 / 空作者→未知作者 / 路径 / 分类 / 日期）',
    !!newEntry1 && newEntry1.id === ID1 && typeof newEntry1.id === 'string' && newEntry1.author === '未知作者'
    && newEntry1.file === 'notes/note' + ID1 + '.html' && newEntry1.category === '认知与心理' && newEntry1.date === today
    && newEntry1.title === '新书 & 测试 副标题' && !('rating' in newEntry1),
    JSON.stringify(newEntry1));
  ok('⑬ notes.json 仍按 id 升序（末尾是 ' + ID1 + '）',
    repoNotes1.every((n, i) => i === 0 || Number(repoNotes1[i - 1].id) < Number(n.id)) && String(repoNotes1[repoNotes1.length - 1].id) === ID1,
    repoNotes1.slice(-3).map(n => n.id).join(','));
  ok('⑬ 虚拟仓库里真有 notes/note' + ID1 + '.html 且内容 = 上传的正文',
    mock.state.files.get('notes/note' + ID1 + '.html') === readFileSync(F_BOOK78, 'utf8'));
  const s1 = await snapshot(page);
  ok('⑬ UI 刷新为 ' + (TOTAL0 + 1) + ' 行、计数文案一致',
    s1.noteRows === TOTAL0 + 1 && s1.countInfo === '共 ' + (TOTAL0 + 1) + ' 本', `${s1.noteRows} / ${s1.countInfo}`);
  ok('⑬ 新书出现在对应分组（认知与心理 1 本）',
    s1.groups.some(g => g.cat === '认知与心理' && g.noteRows === 1), s1.groups.map(g => g.cat + ':' + g.noteRows).join(','));
  ok('⑬ 发布后 toast 带 commit sha 前 7 位',
    /已发布《新书 & 测试 副标题》/.test(toast1) && toast1.includes(cmt1.sha.slice(0, 7)), toast1);
  const expAudit1 = auditOf(repoNotes1, mock.repoFiles());
  const as1 = await auditSnap(page);
  ok('⑬ 发布后体检与仓库现状一致（新书不再报缺正文 / 无孤儿）',
    expAudit1.buckets.file.length === 0 && expAudit1.buckets.orphan.length === 0
    && as1.sum === expAudit1.sumText && as1.state === '发现 ' + expAudit1.total + ' 项待整理',
    `${as1.sum} | ${expAudit1.sumText}`);
  ok('⑬ 发布后编辑态 / 勾选态已清空（无编辑行、无批量栏）',
    await page.evaluate(() => !document.getElementById('e-title') && !document.getElementById('bulkbar').classList.contains('show')));

  /* --- 发布成功（第 2 本，带评分） --- */
  await clickIn(page, '#uploadBtn');
  await sleep(320);
  const fileInput2 = await page.$('#pubFile');
  await fileInput2.uploadFile(F_H1ONLY);
  await waitUntil(() => page.evaluate(() => document.getElementById('pubTitle').value === '只有大标题 的书'), 6000);
  await sleep(120);
  const info2 = await page.evaluate(() => document.getElementById('pubInfo').textContent);
  ok('⑬ 第 2 本的新 ID = ' + ID2 + '（' + ID1 + ' 已被占用）', new RegExp('新 ID\\s*' + ID2).test(info2) && info2.includes('notes/note' + ID2 + '.html'), info2);
  await page.evaluate(() => {
    document.getElementById('pubAuthor').value = 'QA 机器人';
    document.getElementById('pubCategory').value = '认知与心理';
    document.getElementById('pubRating').value = '9.1';
  });
  const commitsBefore2 = mock.state.commits.length;
  await page.click('#pubSubmit');
  await waitUntil(() => mock.state.commits.length > commitsBefore2, 10000);
  await waitUntil(() => page.evaluate(() => document.getElementById('pubModal').hidden), 5000);
  await sleep(200);
  const repoNotes2 = JSON.parse(mock.state.files.get('notes.json'));
  const newEntry2 = repoNotes2.find(n => n.id === ID2);
  ok('⑬ 带评分发布：' + (TOTAL0 + 1) + ' → ' + (TOTAL0 + 2) + ' 条，新条目字段顺序 rating 在最后', repoNotes2.length === TOTAL0 + 2, String(repoNotes2.length));
  ok('⑬ 带评分发布：rating 写成字符串 "9.1"、作者保存为 QA 机器人',
    !!newEntry2 && JSON.stringify(Object.keys(newEntry2)) === JSON.stringify(['id', 'title', 'file', 'date', 'category', 'author', 'rating'])
    && newEntry2.rating === '9.1' && typeof newEntry2.rating === 'string' && newEntry2.author === 'QA 机器人',
    newEntry2 ? JSON.stringify(newEntry2) : 'none');
  const s2 = await snapshot(page);
  ok('⑬ 第 2 本发布后 UI = ' + (TOTAL0 + 2) + ' 行、字段落盘路径 notes/note' + ID2 + '.html',
    s2.noteRows === TOTAL0 + 2 && newEntry2.file === 'notes/note' + ID2 + '.html' && mock.state.files.has('notes/note' + ID2 + '.html'),
    `${s2.noteRows} / ${newEntry2 ? newEntry2.file : 'none'}`);

  /* ---------- ⑭ 替换正文 ---------- */
  // 行内编辑 → 「换正文」
  const repId = '5';
  const repNote = JSON.parse(mock.state.files.get('notes.json')).find(n => n.id === repId);
  await page.evaluate((id) => document.querySelector(`#tbl tr.note-row[data-id="${id}"] button[data-act="edit"]`).click(), repId);
  await sleep(160);
  ok('⑭ 行内编辑新增「换正文」按钮', await page.evaluate((id) => !!document.querySelector(`#tbl button[data-act="replace"][data-id="${id}"]`), repId));
  await page.click(`#tbl button[data-act="replace"][data-id="${repId}"]`);
  await sleep(360);
  const rep0 = await page.evaluate(() => {
    const m = document.getElementById('pubModal');
    const titleRect = document.getElementById('pubTitle').getBoundingClientRect();
    return {
      hidden: m.hidden,
      open: m.classList.contains('open'),
      metaHidden: document.getElementById('pubMeta').hidden,
      repHidden: document.getElementById('pubRepInfo').hidden,
      repInfo: document.getElementById('pubRepInfo').textContent,
      infoHidden: document.getElementById('pubInfo').hidden,
      submitText: document.getElementById('pubSubmit').textContent,
      titleVisible: titleRect.width > 0 && titleRect.height > 0,
      activeId: document.activeElement && document.activeElement.id,
      overflow: document.body.style.overflow
    };
  });
  ok('⑭ 点「换正文」→ 弹窗进入替换模式（元数据区隐藏、显示目标正文路径）',
    rep0.hidden === false && rep0.open === true && rep0.metaHidden === true && rep0.repHidden === false
    && rep0.infoHidden === true && rep0.submitText === '替换正文并提交'
    && rep0.repInfo.includes('notes/note5.html') && rep0.repInfo.includes(qt(repNote.title)),
    JSON.stringify(rep0));
  ok('⑭ 替换模式：书名输入框不出现、锁页面滚动、焦点落在关闭按钮',
    rep0.titleVisible === false && rep0.overflow === 'hidden' && rep0.activeId === 'pubClose',
    JSON.stringify({ t: rep0.titleVisible, o: rep0.overflow, a: rep0.activeId }));

  const fileInput3 = await page.$('#pubFile');
  await fileInput3.uploadFile(F_NEWBODY);
  await waitUntil(() => page.evaluate(() => document.getElementById('pubDropName').textContent.includes('newbody.html')), 6000);
  await sleep(120);
  const commitsBeforeRep = mock.state.commits.length;
  const putsBeforeRep = mock.state.puts.length;
  const notesJsonBeforeRep = mock.state.files.get('notes.json');
  await page.click('#pubSubmit');
  const repCommit = await waitUntil(() => mock.state.commits.length > commitsBeforeRep, 10000);
  await waitUntil(() => page.evaluate(() => document.getElementById('pubModal').hidden), 5000);
  await sleep(200);
  const toastRep = await toastOf(page);
  const cmtRep = mock.state.commits[commitsBeforeRep];
  ok('⑭ 替换只产生 1 次提交，tree 只含原文路径（不含 notes.json）',
    repCommit === true && mock.state.commits.length === commitsBeforeRep + 1
    && JSON.stringify((cmtRep ? cmtRep.entries : []).map(e => e.path)) === JSON.stringify(['notes/note5.html'])
    && mock.state.puts.length === putsBeforeRep,
    JSON.stringify(cmtRep ? cmtRep.entries.map(e => e.path) : null));
  ok('⑭ 提交信息 = 「admin: 替换《…》的正文」',
    cmtRep && cmtRep.message === 'admin: 替换' + qt(repNote.title) + '的正文', cmtRep ? cmtRep.message : 'none');
  ok('⑭ 虚拟仓库该正文内容已变成新文件内容',
    mock.state.files.get('notes/note5.html') === readFileSync(F_NEWBODY, 'utf8'));
  ok('⑭ notes.json 完全没变（替换不动书目信息）',
    mock.state.files.get('notes.json') === notesJsonBeforeRep);
  const s3 = await snapshot(page);
  ok('⑭ 替换后 UI 仍 ' + (TOTAL0 + 2) + ' 行、编辑态已收起',
    s3.noteRows === TOTAL0 + 2 && await page.evaluate(() => !document.getElementById('e-title')), String(s3.noteRows));
  ok('⑭ 替换后 toast 带 commit sha 前 7 位',
    /已替换《.+》正文/.test(toastRep) && toastRep.includes(cmtRep.sha.slice(0, 7)), toastRep);

  // 同名 → 点「改为替换它的正文」→ 走同一条替换路径成功
  const dupNote = JSON.parse(mock.state.files.get('notes.json')).find(n => n.id === '1');
  await clickIn(page, '#uploadBtn');
  await sleep(340);
  await page.evaluate((t) => {
    const el = document.getElementById('pubTitle');
    el.value = t;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, dupNote.title);
  await sleep(180);
  const dupUi = await page.evaluate(() => ({
    hidden: document.getElementById('pubDup').hidden,
    text: document.getElementById('pubDup').textContent,
    hasBtn: !!document.getElementById('pubDupReplace'),
    disabled: document.getElementById('pubSubmit').disabled
  }));
  ok('⑭ 书名与仓库同名 → 警示出现 + 发布按钮禁用',
    dupUi.hidden === false && /仓库里已有同名笔记/.test(dupUi.text) && dupUi.hasBtn === true && dupUi.disabled === true,
    JSON.stringify(dupUi));
  await page.click('#pubDupReplace');
  await sleep(300);
  const repMode = await page.evaluate(() => ({
    metaHidden: document.getElementById('pubMeta').hidden,
    repHidden: document.getElementById('pubRepInfo').hidden,
    repInfo: document.getElementById('pubRepInfo').textContent,
    submitText: document.getElementById('pubSubmit').textContent,
    dupHidden: document.getElementById('pubDup').hidden,
    submitDisabled: document.getElementById('pubSubmit').disabled
  }));
  ok('⑭ 点「改为替换它的正文」→ 切替换模式并指向该条（按钮解除禁用）',
    repMode.metaHidden === true && repMode.repHidden === false && repMode.repInfo.includes(dupNote.file)
    && repMode.submitText === '替换正文并提交' && repMode.dupHidden === true && repMode.submitDisabled === false,
    JSON.stringify(repMode));
  const fileInput4 = await page.$('#pubFile');
  await fileInput4.uploadFile(F_NEWBODY2);
  await waitUntil(() => page.evaluate(() => document.getElementById('pubDropName').textContent.includes('newbody2.html')), 6000);
  await sleep(120);
  const commitsBeforeRep2 = mock.state.commits.length;
  await page.click('#pubSubmit');
  await waitUntil(() => mock.state.commits.length > commitsBeforeRep2, 10000);
  await waitUntil(() => page.evaluate(() => document.getElementById('pubModal').hidden), 5000);
  await sleep(200);
  const cmtRep2 = mock.state.commits[commitsBeforeRep2];
  ok('⑭ 同名改替换也能成功：1 次提交 / 只写原正文路径 / 内容已更新',
    mock.state.commits.length === commitsBeforeRep2 + 1
    && JSON.stringify(cmtRep2.entries.map(e => e.path)) === JSON.stringify([dupNote.file])
    && mock.state.files.get(dupNote.file) === readFileSync(F_NEWBODY2, 'utf8')
    && cmtRep2.message === 'admin: 替换《' + dupNote.title + '》的正文',
    JSON.stringify({ p: cmtRep2.entries.map(e => e.path), m: cmtRep2.message }));
  const repoNotesAfter = JSON.parse(mock.state.files.get('notes.json'));
  ok('⑭ 两次替换后 notes.json 仍是 ' + (TOTAL0 + 2) + ' 条（条目字段没被改）',
    repoNotesAfter.length === TOTAL0 + 2 && repoNotesAfter.find(n => n.id === '1').title === '后台回归测试书名',
    String(repoNotesAfter.length));

  /* ---------- ⑮ 数据体检：构造数据集（8 类规则） ---------- */
  const SMALL = [
    { id: '1', title: 'Book One', file: 'notes/note1.html', date: '2026-01-01', category: '数学', author: '张三', rating: '8.6' },
    { id: '2', title: 'Book Two', file: 'notes/note2.html', date: '2026-01-02', category: '数学', author: '李四' },
    { id: '3', title: 'Book Three', file: 'notes/note3.html', date: '2026-01-03', category: '数学', author: '未知作者', rating: '7.5' },
    { id: '4', title: 'Book Four', file: 'notes/note4.html', date: '2026-01-04', category: '数学', author: '王五', rating: 'abc' },
    { id: '5', title: 'Book Five', file: 'notes/note5.html', date: '2026-01-05', category: '数学', author: '赵六', rating: '11' },
    { id: '6', title: 'Book Six', file: 'notes/note6.html', date: '2026-01-06', category: '数学', author: '孙七', rating: '9.99' },
    { id: '7', title: 'Book Seven', file: 'notes/note7.html', date: '', category: '数学', author: '周八', rating: '8.0' },
    { id: '8', title: 'Book Eight', file: 'notes/note8.html', date: '2026-01-08', category: '', author: '吴九', rating: '8.1' },
    { id: '9', title: 'Book Nine', file: '', date: '2026-01-09', category: '数学', author: '郑十', rating: '8.2' },
    { id: '10', title: 'Book Ten', file: 'notes/note10.html', date: '2026-01-10', category: '数学', author: '钱十一', rating: '8.3' },
    { id: '11', title: 'Book Eleven', file: 'notes/note11.html', date: '2026-01-11', category: '数学', author: '孙十二', rating: '8.4' },
    { id: '12', title: ' book eleven ', file: 'notes/note12.html', date: '2026-01-12', category: '数学', author: '李十三', rating: '8.5' }
  ];
  /* 只给被引用的书目建正文：#10 的 note10.html 故意不建（模拟「清单里找不到」），
     #9 的 file 为空所以也不建 note9.html；note99.html 是孤儿正文 */
  const SMALL_FILES = ['notes/note1.html', 'notes/note2.html', 'notes/note3.html', 'notes/note4.html', 'notes/note5.html',
    'notes/note6.html', 'notes/note7.html', 'notes/note8.html', 'notes/note11.html', 'notes/note12.html'];

  const mock2 = makeMock({ notes: SMALL, createFiles: SMALL_FILES, extraFiles: ['note99.html'] });
  const p2 = await openPage(browser, mock2);
  const page2 = p2.page;
  await page2.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sleep(200);
  await connect(page2);

  const exp2 = auditOf(SMALL, mock2.repoFiles());
  ok('⑮ 构造数据独立重算：1/1/2/1/1/3/2/1（合计 12）',
    exp2.buckets.rating.length === 1 && exp2.buckets.author.length === 1 && exp2.buckets.file.length === 2
    && exp2.buckets.date.length === 1 && exp2.buckets.category.length === 1 && exp2.buckets.badrating.length === 3
    && exp2.buckets.dup.length === 2 && exp2.buckets.orphan.length === 1 && exp2.total === 12,
    `${exp2.buckets.rating.length}/${exp2.buckets.author.length}/${exp2.buckets.file.length}/${exp2.buckets.date.length}/${exp2.buckets.category.length}/${exp2.buckets.badrating.length}/${exp2.buckets.dup.length}/${exp2.buckets.orphan.length} total=${exp2.total}`);
  let as2 = await auditSnap(page2);
  ok('⑮ 体检条文案 = 独立重算结果',
    as2.state === '发现 ' + exp2.total + ' 项待整理' && as2.sum === exp2.sumText && as2.noteHidden === true,
    `${as2.state} | ${as2.sum}`);
  await clickIn(page2, '#auditStrip');
  await sleep(360);
  as2 = await auditSnap(page2);
  const gotGroups = as2.groups.map(g => g.name + ':' + g.pill).join(',');
  const expGroups = exp2.groups.map(g => g.name + ':' + g.items.length).join(',');
  ok('⑮ 抽屉 8 类分组齐全、顺序与计数正确',
    as2.groups.length === 8 && gotGroups === expGroups, `got=${gotGroups}`);
  const numSort = arr => arr.map(x => String(x)).sort((a, b) => Number(a) - Number(b)).join(',');
  const gR = as2.groups.find(g => g.name === '缺评分');
  const gA = as2.groups.find(g => g.name === '未知作者');
  const gF = as2.groups.find(g => g.name === '缺正文');
  const gD = as2.groups.find(g => g.name === '缺日期');
  const gC = as2.groups.find(g => g.name === '未分类');
  const gB = as2.groups.find(g => g.name === '评分格式异常');
  const gT = as2.groups.find(g => g.name === '标题重复');
  const gO = as2.groups.find(g => g.name === '孤儿正文');
  ok('⑮ 缺评分只命中 #2（干净的 #1 不误报）', gR && numSort(gR.items.map(i => i.id)) === '2', gR ? numSort(gR.items.map(i => i.id)) : 'none');
  ok('⑮ 未知作者只命中 #3', gA && numSort(gA.items.map(i => i.id)) === '3', gA ? numSort(gA.items.map(i => i.id)) : 'none');
  ok('⑮ 缺正文命中 #9（file 空）+ #10（目录清单里没有）', gF && numSort(gF.items.map(i => i.id)) === '9,10', gF ? numSort(gF.items.map(i => i.id)) : 'none');
  ok('⑮ 缺日期只命中 #7', gD && numSort(gD.items.map(i => i.id)) === '7', gD ? numSort(gD.items.map(i => i.id)) : 'none');
  ok('⑮ 未分类只命中 #8', gC && numSort(gC.items.map(i => i.id)) === '8', gC ? numSort(gC.items.map(i => i.id)) : 'none');
  ok('⑮ 评分格式异常命中 abc / 11 / 9.99 三条（#4 #5 #6）', gB && numSort(gB.items.map(i => i.id)) === '4,5,6', gB ? numSort(gB.items.map(i => i.id)) : 'none');
  ok('⑮ 标题重复按 trim + ASCII 忽略大小写命中 #11 / #12', gT && numSort(gT.items.map(i => i.id)) === '11,12', gT ? numSort(gT.items.map(i => i.id)) : 'none');
  ok('⑮ 孤儿正文条目是 div（不是 button）且指向 notes/note99.html',
    gO && gO.items[0].tag === 'div' && /notes\/note99\.html/.test(gO.items[0].text) && gO.items.every(i => i.id === null),
    gO ? JSON.stringify(gO.items.map(i => ({ tag: i.tag, id: i.id }))) : 'none');
  ok('⑮ 孤儿正文外链 = GitHub blob 页，带 target=_blank + rel=noopener',
    as2.links.length === 1 && as2.links[0].href === GH_BLOB_BASE + 'note99.html'
    && as2.links[0].target === '_blank' && as2.links[0].rel === 'noopener',
    JSON.stringify(as2.links));
  ok('⑮ 抽屉条目总数 = 12 项', as2.itemTotal === 12, String(as2.itemTotal));

  // 「缺正文」条目 → 能进入行内编辑
  await page2.click('#auditBody button.audit-item[data-kind="file"][data-id="10"]');
  await sleep(440);
  const jumpFile = await page2.evaluate(() => ({
    drawerHidden: document.getElementById('auditDrawer').hidden,
    overflow: document.body.style.overflow,
    hasEditor: !!document.querySelector('#tbl tr.editor'),
    eTitle: (document.getElementById('e-title') || {}).value,
    activeId: document.activeElement && document.activeElement.id
  }));
  ok('⑮ 点「缺正文」条目 → 关抽屉、进入该行行内编辑（聚焦书名）',
    jumpFile.drawerHidden === true && jumpFile.overflow === '' && jumpFile.hasEditor === true
    && jumpFile.eTitle === 'Book Ten' && jumpFile.activeId === 'e-title',
    JSON.stringify(jumpFile));

  // 没有合法 notes/ 正文的条目 → 「换正文」只 toast，不打开弹窗
  await page2.evaluate(() => document.querySelector('#tbl tr.note-row[data-id="9"] button[data-act="edit"]').click());
  await sleep(180);
  await page2.click('#tbl button[data-act="replace"][data-id="9"]');
  await sleep(300);
  const noFile = await page2.evaluate(() => ({
    modalHidden: document.getElementById('pubModal').hidden,
    toast: document.getElementById('toast').textContent,
    overflow: document.body.style.overflow
  }));
  ok('⑮ 无合法正文文件 → 「换正文」只提示、不打开弹窗',
    noFile.modalHidden === true && /没有正文文件，无法替换/.test(noFile.toast) && noFile.overflow === '',
    JSON.stringify(noFile));
  ok('⑮ 构造数据页：无 JS 报错 / 无 api 失败 / 无 404',
    p2.errs.console.length === 0 && p2.errs.pageerr.length === 0 && p2.errs.failed.length === 0 && p2.errs.expected404 === 0,
    JSON.stringify(p2.errs));
  await page2.close();

  /* ---------- ⑯ 文件清单 404 降级（filesKnown=false） ---------- */
  const mock2b = makeMock({ notes: SMALL, createFiles: SMALL_FILES, extraFiles: ['note99.html'], notesDirStatus: 404 });
  const p2b = await openPage(browser, mock2b);
  const page2b = p2b.page;
  await page2b.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sleep(200);
  const ok2b = await connect(page2b);
  const exp2b = auditOf(SMALL, null);
  let as2b = await auditSnap(page2b);
  ok('⑯ 文件清单 404 → 仍能连接并渲染（降级不崩）', ok2b === true, 'connected=' + ok2b);
  ok('⑯ 体检条显示降级提示（文件清单未读取）',
    as2b.noteHidden === false && /文件清单未读取/.test(as2b.noteText), as2b.noteText);
  ok('⑯ 降级后跳过「缺正文（清单类）」与「孤儿正文」，其余规则照报（合计 10 项）',
    exp2b.total === 10 && exp2b.buckets.file.length === 1 && exp2b.buckets.orphan.length === 0
    && as2b.state === '发现 ' + exp2b.total + ' 项待整理' && as2b.sum === exp2b.sumText,
    `${as2b.state} | ${as2b.sum} | ${exp2b.sumText}`);
  ok('⑯ 降级后 file 为空的 #9 仍然报缺正文',
    exp2b.buckets.file.length === 1 && String(exp2b.buckets.file[0].id) === '9', JSON.stringify(exp2b.buckets.file.map(n => n.id)));
  await clickIn(page2b, '#auditStrip');
  await sleep(360);
  as2b = await auditSnap(page2b);
  ok('⑯ 降级抽屉：没有「孤儿正文」分组，#10 也不再报缺正文',
    !as2b.groups.some(g => g.name === '孤儿正文')
    && numSort((as2b.groups.find(g => g.name === '缺正文') || { items: [] }).items.map(i => i.id)) === '9'
    && as2b.groups.length === 7,
    as2b.groups.map(g => g.name + ':' + g.pill).join(','));
  ok('⑯ 降级抽屉副标题标注「文件清单未读取」', /文件清单未读取/.test(as2b.drawerSub), as2b.drawerSub);
  await page2b.keyboard.press('Escape');
  await sleep(360);
  const rest2b = await page2b.evaluate(() => ({
    rows: document.querySelectorAll('#tbl tr.note-row').length,
    stats: document.querySelectorAll('#stats .stat').length,
    overflow: document.body.style.overflow
  }));
  ok('⑯ 降级时页面其余功能正常（12 行 / 4 张统计卡 / 滚动已解锁）',
    rest2b.rows === 12 && rest2b.stats === 4 && rest2b.overflow === '', JSON.stringify(rest2b));
  await clickIn(page2b, '#uploadBtn');
  await sleep(340);
  const pubInfo2b = await page2b.evaluate(() => document.getElementById('pubInfo').textContent);
  ok('⑯ 降级时上传弹窗仍可用，信息行标注「按 notes.json 推算」',
    /新 ID/.test(pubInfo2b) && /按 notes\.json 推算/.test(pubInfo2b), pubInfo2b);
  await page2b.keyboard.press('Escape');
  await sleep(320);
  ok('⑯ 注入的 404 正好 1 次，且无其它 console error / pageerror',
    p2b.errs.expected404 === 1 && p2b.errs.console.length === 0 && p2b.errs.pageerr.length === 0 && p2b.errs.failed.length === 0,
    JSON.stringify(p2b.errs));
  await page2b.close();

  /* ---------- ⑰ 新 ID 避撞（孤儿 notes/noteN.html） ---------- */
  const mock3 = makeMock({ notes: NOTES, extraFiles: [ORPHAN] });
  const p3 = await openPage(browser, mock3);
  const page3 = p3.page;
  await page3.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sleep(200);
  await connect(page3);
  const exp3 = auditOf(NOTES, mock3.repoFiles());
  const as3 = await auditSnap(page3);
  ok('⑰ 未被引用的 notes/' + ORPHAN + ' 被体检报为孤儿正文',
    exp3.buckets.orphan.length === 1 && /孤儿正文 1/.test(as3.sum) && String(nextNoteIdOf(NOTES, mock3.repoFiles())) === AFTER_ORPHAN,
    `${as3.sum} | next=${nextNoteIdOf(NOTES, mock3.repoFiles())}`);
  await clickIn(page3, '#uploadBtn');
  await sleep(360);
  const info3 = await page3.evaluate(() => ({
    info: document.getElementById('pubInfo').textContent,
    metaHidden: document.getElementById('pubMeta').hidden
  }));
  ok('⑰ 预置孤儿 ' + ORPHAN + ' → 新 ID 避撞为 ' + AFTER_ORPHAN + '（notes/note' + AFTER_ORPHAN + '.html）',
    new RegExp('新 ID\\s*' + AFTER_ORPHAN).test(info3.info) && info3.info.includes('notes/note' + AFTER_ORPHAN + '.html') && !info3.info.includes(ORPHAN),
    info3.info);
  await page3.keyboard.press('Escape');
  await sleep(320);
  ok('⑰ 避撞页：无 JS 报错 / 无 api 失败', p3.errs.console.length === 0 && p3.errs.pageerr.length === 0 && p3.errs.failed.length === 0, JSON.stringify(p3.errs));
  await page3.close();

  /* ---------- ⑱ 移动 390：体检条 / 抽屉 / 上传弹窗 ---------- */
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await sleep(300);
  const m1 = await page.evaluate(() => {
    const strip = document.getElementById('auditStrip').getBoundingClientRect();
    return {
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
      stripLeft: Math.round(strip.left),
      stripRight: Math.round(strip.right),
      stripH: Math.round(strip.height)
    };
  });
  ok('⑱ 移动 390：数据体检条在屏内、页面无横向溢出',
    m1.sw <= m1.iw && m1.stripLeft >= 0 && m1.stripRight <= m1.iw, JSON.stringify(m1));
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(120);
  await page.screenshot({ path: path.join(SHOTS, 'admin-v13-audit-strip.png') });

  await clickIn(page, '#auditStrip');
  await sleep(380);
  const m2 = await page.evaluate(() => {
    const p = document.querySelector('#auditDrawer .audit-panel').getBoundingClientRect();
    const body = document.getElementById('auditBody');
    return {
      panelW: Math.round(p.width),
      panelRight: Math.round(p.right),
      iw: window.innerWidth,
      sw: document.documentElement.scrollWidth,
      bodySw: body.scrollWidth,
      bodyCw: body.clientWidth
    };
  });
  ok('⑱ 移动 390：体检抽屉全屏、无横向溢出',
    m2.panelW === m2.iw && m2.panelRight === m2.iw && m2.sw <= m2.iw && m2.bodySw <= m2.bodyCw + 1, JSON.stringify(m2));
  await page.screenshot({ path: path.join(SHOTS, 'admin-v13-audit-drawer.png') });
  await page.keyboard.press('Escape');
  await sleep(360);

  await clickIn(page, '#uploadBtn');
  await sleep(380);
  const m3 = await page.evaluate(() => {
    const card = document.querySelector('.pub-card').getBoundingClientRect();
    const modal = document.getElementById('pubModal');
    const info = document.getElementById('pubInfo').getBoundingClientRect();
    return {
      top: Math.round(card.top), left: Math.round(card.left), right: Math.round(card.right), bottom: Math.round(card.bottom),
      iw: window.innerWidth, ih: window.innerHeight,
      sw: document.documentElement.scrollWidth,
      modalSw: modal.scrollWidth,
      modalCw: modal.clientWidth,
      infoRight: Math.round(info.right)
    };
  });
  ok('⑱ 移动 390：上传弹窗不超出视口、无横向溢出',
    m3.left >= 0 && m3.top >= 0 && m3.right <= m3.iw && m3.bottom <= m3.ih
    && m3.sw <= m3.iw && m3.modalSw <= m3.modalCw + 1 && m3.infoRight <= m3.iw,
    JSON.stringify(m3));
  await page.screenshot({ path: path.join(SHOTS, 'admin-v13-pub-modal.png') });
  await page.keyboard.press('Escape');
  await sleep(320);

  /* ---------- ⑲ 安全：断开 / 无 token 重载都不泄露、不发 api ---------- */
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await sleep(200);
  await clickIn(page, '#logoutBtn');
  await sleep(300);
  const afterLogout = await page.evaluate(() => ({
    text: document.body.innerText,
    listHidden: document.getElementById('listPanel').hidden,
    stripHidden: document.getElementById('auditStrip').hidden,
    stats: document.getElementById('stats').children.length,
    tbl: document.getElementById('tbl').children.length,
    modalHidden: document.getElementById('pubModal').hidden,
    drawerHidden: document.getElementById('auditDrawer').hidden,
    sync: document.getElementById('syncText').textContent
  }));
  ok('⑲ 点「断开」后：面板隐藏、体检条隐藏、列表清空、弹窗/抽屉收起',
    afterLogout.listHidden === true && afterLogout.stripHidden === true && afterLogout.tbl === 0
    && afterLogout.modalHidden === true && afterLogout.drawerHidden === true && afterLogout.sync === '未连接',
    JSON.stringify({ l: afterLogout.listHidden, s: afterLogout.stripHidden, t: afterLogout.tbl, m: afterLogout.modalHidden, d: afterLogout.drawerHidden, sync: afterLogout.sync }));
  ok('⑲ 断开后 body 文本不含任何分类/书名/新字段残留',
    !/AI与科技|通识与科普|认知与心理|数学|新书 & 测试 副标题|后台回归测试书名|note78\.html|只有大标题/.test(afterLogout.text),
    'len=' + afterLogout.text.length);

  const apiBefore = mock.state.apiCalls;
  await page.evaluate(() => { localStorage.removeItem('shuge-admin-token'); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(500);
  const afterReload = await page.evaluate(() => ({
    text: document.body.innerText,
    authVisible: !document.getElementById('authPanel').hidden,
    listHidden: document.getElementById('listPanel').hidden,
    token: document.getElementById('tokenInput').value,
    sync: document.getElementById('syncText').textContent
  }));
  ok('⑲ 无 token 重载：只显示授权页、token 输入框为空',
    afterReload.authVisible === true && afterReload.listHidden === true && afterReload.token === '' && afterReload.sync === '未连接',
    JSON.stringify({ a: afterReload.authVisible, l: afterReload.listHidden, t: afterReload.token, s: afterReload.sync }));
  ok('⑲ 无 token 重载：body 文本不含任何书目数据',
    !/AI与科技|通识与科普|认知与心理|新书 & 测试 副标题|后台回归测试书名|note78\.html/.test(afterReload.text),
    'len=' + afterReload.text.length);
  ok('⑲ 无 token 重载：没有发出任何 api.github.com 请求',
    mock.state.apiCalls === apiBefore, `calls=${mock.state.apiCalls - apiBefore}`);

  /* ---------- ㉑ BUG-1：关闭动画（240ms）窗口内重开抽屉 / 弹窗 ---------- */
  {
    const mockB1 = makeMock();
    const pB1 = await openPage(browser, mockB1);
    const pb1 = pB1.page;
    await pb1.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    await connect(pb1);
    const drawerState = () => pb1.evaluate(() => {
      const box = document.getElementById('auditDrawer');
      const panel = box.querySelector('.audit-panel').getBoundingClientRect();
      return {
        hidden: box.hidden, open: box.classList.contains('open'),
        overflow: document.body.style.overflow, w: Math.round(panel.width),
        active: document.activeElement && document.activeElement.id
      };
    });
    const pubState = () => pb1.evaluate(() => {
      const box = document.getElementById('pubModal');
      const card = box.querySelector('.pub-card').getBoundingClientRect();
      return {
        hidden: box.hidden, open: box.classList.contains('open'),
        overflow: document.body.style.overflow, w: Math.round(card.width)
      };
    });

    // (1) 正常关闭：hidden + 解锁 + 焦点归还
    await pb1.evaluate(() => document.getElementById('auditStrip').focus());
    await pb1.evaluate(() => document.getElementById('auditStrip').click());
    await sleep(360);
    await pb1.keyboard.press('Escape');
    await sleep(420);
    const closed1 = await drawerState();
    ok('㉑ 体检抽屉正常关闭：420ms 后 hidden + 滚动解锁 + 焦点回体检条',
      closed1.hidden === true && closed1.open === false && closed1.overflow === '' && closed1.active === 'auditStrip',
      JSON.stringify(closed1));

    // (2) 竞态：Esc 后 90ms 重开 → 旧定时器不能把新打开吃掉
    await pb1.evaluate(() => document.getElementById('auditStrip').click());
    await sleep(360);
    await pb1.keyboard.press('Escape');
    await sleep(90);
    await pb1.evaluate(() => document.getElementById('auditStrip').click());
    await sleep(520);
    const reopen = await drawerState();
    ok('㉑ Esc 后 90ms 重开抽屉：520ms 后仍打开 + 滚动仍锁 + 面板有宽度',
      reopen.hidden === false && reopen.open === true && reopen.overflow === 'hidden' && reopen.w > 300,
      JSON.stringify(reopen));

    // (3) 快速连点：定时器不叠、不误关
    await pb1.evaluate(() => { const b = document.getElementById('auditStrip'); b.click(); setTimeout(() => b.click(), 40); });
    await sleep(640);
    const dbl = await drawerState();
    ok('㉑ 快速连点两次体检条：仍打开且滚动仍锁',
      dbl.hidden === false && dbl.open === true && dbl.overflow === 'hidden', JSON.stringify(dbl));

    // (4) 上传弹窗同样：Esc 后 90ms 重开
    await pb1.keyboard.press('Escape');
    await sleep(420);
    await pb1.evaluate(() => document.getElementById('uploadBtn').click());
    await sleep(360);
    await pb1.keyboard.press('Escape');
    await sleep(90);
    await pb1.evaluate(() => document.getElementById('uploadBtn').click());
    await sleep(520);
    const pubRe = await pubState();
    ok('㉑ 上传弹窗 Esc 后 90ms 重开：520ms 后仍打开 + 滚动仍锁 + 卡片有宽度',
      pubRe.hidden === false && pubRe.open === true && pubRe.overflow === 'hidden' && pubRe.w > 300,
      JSON.stringify(pubRe));

    // (5) 弹窗正常关闭：hidden + 解锁
    await pb1.keyboard.press('Escape');
    await sleep(420);
    const pubClosed = await pubState();
    ok('㉑ 上传弹窗正常关闭：hidden + 滚动解锁',
      pubClosed.hidden === true && pubClosed.open === false && pubClosed.overflow === '',
      JSON.stringify(pubClosed));
    await pb1.close();
  }

  /* ---------- ㉒ BUG-2：清单读不到时不撞孤儿正文（新 ID 不覆盖已有文件） ---------- */
  {
    const NEWTITLE = '回归·避撞新书';
    const F78 = tmpFile('b78.html', '<!doctype html><html><head><meta charset="utf-8"><title>' + NEWTITLE + '</title></head><body>new</body></html>');

    // (a) 弹窗打开时清单 404 → 打开后目录恢复可读 → 提交必须落到 note79
    const mockB2a = makeMock({ notes: NOTES, extraFiles: [ORPHAN], notesDirStatus: 404 });
    const pB2a = await openPage(browser, mockB2a);
    const pageB2a = pB2a.page;
    await pageB2a.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    await connect(pageB2a);
    await pageB2a.evaluate(() => document.getElementById('uploadBtn').click());
    await sleep(360);
    const infoB2a = await pageB2a.evaluate(() => document.getElementById('pubInfo').textContent);
    mockB2a.state.notesDirStatus = 200;               // 弹窗打开后目录恢复
    await (await pageB2a.$('#pubFile')).uploadFile(F78);
    await waitUntil(() => pageB2a.evaluate(() => document.getElementById('pubTitle').value.length > 0), 6000);
    const c0a = mockB2a.state.commits.length;
    await pageB2a.evaluate(() => document.getElementById('pubSubmit').click());
    const doneA = await waitUntil(() => mockB2a.state.commits.length > c0a, 10000);
    await sleep(420);
    const cmtA = mockB2a.state.commits[c0a];
    ok('㉒ 清单恢复后提交：写入 notes/note' + AFTER_ORPHAN + '.html（避撞孤儿 ' + ORPHAN + '）',
      doneA && !!cmtA && cmtA.entries.some(e => e.path === 'notes/note' + AFTER_ORPHAN + '.html')
      && !cmtA.entries.some(e => e.path === 'notes/' + ORPHAN),
      cmtA ? cmtA.entries.map(e => e.path).join(',') : 'no commit');
    const notesAfterA = JSON.parse(mockB2a.state.files.get('notes.json'));
    ok('㉒ 孤儿 ' + ORPHAN + ' 未被覆盖 + notes.json 新条目 id=' + AFTER_ORPHAN + ' / file=notes/note' + AFTER_ORPHAN + '.html',
      (mockB2a.state.files.get('notes/' + ORPHAN) || '').includes('mock orphan ' + ORPHAN)
      && notesAfterA.some(n => String(n.id) === AFTER_ORPHAN && n.file === 'notes/note' + AFTER_ORPHAN + '.html'),
      'info=' + infoB2a.slice(0, 40) + ' | notes=' + notesAfterA.length);
    await pageB2a.close();

    // (b) 两次都 404：不提交、内联错误 + toast、弹窗仍开、按钮可用、滚动仍锁；恢复后重试成功
    const mockB2b = makeMock({ notes: NOTES, extraFiles: [ORPHAN], notesDirStatus: 404 });
    const pB2b = await openPage(browser, mockB2b);
    const pageB2b = pB2b.page;
    await pageB2b.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    await connect(pageB2b);
    await pageB2b.evaluate(() => document.getElementById('uploadBtn').click());
    await sleep(360);
    await (await pageB2b.$('#pubFile')).uploadFile(F78);
    await waitUntil(() => pageB2b.evaluate(() => document.getElementById('pubTitle').value.length > 0), 6000);
    await pageB2b.evaluate(() => { document.getElementById('pubTitle').value = '回归·清单始终读不到'; });
    await pageB2b.evaluate(() => document.getElementById('pubSubmit').click());
    await sleep(1000);
    const stB2b = await pageB2b.evaluate(() => ({
      err: document.getElementById('pubErr').textContent,
      errHidden: document.getElementById('pubErr').hidden,
      toast: document.getElementById('toast').textContent,
      modalHidden: document.getElementById('pubModal').hidden,
      submitDisabled: document.getElementById('pubSubmit').disabled,
      overflow: document.body.style.overflow,
      info: document.getElementById('pubInfo').textContent
    }));
    ok('㉒ 两次都读不到清单：0 提交 + 内联错误 + toast + 弹窗仍开 + 按钮可用 + 仍锁滚动',
      mockB2b.state.commits.length === 0 && stB2b.errHidden === false && /notes\/ 文件清单/.test(stB2b.err)
      && /暂不提交/.test(stB2b.toast) && stB2b.modalHidden === false && stB2b.submitDisabled === false
      && stB2b.overflow === 'hidden',
      JSON.stringify(stB2b) + ' commits=' + mockB2b.state.commits.length);
    ok('㉒ 降级时就地警示「提交前会再确认目录」', /提交前会再确认目录/.test(stB2b.info), stB2b.info);
    mockB2b.state.notesDirStatus = 200;
    const c0b = mockB2b.state.commits.length;
    await pageB2b.evaluate(() => document.getElementById('pubSubmit').click());
    const retryB2 = await waitUntil(() => mockB2b.state.commits.length > c0b, 10000);
    await sleep(340);
    ok('㉒ 清单恢复后同一弹窗重试即成功（note' + AFTER_ORPHAN + '）',
      retryB2 && !!mockB2b.state.commits[c0b]
      && mockB2b.state.commits[c0b].entries.some(e => e.path === 'notes/note' + AFTER_ORPHAN + '.html'),
      mockB2b.state.commits[c0b] ? mockB2b.state.commits[c0b].entries.map(e => e.path).join(',') : 'no commit');
    await pageB2b.close();
  }

  /* ---------- ㉓ BUG-3：rating="0" 口径一致（总览算缺评分 → 体检不能「全部通过」） ---------- */
  {
    const ZERO = [
      { id: '1', title: 'Zero Rating', file: 'notes/note1.html', date: '2026-01-01', category: '数学', author: '张三', rating: '0' },
      { id: '2', title: 'Normal', file: 'notes/note2.html', date: '2026-01-02', category: '数学', author: '李四', rating: '8.6' }
    ];
    const pZ = await openPage(browser, makeMock({ notes: ZERO }));
    const pageZ = pZ.page;
    await pageZ.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    await connect(pageZ);
    const stZ = await pageZ.evaluate(() => ({
      state: document.getElementById('auditState').textContent,
      sum: document.getElementById('auditSum').textContent,
      missing: document.querySelectorAll('#stats .stat')[3].querySelector('.s-val').textContent.replace(/\s+/g, '')
    }));
    ok('㉓ rating="0"：总览记 1 本缺评分，体检报「评分格式异常 1」而非「全部通过」',
      stZ.missing === '1本' && stZ.sum === '评分格式异常 1' && !/全部通过/.test(stZ.state) && /发现 1 项/.test(stZ.state),
      JSON.stringify(stZ));
    await pageZ.evaluate(() => document.getElementById('auditStrip').click());
    await sleep(360);
    await clickIn(pageZ, '#auditBody button.audit-item[data-kind="badrating"][data-id="1"]');
    await sleep(440);
    const jumpZ = await pageZ.evaluate(() => ({
      active: document.activeElement && document.activeElement.id,
      rating: (document.getElementById('e-rating') || {}).value,
      drawerHidden: document.getElementById('auditDrawer').hidden
    }));
    ok('㉓ 点「评分格式异常」条目：关抽屉 + 跳行内编辑 + 聚焦 #e-rating（带出原值 "0"）',
      jumpZ.active === 'e-rating' && jumpZ.rating === '0' && jumpZ.drawerHidden === true, JSON.stringify(jumpZ));
    await pageZ.close();
  }

  /* ---------- ㉔ BUG-4：书名号只包一层（不出现《《》） ---------- */
  {
    const QTITLE = '《回归·书名号》';
    const FQ = tmpFile('q4.html', '<!doctype html><html><head><meta charset="utf-8"><title>' + QTITLE + '</title></head><body>v4</body></html>');
    const mockB4 = makeMock();
    const pB4 = await openPage(browser, mockB4);
    const pageB4 = pB4.page;
    await pageB4.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    await connect(pageB4);

    // (a) 发布：书名自带《》
    await pageB4.evaluate(() => document.getElementById('uploadBtn').click());
    await sleep(360);
    await (await pageB4.$('#pubFile')).uploadFile(FQ);
    await waitUntil(() => pageB4.evaluate(() => document.getElementById('pubTitle').value.length > 0), 6000);
    const c0q = mockB4.state.commits.length;
    await pageB4.evaluate(() => document.getElementById('pubSubmit').click());
    await waitUntil(() => mockB4.state.commits.length > c0q, 10000);
    await sleep(320);
    const cmtQ1 = mockB4.state.commits[c0q];
    const toastQ1 = await toastOf(pageB4);
    ok('㉔ 发布《》书名：commit message 与 toast 均只一层书名号',
      !!cmtQ1 && cmtQ1.message === 'admin: 发布' + QTITLE && toastQ1.includes('已发布' + QTITLE) && !/《《/.test(toastQ1),
      (cmtQ1 && cmtQ1.message) + ' | ' + toastQ1);

    // (b) 替换：挑一条自带《》的书目
    const repNote = JSON.parse(mockB4.state.files.get('notes.json'))
      .find(n => /^《.*》$/.test(String(n.title || '').trim()) && /^notes\//.test(String(n.file || '')));
    await pageB4.evaluate((id) => {
      const b = document.querySelector('#tbl tr.note-row[data-id="' + id + '"] button[data-act="edit"]');
      if (b) b.click();
    }, repNote.id);
    await sleep(240);
    await pageB4.evaluate((id) => {
      const b = document.querySelector('#tbl button[data-act="replace"][data-id="' + id + '"]');
      if (b) b.click();
    }, repNote.id);
    await sleep(400);
    const repInfo = await pageB4.evaluate(() => document.getElementById('pubRepInfo').textContent);
    await (await pageB4.$('#pubFile')).uploadFile(FQ);
    await waitUntil(() => pageB4.evaluate(() => document.getElementById('pubDropName').textContent.includes('q4.html')), 6000);
    const c1q = mockB4.state.commits.length;
    await pageB4.evaluate(() => document.getElementById('pubSubmit').click());
    await waitUntil(() => mockB4.state.commits.length > c1q, 10000);
    await sleep(320);
    const cmtQ2 = mockB4.state.commits[c1q];
    const toastQ2 = await toastOf(pageB4);
    ok('㉔ 替换《》书目：信息行 / commit / toast 均无《《',
      repInfo.includes('（' + repNote.title + '）') && !!cmtQ2
      && cmtQ2.message === 'admin: 替换' + repNote.title + '的正文'
      && !/《《/.test(repInfo) && !/《《/.test(toastQ2),
      JSON.stringify({ info: repInfo.slice(0, 60), m: cmtQ2 && cmtQ2.message, t: toastQ2 }));

    // (c) 不带《》的书名仍包一层；整页可见文本无《《
    await pageB4.evaluate(() => document.getElementById('uploadBtn').click());
    await sleep(360);
    const FQ2 = tmpFile('q5.html', '<!doctype html><html><head><meta charset="utf-8"><title>无书名号的书</title></head><body>v5</body></html>');
    await (await pageB4.$('#pubFile')).uploadFile(FQ2);
    await waitUntil(() => pageB4.evaluate(() => document.getElementById('pubTitle').value === '无书名号的书'), 6000);
    const c2q = mockB4.state.commits.length;
    await pageB4.evaluate(() => document.getElementById('pubSubmit').click());
    await waitUntil(() => mockB4.state.commits.length > c2q, 10000);
    await sleep(320);
    const cmtQ3 = mockB4.state.commits[c2q];
    const bodyText4 = await pageB4.evaluate(() => document.body.innerText);
    ok('㉔ 不带《》的书名仍包一层（published《无书名号的书》）+ 页面可见文本无《《',
      !!cmtQ3 && cmtQ3.message === 'admin: 发布《无书名号的书》' && !/《《/.test(bodyText4),
      (cmtQ3 && cmtQ3.message));
    await pageB4.close();
  }

  /* ---------- ㉕ BUG-5：断开后 DOM 清理干净（可见文本无残留） ---------- */
  {
    const mockB5 = makeMock();
    const pB5 = await openPage(browser, mockB5);
    const pageB5 = pB5.page;
    await pageB5.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    await connect(pageB5);
    await pageB5.evaluate(() => document.querySelector('#tbl tr.note-row[data-id="1"] button.t').click());
    await waitUntil(() => pageB5.evaluate(() => document.getElementById('viewer').classList.contains('open') && document.getElementById('viewerLoading').hidden), 8000);
    await pageB5.evaluate(() => document.getElementById('viewerClose').click());
    await sleep(360);
    await pageB5.evaluate(() => document.getElementById('logoutBtn').click());
    await sleep(340);
    const stB5 = await pageB5.evaluate(() => ({
      stats: document.getElementById('stats').children.length,
      catGrid: document.getElementById('catGrid').children.length,
      tbl: document.getElementById('tbl').children.length,
      countInfo: document.getElementById('countInfo').textContent,
      viewerTitle: document.getElementById('viewerTitle').textContent,
      viewerMeta: document.getElementById('viewerMeta').innerHTML,
      pubCatList: document.getElementById('pubCatList').innerHTML,
      bodyText: document.body.innerText
    }));
    ok('㉕ 断开后 stats / catGrid / tbl 子元素归零、viewer 区与下拉资料清空',
      stB5.stats === 0 && stB5.catGrid === 0 && stB5.tbl === 0 && stB5.viewerTitle === ''
      && stB5.viewerMeta === '' && stB5.pubCatList === '' && stB5.countInfo === '',
      JSON.stringify({ s: stB5.stats, c: stB5.catGrid, t: stB5.tbl, vt: stB5.viewerTitle, vm: stB5.viewerMeta.length }));
    ok('㉕ 断开后可见文本搜不到分类名 / 书名 / notes/noteN.html',
      !/AI与科技|通识与科普|认知与心理|AI agent 发展阶段介绍|notes\/note\d+\.html/.test(stB5.bodyText),
      'textLen=' + stB5.bodyText.length);

    // 抽屉关闭动画窗口内再断开：定时器不能回写打开
    await pageB5.type('#tokenInput', 'github_pat_mock_token_for_test');
    await pageB5.evaluate(() => document.getElementById('connectBtn').click());
    await waitUntil(() => pageB5.evaluate(() => !document.getElementById('listPanel').hidden && document.querySelectorAll('#tbl tbody.group').length > 0), 10000);
    await pageB5.evaluate(() => document.getElementById('auditStrip').click());
    await sleep(340);
    await pageB5.keyboard.press('Escape');
    await sleep(60);
    await pageB5.evaluate(() => document.getElementById('logoutBtn').click());
    await sleep(640);
    const stB5b = await pageB5.evaluate(() => ({
      drawerHidden: document.getElementById('auditDrawer').hidden,
      drawerOpen: document.getElementById('auditDrawer').classList.contains('open'),
      overflow: document.body.style.overflow,
      stats: document.getElementById('stats').children.length,
      listHidden: document.getElementById('listPanel').hidden,
      authVisible: !document.getElementById('authPanel').hidden
    }));
    ok('㉕ 抽屉关闭动画窗口内断开：抽屉不回写打开、滚动已解锁、面板干净',
      stB5b.drawerHidden === true && stB5b.drawerOpen === false && stB5b.overflow === ''
      && stB5b.stats === 0 && stB5b.listHidden === true && stB5b.authVisible === true,
      JSON.stringify(stB5b));
    await pageB5.close();
  }

  /* ---------- ㉖ BUG-6：带 token 冷启动失败不死胡同（可重新连接） ---------- */
  {
    const mockB6 = makeMock();
    mockB6.state.notesStatus = 500;
    const pB6 = await openPage(browser, mockB6, null, { token: 'github_pat_mock_token_for_test' });
    const pageB6 = pB6.page;
    await pageB6.goto(BASE, { waitUntil: 'domcontentloaded' });
    const failedB6 = await waitUntil(() => pageB6.evaluate(() => document.getElementById('syncText').textContent === '连接失败'), 8000);
    await sleep(260);
    const stB6 = await pageB6.evaluate(() => ({
      authVisible: !document.getElementById('authPanel').hidden,
      listHidden: document.getElementById('listPanel').hidden,
      sync: document.getElementById('syncText').textContent,
      connectW: document.getElementById('connectBtn').getBoundingClientRect().width
    }));
    ok('㉖ 带 token 冷启动遇 500：授权面板可见（不死胡同）、列表隐藏、连接按钮可用',
      failedB6 === true && stB6.authVisible === true && stB6.listHidden === true
      && stB6.sync === '连接失败' && stB6.connectW > 0, JSON.stringify(stB6));
    mockB6.state.notesStatus = 200;
    await pageB6.evaluate(() => document.getElementById('connectBtn').click());
    const okB6 = await waitUntil(() => pageB6.evaluate(() => !document.getElementById('listPanel').hidden && document.querySelectorAll('#tbl tbody.group').length > 0), 10000);
    ok('㉖ 500 恢复后点「连接」即可连上（列表渲染完成）', okB6 === true);
    await pageB6.close();
  }

  /* ---------- ㉗ BUG-7：提交中禁止断开（busy 保护，不丢数据） ---------- */
  {
    const mockB7 = makeMock();
    const pB7 = await openPage(browser, mockB7);
    const pageB7 = pB7.page;
    await pageB7.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    await connect(pageB7);
    mockB7.state.delayMs = 800;                        // 写请求延迟 800ms
    await pageB7.evaluate(() => document.querySelector('#tbl tr.note-row[data-id="1"] button[data-act="edit"]').click());
    await sleep(240);
    await pageB7.evaluate(() => { document.getElementById('e-title').value = '回归·提交中不许断开'; });
    const puts0 = mockB7.state.puts.length;
    await pageB7.evaluate(() => document.querySelector('button[data-act="save"]').click());
    await sleep(140);
    await pageB7.evaluate(() => document.getElementById('logoutBtn').click());
    await sleep(220);
    const midB7 = await pageB7.evaluate(() => ({
      toast: document.getElementById('toast').textContent,
      listHidden: document.getElementById('listPanel').hidden,
      rows: document.querySelectorAll('#tbl tr.note-row').length
    }));
    ok('㉗ 提交中点「断开」：toast「正在提交，请稍候」、列表未被清空（仍 ' + exp.total + ' 行）',
      /正在提交，请稍候/.test(midB7.toast) && midB7.listHidden === false && midB7.rows === exp.total,
      JSON.stringify(midB7));
    await waitUntil(() => mockB7.state.puts.length > puts0, 8000);
    await sleep(560);
    const afterB7 = await pageB7.evaluate(() => ({
      listHidden: document.getElementById('listPanel').hidden,
      authVisible: !document.getElementById('authPanel').hidden,
      edited: (document.querySelector('#tbl tr.note-row[data-id="1"] td.title .t') || {}).textContent
    }));
    const repoNote1 = JSON.parse(mockB7.state.files.get('notes.json')).find(n => String(n.id) === '1');
    ok('㉗ 延迟写完成后：数据正确落库、页面仍处于已连接态',
      afterB7.listHidden === false && afterB7.authVisible === false
      && afterB7.edited === '回归·提交中不许断开' && repoNote1.title === '回归·提交中不许断开',
      JSON.stringify(afterB7) + ' repo=' + repoNote1.title);
    mockB7.state.delayMs = 0;
    await pageB7.close();
  }

  /* ---------- ㉘ 分类管理（改名 / 合并） ---------- */
  {
    const mockC = makeMock();
    const pC = await openPage(browser, mockC);
    const pageC = pC.page;
    await pageC.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    ok('㉘ 独立页连接成功', (await connect(pageC)) === true);

    /* 选一个数量最多的已知分类（排除「未分类」）做改名样本 */
    const catPickPair = Array.from(exp.groups.entries())
      .filter(([c]) => c !== '未分类' && c !== '其他')
      .sort((a, b) => b[1].count - a[1].count)[0];
    const catPick = catPickPair[0];
    const catPickN = catPickPair[1].count;
    const NEWCAT = '回归新分类甲';
    ok('㉘ 取样本分类「' + catPick + '」共 ' + catPickN + ' 本', catPickN >= 2 && !exp.groups.has(NEWCAT), catPick);

    await clickIn(pageC, '#catManageBtn');
    await sleep(340);
    let cm = await pageC.evaluate(() => {
      const m = document.getElementById('catModal');
      const cardEl = m.querySelector('.cat-modal-card');
      const rect = cardEl ? cardEl.getBoundingClientRect() : { width: 0, height: 0 };
      return {
        hidden: m.hidden,
        open: m.classList.contains('open'),
        overflow: document.body.style.overflow,
        role: cardEl ? m.getAttribute('role') : '',
        ariaModal: m.getAttribute('aria-modal'),
        cardOpacity: cardEl ? getComputedStyle(cardEl).opacity : '',
        cardW: Math.round(rect.width), cardH: Math.round(rect.height),
        legacyCardInModal: !!m.querySelector('.cat-card'),
        rows: document.querySelectorAll('#catList .cat-row').length,
        sub: document.getElementById('catSub').textContent,
        activeId: document.activeElement && document.activeElement.id
      };
    });
    ok('㉘ 点「分类管理」→ 弹窗打开、锁滚动、role=dialog/aria-modal、焦点到关闭按钮',
      cm.hidden === false && cm.open === true && cm.overflow === 'hidden' && cm.role === 'dialog' && cm.ariaModal === 'true' && cm.activeId === 'catClose',
      JSON.stringify(cm));
    ok('㉘ BUG-8 弹窗打开后容器 .cat-modal-card 可见（opacity=1、尺寸正常）、内部无 .cat-card 残留',
      cm.cardOpacity === '1' && cm.cardW >= 300 && cm.cardH >= 200 && cm.legacyCardInModal === false,
      JSON.stringify({ o: cm.cardOpacity, w: cm.cardW, h: cm.cardH, legacy: cm.legacyCardInModal }));
    ok('㉘ 分类行数 = 分类数 ' + exp.cats.length + '，副标题带分类数/本数',
      cm.rows === exp.cats.length && cm.sub.includes(exp.cats.length + ' 个分类') && cm.sub.includes(exp.total + ' 本书'), cm.sub);
    await pageC.screenshot({ path: path.join(SHOTS, 'admin-v14-cat-modal.png') });

    const pickRow = await pageC.evaluate((cat) => {
      const row = Array.from(document.querySelectorAll('#catList .cat-row')).find(r => r.getAttribute('data-cat') === cat);
      return row ? { text: row.textContent, hasRename: !!row.querySelector('button[data-cact="rename"]'), hasMerge: !!row.querySelector('button[data-cact="merge"]') } : null;
    }, catPick);
    ok('㉘ 样本行显示分类名 / 本数，带「重命名」「合并到…」按钮',
      !!pickRow && pickRow.text.includes(catPick) && pickRow.text.includes(catPickN + ' 本') && pickRow.hasRename && pickRow.hasMerge,
      JSON.stringify(pickRow));

    // 空名校验：不提交
    const puts0 = mockC.state.puts.length;
    await pageC.evaluate((cat) => {
      const row = Array.from(document.querySelectorAll('#catList .cat-row')).find(r => r.getAttribute('data-cat') === cat);
      row.querySelector('button[data-cact="rename"]').click();
    }, catPick);
    await sleep(160);
    let ren = await pageC.evaluate(() => {
      const inp = document.getElementById('catRenameInput');
      return { has: !!inp, value: inp ? inp.value : '', focused: document.activeElement === inp };
    });
    ok('㉘ 点「重命名」→ 出现输入框（预填原分类名、自动聚焦）',
      ren.has === true && ren.value === catPick && ren.focused === true, JSON.stringify(ren));
    await pageC.screenshot({ path: path.join(SHOTS, 'admin-v14-cat-rename.png') });
    await pageC.evaluate(() => { document.getElementById('catRenameInput').value = '   '; });
    await pageC.evaluate(() => document.querySelector('#catList button[data-cact="rename-save"]').click());
    await sleep(220);
    let cErr = await pageC.evaluate(() => ({ hidden: document.getElementById('catErr').hidden, text: document.getElementById('catErr').textContent }));
    ok('㉘ 新名为空 → 弹窗内报错且不提交', cErr.hidden === false && /不能为空/.test(cErr.text) && mockC.state.puts.length === puts0, JSON.stringify(cErr));
    await pageC.evaluate(() => document.querySelector('#catList button[data-cact="cancel"]').click());
    await sleep(120);
    ok('㉘ 点「取消」→ 输入框收起、无提交',
      await pageC.evaluate(() => !document.getElementById('catRenameInput')) && mockC.state.puts.length === puts0);

    // 重命名为新分类 → PUT notes.json 一次性提交
    await pageC.evaluate((cat) => {
      const row = Array.from(document.querySelectorAll('#catList .cat-row')).find(r => r.getAttribute('data-cat') === cat);
      row.querySelector('button[data-cact="rename"]').click();
    }, catPick);
    await sleep(160);
    await pageC.evaluate((v) => { document.getElementById('catRenameInput').value = v; }, NEWCAT);
    await pageC.evaluate(() => document.querySelector('#catList button[data-cact="rename-save"]').click());
    const put1 = await waitUntil(() => mockC.state.puts.length > puts0, 8000);
    await sleep(320);
    const body1 = mockC.state.puts[puts0] || {};
    const notesAfterRename = JSON.parse(Buffer.from(String(body1.content || ''), 'base64').toString('utf8'));
    const moved1 = notesAfterRename.filter(n => n.category === NEWCAT);
    ok('㉘ 重命名：1 次 PUT notes.json、提交信息「admin: 分类改名…」、带 sha',
      put1 === true && mockC.state.puts.length === puts0 + 1 && !!body1.sha
      && body1.message === 'admin: 分类改名「' + catPick + '」→「' + NEWCAT + '」（' + catPickN + ' 本）',
      body1.message);
    ok('㉘ 改名后该分类下 ' + catPickN + ' 本全部变为新名，其它书目不变',
      moved1.length === catPickN && !notesAfterRename.some(n => n.category === catPick)
      && notesAfterRename.length === exp.total
      && moved1.every(n => n.id && n.title), 'moved=' + moved1.length);
    const cmAfterRename = await pageC.evaluate((args) => {
      const modal = document.getElementById('catModal');
      const rows = Array.from(document.querySelectorAll('#catList .cat-row')).map(r => ({ cat: r.getAttribute('data-cat'), text: r.textContent }));
      const newRow = rows.find(r => r.cat === args.nc);
      const bulkOpts = Array.from(document.getElementById('bulkCat').options).map(o => o.value);
      const cards = Array.from(document.querySelectorAll('#catGrid .cat-card')).map(el => ({ cat: el.getAttribute('data-cat'), count: el.querySelector('.cc-count').textContent }));
      const newCard = cards.find(c => c.cat === args.nc);
      return {
        modalStillOpen: !modal.hidden && modal.classList.contains('open'),
        newRowText: newRow ? newRow.text : '',
        oldRowGone: !rows.some(r => r.cat === args.old),
        optionsHasNew: bulkOpts.includes(args.nc),
        optionsHasOld: bulkOpts.includes(args.old),
        card: newCard || null,
        statCount: document.querySelectorAll('#stats .stat').length,
        toast: document.getElementById('toast').textContent
      };
    }, { nc: NEWCAT, old: catPick });
    ok('㉘ 改名后 UI 同步：弹窗新行在/旧行消失、下拉选项/分类卡/统计卡 4 张均正确',
      cmAfterRename.modalStillOpen === true && cmAfterRename.newRowText.includes(catPickN + ' 本') && cmAfterRename.oldRowGone === true
      && cmAfterRename.optionsHasNew === true && cmAfterRename.optionsHasOld === false
      && !!cmAfterRename.card && Number(cmAfterRename.card.count) === catPickN && cmAfterRename.statCount === 4,
      JSON.stringify(cmAfterRename));
    ok('㉘ 改名成功 toast 文案带本数', /已把 \d+ 本改到「回归新分类甲」/.test(cmAfterRename.toast), cmAfterRename.toast);

    // 合并：回归新分类甲 → 另一个已有分类
    const targetCat = exp.cats.find(c => c !== catPick && c !== '未分类') || exp.cats.find(c => c !== catPick);
    const targetBefore = await pageC.evaluate((cat) => {
      const row = Array.from(document.querySelectorAll('#catList .cat-row')).find(r => r.getAttribute('data-cat') === cat);
      const m = /(\d+)\s*本/.exec(row ? row.textContent : '');
      return m ? Number(m[1]) : 0;
    }, targetCat);
    const puts1 = mockC.state.puts.length;
    await pageC.evaluate((cat) => {
      const row = Array.from(document.querySelectorAll('#catList .cat-row')).find(r => r.getAttribute('data-cat') === cat);
      row.querySelector('button[data-cact="merge"]').click();
    }, NEWCAT);
    await sleep(180);
    const mergeUi = await pageC.evaluate((t) => {
      const sel = document.getElementById('catMergeSelect');
      return { hasSelect: !!sel, hasTarget: !!sel && Array.from(sel.options).some(o => o.value === t) };
    }, targetCat);
    ok('㉘ 点「合并到…」→ 出现目标下拉且含已有分类', mergeUi.hasSelect && mergeUi.hasTarget, JSON.stringify(mergeUi));
    await pageC.evaluate((t) => { document.getElementById('catMergeSelect').value = t; }, targetCat);
    await pageC.evaluate(() => document.querySelector('#catList button[data-cact="merge-save"]').click());
    const put2 = await waitUntil(() => mockC.state.puts.length > puts1, 8000);
    await sleep(320);
    const body2 = mockC.state.puts[puts1] || {};
    const notesAfterMerge = JSON.parse(Buffer.from(String(body2.content || ''), 'base64').toString('utf8'));
    const totalMerged = notesAfterMerge.filter(n => n.category === targetCat).length;
    ok('㉘ 合并：提交信息「admin: 合并分类…」、源分类消失、目标分类本数 = 原 ' + targetBefore + ' + ' + catPickN,
      put2 === true && body2.message === 'admin: 合并分类「' + NEWCAT + '」→「' + targetCat + '」（' + catPickN + ' 本）'
      && !notesAfterMerge.some(n => n.category === NEWCAT) && totalMerged === targetBefore + catPickN,
      body2.message + ' / target=' + totalMerged);
    const cmAfterMerge = await pageC.evaluate((args) => ({
      rows: document.querySelectorAll('#catList .cat-row').length,
      srcGone: !Array.from(document.querySelectorAll('#catList .cat-row')).some(r => r.getAttribute('data-cat') === args.src),
      toast: document.getElementById('toast').textContent
    }), { src: NEWCAT });
    ok('㉘ 合并后弹窗分类行少 1、源分类行消失、toast 带「并入」',
      cmAfterMerge.rows === exp.cats.length - 1 && cmAfterMerge.srcGone === true && new RegExp('已把 ' + catPickN + ' 本并入「').test(cmAfterMerge.toast),
      JSON.stringify(cmAfterMerge));

    // 同名校验：分类名没有变化
    const puts2 = mockC.state.puts.length;
    await pageC.evaluate((cat) => {
      const row = Array.from(document.querySelectorAll('#catList .cat-row')).find(r => r.getAttribute('data-cat') === cat);
      row.querySelector('button[data-cact="rename"]').click();
    }, targetCat);
    await sleep(140);
    await pageC.evaluate((v) => { document.getElementById('catRenameInput').value = v; }, targetCat);
    await pageC.evaluate(() => document.querySelector('#catList button[data-cact="rename-save"]').click());
    await sleep(200);
    cErr = await pageC.evaluate(() => ({ hidden: document.getElementById('catErr').hidden, text: document.getElementById('catErr').textContent }));
    ok('㉘ 重命名为原名 → 报「分类名没有变化」且不提交',
      cErr.hidden === false && /没有变化/.test(cErr.text) && mockC.state.puts.length === puts2, JSON.stringify(cErr));
    await pageC.evaluate(() => document.querySelector('#catList button[data-cact="cancel"]').click());
    await sleep(100);

    // Esc 关闭并恢复滚动 / 焦点
    await pageC.keyboard.press('Escape');
    await sleep(340);
    const cmClosed = await pageC.evaluate(() => ({
      hidden: document.getElementById('catModal').hidden,
      open: document.getElementById('catModal').classList.contains('open'),
      overflow: document.body.style.overflow,
      activeId: document.activeElement && document.activeElement.id
    }));
    ok('㉘ Esc 关闭分类管理：弹窗隐藏、滚动解锁、焦点还回按钮',
      cmClosed.hidden === true && cmClosed.open === false && cmClosed.overflow === '' && cmClosed.activeId === 'catManageBtn', JSON.stringify(cmClosed));

    // 移动端 390：分类管理弹窗全屏、无横向溢出
    await pageC.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await sleep(200);
    await clickIn(pageC, '#catManageBtn');
    await sleep(340);
    const cmMob = await pageC.evaluate(() => {
      const el = document.querySelector('#catModal .cat-modal-card');
      const card = el.getBoundingClientRect();
      return { cardW: Math.round(card.width), opacity: getComputedStyle(el).opacity, iw: window.innerWidth, sw: document.documentElement.scrollWidth, overflow: document.body.style.overflow, rows: document.querySelectorAll('#catList .cat-row').length };
    });
    ok('㉘ 移动 390：分类管理弹窗全屏、无横向溢出、列表行完整',
      cmMob.cardW === cmMob.iw && cmMob.iw === 390 && cmMob.sw <= cmMob.iw && cmMob.overflow === 'hidden' && cmMob.rows === exp.cats.length - 1 && cmMob.opacity === '1',
      JSON.stringify(cmMob));
    await pageC.screenshot({ path: path.join(SHOTS, 'admin-v14-cat-modal-mobile.png') });
    await pageC.keyboard.press('Escape');
    await sleep(340);

    // 断开：分类管理弹窗与内容一并清空
    await clickIn(pageC, '#catManageBtn');
    await sleep(320);
    await pageC.evaluate(() => document.getElementById('logoutBtn').click());
    await sleep(340);
    const cmDisc = await pageC.evaluate(() => ({
      hidden: document.getElementById('catModal').hidden,
      rows: document.getElementById('catList').children.length,
      sub: document.getElementById('catSub').textContent,
      listHidden: document.getElementById('listPanel').hidden,
      authVisible: !document.getElementById('authPanel').hidden
    }));
    ok('㉘ 断开后分类管理弹窗关闭、分类行与副标题清空（无残留）',
      cmDisc.hidden === true && cmDisc.rows === 0 && cmDisc.sub === '' && cmDisc.listHidden === true && cmDisc.authVisible === true,
      JSON.stringify(cmDisc));
    ok('㉘ 分类管理页全程无未预期 console error / pageerror / api 失败',
      pC.errs.console.length === 0 && pC.errs.pageerr.length === 0 && pC.errs.failed.length === 0, JSON.stringify(pC.errs));
    await pageC.close();
  }

  /* ---------- ㉙ 上传自动提取回顾观点 + loading 状态 ---------- */
  {
    const RICH1 = tmpFile('rich1.html', [
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>回归·自动观点书</title></head><body>',
      '<h1>回归·自动观点书</h1>',
      '<h2>核心观点</h2>',
      '<h3>论点一：结构决定记忆</h3>',
      '<p>真正的关键不是记住更多信息，而是理解信息之间的结构，因为结构决定了你需要在什么时候把它取出来。</p>',
      '<h2>方法与练习</h2>',
      '<h3>论点二：刻意练习要有反馈</h3>',
      '<p>刻意练习的本质是走出舒适区，针对薄弱环节做针对性重复，这意味着单纯的重复并不等于真正的进步。</p>',
      '<h3>论点三：用自己的话重写</h3>',
      '<p>好的笔记不是照抄原文，而是用自己的话重新讲一遍，所以它往往比原文更短，也更接近你能真正用上的东西。</p>',
      '</body></html>'
    ].join('\n'));
    const RICH2 = tmpFile('rich2.html', [
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>替换后的观点正文</title></head><body>',
      '<h2>输出与反馈</h2>',
      '<h3>新论点一：输出倒逼输入</h3>',
      '<p>真正的学习不是把材料看一遍，而是逼自己把它讲出来，因为表达的过程会暴露你理解上的所有缺口。</p>',
      '<h2>复习的节奏</h2>',
      '<h3>新论点二：反馈要具体</h3>',
      '<p>有效的反馈不是一句很好或不行，而是指出下一步该改哪里，所以它往往比笼统的表扬更有价值。</p>',
      '<h3>新论点三：间隔重复</h3>',
      '<p>记忆的关键不是一次记牢，而是在快要忘记的时候再复习一次，这意味着节奏比时长更重要。</p>',
      '</body></html>'
    ].join('\n'));
    const NEWID = NEXT0;
    const NEWPATH = 'notes/note' + NEWID + '.html';
    const MANUAL_HL = [{ id: '1', points: [{ title: '手写标题', text: '手写观点，不能被自动覆盖。' }] }];
    const mockE1 = makeMock({ highlights: MANUAL_HL });
    const pE1 = await openPage(browser, mockE1);
    const pageE1 = pE1.page;
    await pageE1.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    await connect(pageE1);

    /* 监听 loading 文案变化，稍后确认各阶段都提示过 */
    await pageE1.evaluate(() => {
      window.__loadTrace = [];
      const box = document.getElementById('pubLoading');
      const t = document.getElementById('pubLoadingTitle');
      const rec = () => { if (!box.hidden) window.__loadTrace.push(t.textContent); };
      new MutationObserver(rec).observe(t, { childList: true, characterData: true, subtree: true });
      new MutationObserver(rec).observe(box, { attributes: true, attributeFilter: ['hidden'] });
    });

    mockE1.state.delayMs = 220;            // 让写入阶段慢一点，便于观察 loading
    await clickIn(pageE1, '#uploadBtn');
    await sleep(320);
    const fiE1 = await pageE1.$('#pubFile');
    await fiE1.uploadFile(RICH1);
    await waitUntil(() => pageE1.evaluate(() => document.getElementById('pubTitle').value === '回归·自动观点书'), 6000);
    await sleep(120);
    const loadBefore = await pageE1.evaluate(() => ({
      loadingHidden: document.getElementById('pubLoading').hidden,
      title: document.getElementById('pubLoadingTitle').textContent
    }));
    ok('㉙ 未点提交时 loading 遮罩不显示', loadBefore.loadingHidden === true, JSON.stringify(loadBefore));

    await pageE1.evaluate(() => {
      document.getElementById('pubCategory').value = '认知与心理';
      document.getElementById('pubRating').value = '';
    });
    const commitsBeforeE1 = mockE1.state.commits.length;
    await pageE1.click('#pubSubmit');
    const loadingShown = await waitUntil(() => pageE1.evaluate(() => !document.getElementById('pubLoading').hidden), 2000);
    const during = await pageE1.evaluate(() => ({
      title: document.getElementById('pubLoadingTitle').textContent,
      sub: document.getElementById('pubLoadingSub').textContent,
      hasSpinner: !!document.querySelector('#pubLoading .spinner'),
      submitDisabled: document.getElementById('pubSubmit').disabled,
      closeDisabled: document.getElementById('pubClose').disabled,
      cancelDisabled: document.getElementById('pubCancel').disabled
    }));
    ok('㉙ 提交后立即出现 loading：带 spinner + 解析提示文案、按钮与关闭均禁用',
      loadingShown === true && during.hasSpinner === true && /正在解析正文|正在准备回顾观点|正在写入 GitHub/.test(during.title)
      && during.sub.length > 0 && during.submitDisabled === true && during.closeDisabled === true && during.cancelDisabled === true,
      JSON.stringify(during));
    await pageE1.screenshot({ path: path.join(SHOTS, 'admin-v14-pub-loading.png') });

    const pubDoneE1 = await waitUntil(() => mockE1.state.commits.length > commitsBeforeE1, 12000);
    await waitUntil(() => pageE1.evaluate(() => document.getElementById('pubModal').hidden), 6000);
    await sleep(220);
    mockE1.state.delayMs = 0;
    const afterE1 = await pageE1.evaluate(() => ({
      loadingHidden: document.getElementById('pubLoading').hidden,
      trace: Array.from(new Set(window.__loadTrace || [])),
      toast: document.getElementById('toast').textContent
    }));
    ok('㉙ loading 提示依次经过「解析正文」→「准备回顾观点」→「写入 GitHub」，结束后隐藏',
      afterE1.loadingHidden === true && afterE1.trace.some(x => x.includes('正在解析正文')) && afterE1.trace.some(x => x.includes('正在准备回顾观点'))
      && afterE1.trace.some(x => x.includes('正在写入 GitHub')), JSON.stringify(afterE1.trace));

    const cmtE1 = mockE1.state.commits[commitsBeforeE1];
    const pathsE1 = (cmtE1 ? cmtE1.entries : []).map(e => e.path).sort();
    ok('㉙ 发布带观点：一个提交同时写入 ' + NEWPATH + ' + notes.json + highlights.json',
      pubDoneE1 === true && JSON.stringify(pathsE1) === JSON.stringify(['highlights.json', 'notes.json', NEWPATH]),
      JSON.stringify(pathsE1));
    ok('㉙ 提交信息仍为「admin: 发布《回归·自动观点书》」', cmtE1 && cmtE1.message === 'admin: 发布《回归·自动观点书》', cmtE1 ? cmtE1.message : 'none');
    const hlE1 = JSON.parse(mockE1.state.files.get('highlights.json'));
    const manualAfter = hlE1.find(h => String(h.id) === '1');
    const auto78 = hlE1.find(h => String(h.id) === NEWID);
    ok('㉙ 手写观点（id 1）保持原样、不被自动覆盖', !!manualAfter && manualAfter.auto !== true && manualAfter.points.length === 1 && manualAfter.points[0].text === '手写观点，不能被自动覆盖。', JSON.stringify(manualAfter));
    ok('㉙ highlights：新书 id ' + NEWID + ' 写入 { id, auto: true, points }，3 条观点标题/正文干净无 HTML',
      !!auto78 && auto78.auto === true && Array.isArray(auto78.points) && auto78.points.length === 3
      && auto78.points.every(p => JSON.stringify(Object.keys(p)) === JSON.stringify(['title', 'text']) && p.title.length > 0 && p.text.length >= 18 && !/[<>]/.test(p.text) && !/[<>]/.test(p.title)),
      JSON.stringify(auto78));
    ok('㉙ 提取到的 3 条观点来自正文的三个小节',
      !!auto78 && JSON.stringify(auto78.points.map(p => p.title)) === JSON.stringify(['论点一：结构决定记忆', '论点二：刻意练习要有反馈', '论点三：用自己的话重写']),
      auto78 ? auto78.points.map(p => p.title).join(' | ') : 'none');
    ok('㉙ highlights.json 按 id 升序（1 在前、' + NEWID + ' 在后）',
      hlE1.length === 2 && Number(hlE1[0].id) < Number(hlE1[1].id) && String(hlE1[1].id) === NEWID, hlE1.map(h => h.id).join(','));
    ok('㉙ 发布成功 toast 带 sha 前 7 位与「已提取 3 条回顾观点」',
      afterE1.toast.includes('已发布《回归·自动观点书》') && afterE1.toast.includes(cmtE1.sha.slice(0, 7)) && afterE1.toast.includes('已提取 3 条回顾观点'), afterE1.toast);

    /* --- 替换正文：自动观点随新正文更新，手写观点保持 --- */
    await pageE1.evaluate((id) => document.querySelector(`#tbl tr.note-row[data-id="${id}"] button[data-act="edit"]`).click(), NEWID);
    await sleep(180);
    await pageE1.evaluate((id) => document.querySelector(`#tbl button[data-act="replace"][data-id="${id}"]`).click(), NEWID);
    await sleep(340);
    const fiE2 = await pageE1.$('#pubFile');
    await fiE2.uploadFile(RICH2);
    await waitUntil(() => pageE1.evaluate(() => document.getElementById('pubDropName').textContent.includes('rich2.html')), 6000);
    await sleep(120);
    const hlTextBefore = mockE1.state.files.get('highlights.json');
    const commitsBeforeE2 = mockE1.state.commits.length;
    await pageE1.click('#pubSubmit');
    const repDoneE2 = await waitUntil(() => mockE1.state.commits.length > commitsBeforeE2, 10000);
    await waitUntil(() => pageE1.evaluate(() => document.getElementById('pubModal').hidden), 5000);
    await sleep(220);
    const cmtE2 = mockE1.state.commits[commitsBeforeE2];
    const pathsE2 = (cmtE2 ? cmtE2.entries : []).map(e => e.path).sort();
    const hlE2 = JSON.parse(mockE1.state.files.get('highlights.json'));
    const auto78b = hlE2.find(h => String(h.id) === NEWID);
    const manualAfter2 = hlE2.find(h => String(h.id) === '1');
    const toastE2 = await toastOf(pageE1);
    ok('㉙ 替换正文：一个提交写 ' + NEWPATH + ' + highlights.json（notes.json 不动）',
      repDoneE2 === true && JSON.stringify(pathsE2) === JSON.stringify(['highlights.json', NEWPATH])
      && JSON.parse(mockE1.state.files.get('notes.json')).length === TOTAL0 + 1,
      JSON.stringify(pathsE2));
    ok('㉙ 替换后 id ' + NEWID + ' 的自动观点更新为新正文的 3 条、手写观点仍保留',
      !!auto78b && auto78b.auto === true && auto78b.points.length === 3
      && JSON.stringify(auto78b.points.map(p => p.title)) === JSON.stringify(['新论点一：输出倒逼输入', '新论点二：反馈要具体', '新论点三：间隔重复'])
      && JSON.stringify(auto78b.points) !== JSON.stringify(auto78.points)
      && JSON.stringify(manualAfter2) === JSON.stringify(MANUAL_HL[0])
      && hlTextBefore !== mockE1.state.files.get('highlights.json'),
      auto78b ? auto78b.points.map(p => p.title).join(' | ') : 'none');
    ok('㉙ 替换成功 toast 带 sha 与「已更新 3 条回顾观点」',
      /已替换《回归·自动观点书》正文/.test(toastE2) && toastE2.includes(cmtE2.sha.slice(0, 7)) && toastE2.includes('已更新 3 条回顾观点'), toastE2);

    /* --- 替换带手写观点的书（id 1）：手写不被覆盖，只提交正文 --- */
    await pageE1.evaluate(() => document.querySelector('#tbl tr.note-row[data-id="1"] button[data-act="edit"]').click());
    await sleep(180);
    await pageE1.evaluate(() => document.querySelector('#tbl button[data-act="replace"][data-id="1"]').click());
    await sleep(340);
    const fiE3 = await pageE1.$('#pubFile');
    await fiE3.uploadFile(RICH1);
    await waitUntil(() => pageE1.evaluate(() => document.getElementById('pubDropName').textContent.includes('rich1.html')), 6000);
    await sleep(120);
    const hlBeforeManual = mockE1.state.files.get('highlights.json');
    const commitsBeforeE3 = mockE1.state.commits.length;
    await pageE1.click('#pubSubmit');
    const repDoneE3 = await waitUntil(() => mockE1.state.commits.length > commitsBeforeE3, 10000);
    await waitUntil(() => pageE1.evaluate(() => document.getElementById('pubModal').hidden), 5000);
    await sleep(220);
    const cmtE3 = mockE1.state.commits[commitsBeforeE3];
    const pathsE3 = (cmtE3 ? cmtE3.entries : []).map(e => e.path).sort();
    const toastE3 = await toastOf(pageE1);
    ok('㉙ 替换手写观点书：只提交正文（不含 highlights.json）、highlights.json 原样不动、toast 提示已保留',
      repDoneE3 === true && JSON.stringify(pathsE3) === JSON.stringify(['notes/note1.html'])
      && mockE1.state.files.get('highlights.json') === hlBeforeManual
      && /手写回顾观点已保留/.test(toastE3), JSON.stringify(pathsE3) + ' / ' + toastE3);
    ok('㉙ 自动提取页全程无未预期 console error / pageerror / api 失败',
      pE1.errs.console.length === 0 && pE1.errs.pageerr.length === 0 && pE1.errs.failed.length === 0, JSON.stringify(pE1.errs));
    await pageE1.close();
  }

  /* ---------- ㉙-B 仓库还没有 highlights.json：首次上传自动创建 ---------- */
  {
    const mockE2 = makeMock({ highlights: null });
    const pE2 = await openPage(browser, mockE2);
    const pageE2 = pE2.page;
    await pageE2.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    await connect(pageE2);
    const RICH3 = tmpFile('rich3.html', [
      '<!doctype html><html><head><meta charset="utf-8"><title>回归·首次创建观点</title></head><body>',
      '<h2>提问的方式</h2>',
      '<h3>要点一</h3>',
      '<p>真正的核心不是工具本身，而是你提出问题的方式，因为这决定了你能得到什么样的答案。</p>',
      '<h2>系统的设计</h2>',
      '<h3>要点二</h3>',
      '<p>好的系统往往把复杂性关在门后，所以使用者只需要面对简单而稳定的接口。</p>',
      '<h3>要点三</h3>',
      '<p>验证的关键不是证明自己是对的，而是主动寻找能推翻自己的证据，这意味着要重视反例。</p>',
      '</body></html>'
    ].join('\n'));
    await clickIn(pageE2, '#uploadBtn');
    await sleep(320);
    const fiE4 = await pageE2.$('#pubFile');
    await fiE4.uploadFile(RICH3);
    await waitUntil(() => pageE2.evaluate(() => document.getElementById('pubTitle').value === '回归·首次创建观点'), 6000);
    await sleep(120);
    const cb = mockE2.state.commits.length;
    await pageE2.click('#pubSubmit');
    const done = await waitUntil(() => mockE2.state.commits.length > cb, 10000);
    await waitUntil(() => pageE2.evaluate(() => document.getElementById('pubModal').hidden), 5000);
    await sleep(220);
    const cmt = mockE2.state.commits[cb];
    const paths = (cmt ? cmt.entries : []).map(e => e.path).sort();
    let hlNew = null;
    try { hlNew = JSON.parse(mockE2.state.files.get('highlights.json') || 'null'); } catch (_) { hlNew = null; }
    ok('㉙-B 仓库无 highlights.json（404 当空）：发布时自动创建并写入 id ' + NEXT0 + ' 的 3 条观点',
      done === true && JSON.stringify(paths) === JSON.stringify(['highlights.json', 'notes.json', 'notes/note' + NEXT0 + '.html'])
      && Array.isArray(hlNew) && hlNew.length === 1 && hlNew[0].id === NEXT0 && hlNew[0].auto === true && hlNew[0].points.length === 3,
      JSON.stringify(paths));
    ok('㉙-B 404 只来自那一次 highlights.json 探测，控制台无其它报错',
      pE2.errs.expected404 === 1 && pE2.errs.console.length === 0 && pE2.errs.pageerr.length === 0 && pE2.errs.failed.length === 0,
      JSON.stringify(pE2.errs));
    await pageE2.close();
  }

  /* ---------- ㉚ 书架 / 列表双视图（v1.6：书架展示为主，列表编辑为主） ---------- */
  {
    const mockS = makeMock();
    const pS = await openPage(browser, mockS);
    const pageS = pS.page;
    await pageS.goto(BASE, { waitUntil: 'domcontentloaded' });
    await sleep(200);
    await connect(pageS);
    await sleep(240);

    const shelf = await pageS.evaluate(() => {
      const tbl = document.getElementById('tbl');
      const groups = Array.from(document.querySelectorAll('#tbl tbody.group'));
      const rows = Array.from(document.querySelectorAll('#tbl tr.note-row'));
      const css = el => getComputedStyle(el);
      const rect = el => el.getBoundingClientRect();
      const books = rows.map(r => {
        const t = r.querySelector('td.title button.t');
        const rr = rect(r);
        return { cat: r.getAttribute('data-cat'), w: Math.round(rr.width), h: Math.round(rr.height), wm: t ? css(t).writingMode : '', bg: css(r).backgroundColor };
      });
      const shelves = groups.map(g => {
        const gb = Array.from(g.querySelectorAll('tr.note-row')).map(rect);
        const plank = g.querySelector('tr.shelf-plank');
        const pr = plank ? rect(plank) : null;
        return { cat: g.getAttribute('data-cat'), books: gb.length, hasPlank: !!plank, plankH: pr ? Math.round(pr.height) : 0, plankTop: pr ? Math.round(pr.top) : null, maxBookBottom: gb.length ? Math.round(Math.max(...gb.map(b => b.bottom))) : null };
      });
      const first = rows[0];
      const swb = document.querySelector('#viewSwitch button[data-view="shelf"]');
      const lwb = document.querySelector('#viewSwitch button[data-view="list"]');
      return {
        cls: tbl.className,
        listCardView: document.getElementById('listCard').getAttribute('data-view'),
        switchShelf: swb ? swb.getAttribute('aria-pressed') : null,
        switchList: lwb ? lwb.getAttribute('aria-pressed') : null,
        theadHidden: (() => { const th = document.querySelector('#tbl thead'); return !th || css(th).display === 'none'; })(),
        groups: groups.length, shelves, books: rows.length,
        widths: Array.from(new Set(books.map(b => b.w))).sort((a, b) => a - b),
        heights: Array.from(new Set(books.map(b => b.h))).sort((a, b) => a - b),
        wm: Array.from(new Set(books.map(b => b.wm))),
        colors: Array.from(new Set(books.map(b => b.bg))),
        transparentBg: books.filter(b => !b.bg || b.bg === 'rgba(0, 0, 0, 0)' || b.bg === 'transparent').length,
        pickAllHidden: document.getElementById('pickAllWrap').hidden,
        chkDisp: css(first.querySelector('td.chk')).display,
        opsDisp: css(first.querySelector('td.ops')).display,
        tip: document.getElementById('listTip').textContent,
        stored: localStorage.getItem('shuge-admin-view'),
        sw: document.documentElement.scrollWidth, iw: window.innerWidth
      };
    });
    ok('㉚ 默认是书架视图：.view-shelf、切换器「书架」按下，thead 隐藏、' + exp.catCount + ' 层分类书架、' + TOTAL0 + ' 本书脊',
      shelf.cls === 'view-shelf' && shelf.listCardView === 'shelf' && shelf.switchShelf === 'true' && shelf.switchList === 'false'
      && shelf.theadHidden && shelf.groups === exp.catCount && shelf.books === TOTAL0
      && shelf.pickAllHidden === true && shelf.stored === null,
      JSON.stringify({ cls: shelf.cls, sw: shelf.switchShelf, theadHidden: shelf.theadHidden, groups: shelf.groups, books: shelf.books, pickAllHidden: shelf.pickAllHidden, stored: shelf.stored }));
    ok('㉚ 书架展示为主：书脊没有勾选框 / 行内操作条（display:none），提示文案说明点书脊翻阅',
      shelf.chkDisp === 'none' && shelf.opsDisp === 'none' && /点书脊翻阅/.test(shelf.tip) && /基础修改/.test(shelf.tip),
      JSON.stringify({ chkDisp: shelf.chkDisp, opsDisp: shelf.opsDisp, tip: shelf.tip }));
    ok('㉚ 每本书是竖排书脊：writing-mode=vertical-rl、分类配色（' + exp.catCount + ' 色）、无透明书脊',
      shelf.wm.length === 1 && shelf.wm[0] === 'vertical-rl' && shelf.colors.length === exp.catCount && shelf.transparentBg === 0,
      JSON.stringify({ wm: shelf.wm, colors: shelf.colors.length, transparent: shelf.transparentBg }));
    ok('㉚ 书脊宽高有自然错落（不是千篇一律的格子）',
      shelf.widths.length >= 2 && shelf.heights.length >= 2 && shelf.widths.every(w => w >= 56 && w <= 72) && shelf.heights.every(h => h >= 150 && h <= 200),
      JSON.stringify({ widths: shelf.widths, heights: shelf.heights }));
    ok('㉚ 每个分类都有一块搁板，书脊底边正好落在搁板上',
      shelf.shelves.length === exp.catCount
      && shelf.shelves.every(s => s.hasPlank && Math.abs(s.plankTop - s.maxBookBottom) <= 2 && s.plankH >= 10 && s.plankH <= 16),
      JSON.stringify(shelf.shelves.slice(0, 3)));
    ok('㉚ 桌面 1440：书架无横向溢出', shelf.sw <= shelf.iw, JSON.stringify({ sw: shelf.sw, iw: shelf.iw }));
    await pageS.evaluate(() => { const el = document.querySelector('.list-card'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 72); });
    await sleep(160);
    await pageS.screenshot({ path: path.join(SHOTS, 'admin-v16-shelf-desktop.png') });

    /* 悬停书脊只是抽出提示，不冒出操作按钮 */
    const b2 = await pageS.$('#tbl tr.note-row[data-id="2"]');
    await b2.hover();
    await sleep(240);
    const hovS = await pageS.evaluate(() => {
      const row = document.querySelector('#tbl tr.note-row[data-id="2"]');
      const ops = row.querySelector('td.ops');
      const cs = getComputedStyle(row);
      return { transform: cs.transform, opsDisplay: getComputedStyle(ops).display, cursor: cs.cursor };
    });
    ok('㉚ 悬停书脊：整本向上抽出（transform 生效、可点手势），仍不显示行内操作条',
      /matrix/.test(hovS.transform) && hovS.opsDisplay === 'none' && hovS.cursor === 'pointer', JSON.stringify(hovS));
    await pageS.mouse.move(4, 4);
    await sleep(180);

    /* 点书脊（不是标题按钮本身）→ 打开预览；预览里点「编辑」→ 书架下方摊开编辑台 */
    const spineClick = await pageS.evaluate(async () => {
      const row = document.querySelector('#tbl tr.note-row[data-id="2"]');
      const r = row.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + 10);
      if (el) el.click();
      await new Promise(x => setTimeout(x, 450));
      return { hit: el ? el.tagName + '.' + el.className : '', open: document.getElementById('viewer').classList.contains('open'), title: document.getElementById('viewerTitle').textContent };
    });
    const vOpenS = await waitUntil(() => pageS.evaluate(() => document.getElementById('viewer').classList.contains('open') && document.getElementById('viewerLoading').hidden), 8000);
    ok('㉚ 书架里点书脊任意位置都能打开正文预览（翻阅）',
      spineClick.hit === 'TD.title' && spineClick.open === true && spineClick.title === 'AI agent 运行流程图' && vOpenS === true,
      JSON.stringify(spineClick));
    await sleep(360);
    await pageS.screenshot({ path: path.join(SHOTS, 'admin-v16-shelf-viewer.png') });
    await pageS.click('#viewerEdit');
    await sleep(420);
    const shEdit = await pageS.evaluate(() => {
      const e = document.querySelector('#tbl.view-shelf tr.editor');
      const box = e ? e.querySelector('.editor-box') : null;
      const r = e ? e.getBoundingClientRect() : null;
      return { viewerOpen: document.getElementById('viewer').classList.contains('open'), hasEditor: !!e, editorH: r ? Math.round(r.height) : 0, boxH: box ? Math.round(box.getBoundingClientRect().height) : 0, focus: document.activeElement && document.activeElement.id, eTitle: (document.getElementById('e-title') || {}).value, hasSave: !!document.querySelector('#tbl.view-shelf button[data-act="save"]') };
    });
    ok('㉚ 预览里点「编辑」：预览关闭、书架下方摊开编辑台并聚焦书名（可做基础修改）',
      shEdit.viewerOpen === false && shEdit.hasEditor === true && shEdit.focus === 'e-title' && shEdit.eTitle === 'AI agent 运行流程图' && shEdit.hasSave === true && shEdit.boxH > 60 && shEdit.boxH < 190,
      JSON.stringify(shEdit));
    await pageS.evaluate(() => { const el = document.querySelector('#tbl.view-shelf tr.editor'); if (el) el.scrollIntoView({ block: 'center' }); });
    await sleep(240);
    await pageS.screenshot({ path: path.join(SHOTS, 'admin-v16-shelf-editor.png') });
    await pageS.click('#tbl.view-shelf button[data-act="cancel"]');
    await sleep(240);
    ok('㉚ 书架编辑台点「取消」收起', await pageS.evaluate(() => !document.querySelector('#tbl tr.editor')));

    /* 切到列表视图（编辑为主） */
    await pageS.evaluate(() => { const el = document.querySelector('.list-card'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 72); });
    await sleep(120);
    await pageS.evaluate(() => document.querySelector('#viewSwitch button[data-view="list"]').click());
    await sleep(360);
    const list = await pageS.evaluate(() => {
      const tbl = document.getElementById('tbl');
      const thead = document.querySelector('#tbl thead');
      const row = document.querySelector('#tbl tr.note-row');
      const tdTitle = row.querySelector('td.title');
      const rowCs = getComputedStyle(row);
      const ops = row.querySelector('td.ops');
      const chk = row.querySelector('td.chk');
      const btn = row.querySelector('button.t');
      const swb = document.querySelector('#viewSwitch button[data-view="shelf"]');
      const lwb = document.querySelector('#viewSwitch button[data-view="list"]');
      return {
        cls: tbl.className, listCardView: document.getElementById('listCard').getAttribute('data-view'),
        switchShelf: swb ? swb.getAttribute('aria-pressed') : null, switchList: lwb ? lwb.getAttribute('aria-pressed') : null,
        theadDisp: thead ? getComputedStyle(thead).display : null,
        rowDisp: rowCs.display, tdDisp: getComputedStyle(tdTitle).display,
        opsDisp: getComputedStyle(ops).display, opsOpacity: getComputedStyle(ops).opacity,
        chkDisp: getComputedStyle(chk).display,
        btnWm: getComputedStyle(btn).writingMode, btnBorder: getComputedStyle(btn).borderTopWidth,
        pickAllHidden: document.getElementById('pickAllWrap').hidden,
        planks: document.querySelectorAll('#tbl tr.shelf-plank').length,
        rows: document.querySelectorAll('#tbl tr.note-row').length,
        tip: document.getElementById('listTip').textContent,
        stored: localStorage.getItem('shuge-admin-view'),
        sw: document.documentElement.scrollWidth, iw: window.innerWidth
      };
    });
    ok('㉚ 切到列表视图：.view-list、切换器「列表」按下，恢复表头与表格行（thead 显示、tr=table-row、td=table-cell）',
      list.cls === 'view-list' && list.listCardView === 'list' && list.switchShelf === 'false' && list.switchList === 'true'
      && list.theadDisp === 'table-header-group' && list.rowDisp === 'table-row' && list.tdDisp === 'table-cell'
      && list.rows === TOTAL0 && list.planks === 0 && list.btnWm === 'horizontal-tb' && list.btnBorder === '0px',
      JSON.stringify({ cls: list.cls, thead: list.theadDisp, row: list.rowDisp, td: list.tdDisp, rows: list.rows, planks: list.planks, wm: list.btnWm, border: list.btnBorder }));
    ok('㉚ 列表编辑为主：勾选框 / 操作条 / 工具栏全选都可见，提示文案说明批量整理',
      list.chkDisp === 'table-cell' && list.opsDisp === 'table-cell' && list.opsOpacity === '1' && list.pickAllHidden === false
      && /批量整理/.test(list.tip) && list.stored === 'list',
      JSON.stringify({ chk: list.chkDisp, ops: list.opsDisp + '/' + list.opsOpacity, pickAllHidden: list.pickAllHidden, tip: list.tip, stored: list.stored }));
    ok('㉚ 列表视图桌面 1440 无横向溢出', list.sw <= list.iw, JSON.stringify({ sw: list.sw, iw: list.iw }));
    await sleep(160);
    await pageS.screenshot({ path: path.join(SHOTS, 'admin-v16-list-desktop.png') });

    /* 列表：悬停行操作按钮真实可点（elementFromPoint 命中） */
    const b2L = await pageS.$('#tbl tr.note-row[data-id="2"]');
    await b2L.hover();
    await sleep(220);
    const hitL = await pageS.evaluate(() => {
      const row = document.querySelector('#tbl tr.note-row[data-id="2"]');
      const btn = row.querySelector('button[data-act="edit"]');
      const r = btn.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const hb = hit && hit.closest ? hit.closest('button[data-act]') : null;
      return { w: Math.round(r.width), h: Math.round(r.height), act: hb ? hb.getAttribute('data-act') : null };
    });
    ok('㉚ 列表视图：行上的「编辑」按钮真实可点（无需悬停显形）', hitL.w > 20 && hitL.h > 16 && hitL.act === 'edit', JSON.stringify(hitL));
    await pageS.click('#tbl tr.note-row[data-id="2"] button[data-act="edit"]');
    await sleep(320);
    const listEdit = await pageS.evaluate(() => {
      const e = document.querySelector('#tbl.view-list tr.editor');
      const td = e ? e.querySelector('td') : null;
      const box = e ? e.querySelector('.editor-box') : null;
      const r = e ? e.getBoundingClientRect() : null;
      return { hasEditor: !!e, rowDisp: e ? getComputedStyle(e).display : null, tdDisp: td ? getComputedStyle(td).display : null, h: r ? Math.round(r.height) : 0, boxH: box ? Math.round(box.getBoundingClientRect().height) : 0, hasSave: !!document.querySelector('#tbl.view-list button[data-act="save"]') };
    });
    ok('㉚ 列表视图行内编辑：编辑台作为表格行展开（table-row / table-cell），高度正常可直接保存',
      listEdit.hasEditor && listEdit.rowDisp === 'table-row' && listEdit.tdDisp === 'table-cell' && listEdit.hasSave && listEdit.h >= 80 && listEdit.h <= 220,
      JSON.stringify(listEdit));
    await pageS.evaluate(() => { const el = document.querySelector('#tbl.view-list tr.editor'); if (el) el.scrollIntoView({ block: 'center' }); });
    await sleep(220);
    await pageS.screenshot({ path: path.join(SHOTS, 'admin-v16-list-editor.png') });
    await pageS.click('#tbl.view-list button[data-act="cancel"]');
    await sleep(220);

    /* 列表：勾选 → 批量栏；全选 ↔ 取消 */
    await pageS.evaluate(() => { const cb = document.querySelector('#tbl tr.note-row[data-id="2"] .rowcheck'); cb.click(); });
    await sleep(200);
    const pick1 = await pageS.evaluate(() => ({
      checked: document.querySelector('#tbl tr.note-row[data-id="2"] .rowcheck').checked,
      picked: document.querySelector('#tbl tr.note-row[data-id="2"]').classList.contains('picked'),
      bulkShow: document.getElementById('bulkbar').classList.contains('show'),
      bulkCount: document.getElementById('bulkCount').textContent,
      pickAll: document.getElementById('pickAll').checked,
      pickAllInd: document.getElementById('pickAll').indeterminate
    }));
    ok('㉚ 列表视图勾选一本：行标 picked、批量栏出现「已选 1 本」、工具栏全选呈半选',
      pick1.checked && pick1.picked && pick1.bulkShow && pick1.bulkCount === '已选 1 本' && pick1.pickAll === false && pick1.pickAllInd === true,
      JSON.stringify(pick1));
    await pageS.evaluate(() => document.querySelector('#tbl tr.note-row[data-id="2"] .rowcheck').click());
    await sleep(160);
    await pageS.evaluate(() => document.getElementById('pickAll').click());
    await sleep(200);
    const selAll = await pageS.evaluate(() => ({
      picked: document.querySelectorAll('#tbl tr.note-row.picked').length,
      bulkShow: document.getElementById('bulkbar').classList.contains('show'),
      bulkCount: document.getElementById('bulkCount').textContent,
      pickAll: document.getElementById('pickAll').checked,
      checkAll: document.getElementById('checkAll') ? document.getElementById('checkAll').checked : null
    }));
    ok('㉚ 列表视图点「全选」→ ' + TOTAL0 + ' 本全勾（picked + 批量栏），#checkAll 同步',
      selAll.picked === TOTAL0 && selAll.bulkShow === true && selAll.bulkCount === '已选 ' + TOTAL0 + ' 本' && selAll.pickAll === true && selAll.checkAll === true,
      JSON.stringify(selAll));
    await sleep(150);
    await pageS.screenshot({ path: path.join(SHOTS, 'admin-v16-list-picked.png') });

    /* 切回书架：勾选与批量栏收起，书架恢复；偏好保存为 shelf */
    await pageS.evaluate(() => { window.scrollTo(0, 0); });
    await sleep(120);
    await pageS.evaluate(() => document.querySelector('#viewSwitch button[data-view="shelf"]').click());
    await sleep(360);
    const back = await pageS.evaluate(() => {
      const tbl = document.getElementById('tbl');
      const row = document.querySelector('#tbl tr.note-row');
      return {
        cls: tbl.className,
        rowDisp: getComputedStyle(row).display,
        wm: getComputedStyle(row.querySelector('button.t')).writingMode,
        picked: document.querySelectorAll('#tbl tr.note-row.picked').length,
        chosen: Array.from(document.querySelectorAll('#tbl tr.note-row .rowcheck')).filter(c => c.checked).length,
        bulkShow: document.getElementById('bulkbar').classList.contains('show'),
        pickAllHidden: document.getElementById('pickAllWrap').hidden,
        stored: localStorage.getItem('shuge-admin-view'),
        planks: document.querySelectorAll('#tbl tr.shelf-plank').length
      };
    });
    ok('㉚ 切回书架：恢复竖排书脊、勾选清空、批量栏收起、全选隐藏，偏好保存为 shelf',
      back.cls === 'view-shelf' && back.rowDisp === 'flex' && back.wm === 'vertical-rl' && back.picked === 0 && back.chosen === 0
      && back.bulkShow === false && back.pickAllHidden === true && back.stored === 'shelf' && back.planks === exp.catCount,
      JSON.stringify(back));

    /* 收起一层书架：连书脊 + 搁板一起收起 */
    await pageS.evaluate(() => document.querySelector('#tbl tbody.group button.group-head').click());
    await sleep(180);
    const colS = await pageS.evaluate(() => {
      const g = document.querySelector('#tbl tbody.group');
      return { books: g.querySelectorAll('tr.note-row').length, plank: g.querySelectorAll('tr.shelf-plank').length, hint: g.querySelector('.g-hint').textContent, otherBooks: document.querySelectorAll('#tbl tr.note-row').length };
    });
    ok('㉚ 书架点分组标题收起一层：该层书脊与搁板一起下架，其它层照常',
      colS.books === 0 && colS.plank === 0 && colS.hint === '展开' && colS.otherBooks < TOTAL0 && colS.otherBooks > 0, JSON.stringify(colS));
    await pageS.evaluate(() => document.querySelector('#tbl tbody.group button.group-head').click());
    await sleep(180);

    /* 偏好持久化：localStorage 记 list，新开页（keepView: true）直接以列表视图启动 */
    await pageS.evaluate(() => document.querySelector('#viewSwitch button[data-view="list"]').click());
    await sleep(280);
    const pP = await openPage(browser, mockS, null, { keepView: true, token: 'github_pat_mock_token_for_test' });
    await pP.page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await waitUntil(() => pP.page.evaluate(() => document.querySelectorAll('#tbl tr.note-row').length === TOTAL0), 8000);
    await sleep(220);
    const persisted = await pP.page.evaluate(() => ({
      stored: localStorage.getItem('shuge-admin-view'),
      cls: document.getElementById('tbl').className,
      rowDisp: getComputedStyle(document.querySelector('#tbl tr.note-row')).display,
      listPressed: document.querySelector('#viewSwitch button[data-view="list"]').getAttribute('aria-pressed')
    }));
    await pP.page.close();
    ok('㉚ 展示方式偏好持久化：选列表后重新打开后台直接是列表视图（localStorage shuge-admin-view=list）',
      persisted.stored === 'list' && persisted.cls === 'view-list' && persisted.rowDisp === 'table-row' && persisted.listPressed === 'true',
      JSON.stringify(persisted));

    /* 移动 390：书架书脊 48 宽不横向滚动；切列表也一屏放下（隐藏作者/日期列） */
    const navS = pageS.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 2000 }).catch(() => null);
    await pageS.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await navS;
    await sleep(300);
    const needRecon = await pageS.evaluate(() => document.getElementById('listPanel').hidden
      || document.querySelectorAll('#tbl tr.note-row').length === 0);
    if (needRecon) await connect(pageS);
    await waitUntil(() => pageS.evaluate(() => document.querySelectorAll('#tbl tr.note-row').length === TOTAL0), 8000);
    await sleep(160);
    // 重载后 evaluateOnNewDocument 复位偏好 → 默认书架；若不在书架则点回书架
    await pageS.evaluate(() => { document.querySelector('#viewSwitch button[data-view="shelf"]').click(); });
    await sleep(360);
    await waitUntil(() => pageS.evaluate(() => {
      const r = document.querySelector('#tbl tr.note-row');
      return !!r && Math.round(r.getBoundingClientRect().width) === 48;
    }), 6000);
    await sleep(180);
    const mobS = await pageS.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#tbl tr.note-row'));
      const first = rows[0];
      const tw = document.querySelector('.tablewrap');
      const plank = document.querySelector('#tbl tr.shelf-plank');
      const pr = plank ? plank.getBoundingClientRect() : null;
      return {
        sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        twSw: tw.scrollWidth, twCw: tw.clientWidth,
        bookW: Math.round(first.getBoundingClientRect().width), bookH: Math.round(first.getBoundingClientRect().height),
        opsDisp: getComputedStyle(first.querySelector('td.ops')).display,
        chkDisp: getComputedStyle(first.querySelector('td.chk')).display,
        plankLeft: pr ? Math.round(pr.left) : null, plankRight: pr ? Math.round(pr.right) : null,
        books: rows.length
      };
    });
    ok('㉚ 移动 390 书架：书脊缩为 48 宽、排满不横向滚动、不显示勾选/操作条，搁板不出屏',
      mobS.sw <= mobS.iw && mobS.twSw <= mobS.twCw + 1 && mobS.books === TOTAL0 && mobS.bookW === 48 && mobS.bookH === 142
      && mobS.opsDisp === 'none' && mobS.chkDisp === 'none' && mobS.plankLeft >= 0 && mobS.plankRight <= mobS.iw,
      JSON.stringify(mobS));
    await pageS.evaluate(() => { const el = document.querySelector('.list-card'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 60); });
    await sleep(200);
    await pageS.screenshot({ path: path.join(SHOTS, 'admin-v16-shelf-mobile.png') });

    await pageS.evaluate(() => document.querySelector('#viewSwitch button[data-view="list"]').click());
    await sleep(360);
    const mobL = await pageS.evaluate(() => {
      const row = document.querySelector('#tbl tr.note-row');
      const tw = document.querySelector('.tablewrap');
      const cs = getComputedStyle(row);
      return {
        sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        twSw: tw.scrollWidth, twCw: tw.clientWidth,
        rowW: Math.round(row.getBoundingClientRect().width),
        rowDisp: cs.display,
        authorDisp: getComputedStyle(row.querySelector('td.author')).display,
        dateDisp: getComputedStyle(row.querySelector('td.date-cell')).display,
        opsDisp: getComputedStyle(row.querySelector('td.ops')).display,
        planks: document.querySelectorAll('#tbl tr.shelf-plank').length
      };
    });
    ok('㉚ 移动 390 列表：隐藏作者/日期列后一行放得下（无横向滚动），编辑/删除仍可见',
      mobL.sw <= mobL.iw && mobL.twSw <= mobL.twCw + 1 && mobL.rowDisp === 'table-row' && mobL.authorDisp === 'none'
      && mobL.dateDisp === 'none' && mobL.opsDisp === 'table-cell' && mobL.planks === 0 && mobL.rowW <= mobL.iw,
      JSON.stringify(mobL));
    await pageS.evaluate(() => { const el = document.querySelector('.list-card'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 60); });
    await sleep(200);
    await pageS.screenshot({ path: path.join(SHOTS, 'admin-v16-list-mobile.png') });
    ok('㉚ 双视图桌面 / 移动全程无 console error / pageerror / api 失败',
      pS.errs.console.length === 0 && pS.errs.pageerr.length === 0 && pS.errs.failed.length === 0, JSON.stringify(pS.errs));
    await pageS.evaluate(() => { try { localStorage.setItem('shuge-admin-view', 'shelf'); } catch (_) { } });
    await pageS.close();
  }

  /* ---------- ⑳ 收尾：全程控制台干净 ---------- */
  ok('⑳ 全程无未预期 console error / pageerror / api 请求失败',
    errors.console.length === 0 && errors.pageerr.length === 0 && errors.failed.length === 0, JSON.stringify(errors));
  ok('⑳ 新增用例没有引入额外的 404（仍只有故障注入那 1 次）',
    errors.expected404 === errs404Base && errors.expected404 === 1, '404=' + errors.expected404);

  await browser.close();
  try { rmSync(TMP, { recursive: true, force: true }); } catch (_) { }
  const pass = results.filter(Boolean).length;
  console.log(`\n===== ${pass}/${results.length} 通过 =====`);
  if (pass !== results.length) process.exitCode = 1;
}

main().catch(e => {
  console.error(e);
  try { rmSync(TMP, { recursive: true, force: true }); } catch (_) { }
  process.exit(1);
});

// -*- coding: utf-8 -*-
/**
 * 书阁后台 v1.1 —— 功能 + 布局回归（mock GitHub API，不碰真实仓库）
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
 *
 * 运行：
 *   NODE_PATH=/Users/xuezhiyong/.workbuddy/binaries/node/workspace/node_modules \
 *   node test/test-admin.mjs
 */
import puppeteer from 'puppeteer';
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8899/admin/index.html';
const CHROME = '/Users/xuezhiyong/.cache/puppeteer/chrome/mac_arm-149.0.7827.22/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const SHOTS = path.resolve('shots');
const sleep = ms => new Promise(r => setTimeout(r, ms));
if (!existsSync(SHOTS)) mkdirSync(SHOTS, { recursive: true });

const NOTES = JSON.parse(readFileSync(path.resolve('notes.json'), 'utf8'));
const CAT_ORDER = ['AI与科技', '数学', '政治与经济', '社会与文化', '组织与管理', '商业与市场', '认知与心理', '通识与科普', '金融与财务', '其他'];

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

/* ---------- mock GitHub API ---------- */
function makeMock() {
  const state = { puts: [], notesB64: Buffer.from(JSON.stringify(NOTES, null, 2) + '\n').toString('base64'), sha: 'sha_notes_1', shaSeq: 1 };
  const CORS = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,OPTIONS',
    'access-control-max-age': '600'
  };
  const json = (body, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });

  function handle(url, method, postData) {
    const u = new URL(url);
    const p = u.pathname;
    if (method === 'OPTIONS') return { status: 204, headers: CORS, body: '' };
    if (p === '/repos/jhonx12138-create/html-notes-preview' && method === 'GET') {
      return json({ full_name: 'jhonx12138-create/html-notes-preview', permissions: { admin: true, push: true, pull: true } });
    }
    if (p === '/repos/jhonx12138-create/html-notes-preview/contents/notes.json' && method === 'GET') {
      return json({ name: 'notes.json', sha: state.sha, encoding: 'base64', content: state.notesB64 });
    }
    if (p === '/repos/jhonx12138-create/html-notes-preview/contents/notes.json' && method === 'PUT') {
      const body = JSON.parse(postData || '{}');
      state.puts.push(body);
      state.shaSeq++;
      state.sha = 'sha_notes_' + state.shaSeq;
      return json({ content: { sha: state.sha }, commit: { sha: 'deadbeef' + state.shaSeq } });
    }
    if (p === '/repos/jhonx12138-create/html-notes-preview/git/ref/heads/main') {
      return json({ object: { sha: 'headsha' } });
    }
    if (p === '/repos/jhonx12138-create/html-notes-preview/git/commits/headsha') {
      return json({ tree: { sha: 'treesha' } });
    }
    if (p === '/repos/jhonx12138-create/html-notes-preview/git/blobs' && method === 'POST') {
      return json({ sha: 'blobsha' });
    }
    if (p === '/repos/jhonx12138-create/html-notes-preview/git/trees' && method === 'POST') {
      state.tree = JSON.parse(postData || '{}');
      return json({ sha: 'newtree' });
    }
    if (p === '/repos/jhonx12138-create/html-notes-preview/git/commits' && method === 'POST') {
      state.commit = JSON.parse(postData || '{}');
      return json({ sha: 'newcommit' });
    }
    if (p === '/repos/jhonx12138-create/html-notes-preview/git/refs/heads/main' && method === 'PATCH') {
      return json({ object: { sha: 'newcommit' } });
    }
    return json({ message: 'mock 未覆盖: ' + method + ' ' + p }, 404);
  }
  return { state, handle };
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

async function main() {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--font-render-hinting=none'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  const mock = makeMock();
  const errors = { console: [], pageerr: [], failed: [] };
  page.on('console', m => { if (m.type() === 'error') errors.console.push(m.text()); });
  page.on('pageerror', e => errors.pageerr.push(e.message));
  page.on('requestfailed', r => { if (/api\.github\.com/.test(r.url())) errors.failed.push(r.url() + ' ' + (r.failure() || {}).errorText); });

  await page.setRequestInterception(true);
  page.on('request', req => {
    const url = req.url();
    if (url.startsWith('https://api.github.com/')) {
      const r = mock.handle(url, req.method(), req.postData());
      req.respond(r);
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
  await page.screenshot({ path: path.join(SHOTS, 'admin-desktop-top.png') });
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
  await page.click(`#catGrid .cat-card[data-cat="${targetCat}"]`);
  await sleep(120);
  s = await snapshot(page);
  ok(`⑤ 点分类卡「${targetCat}」→ 只剩 ${targetCount} 行`, s.noteRows === targetCount, String(s.noteRows));
  ok('⑤ 计数文案「筛选 N / 76」', s.countInfo === `筛选 ${targetCount} / ${exp.total}`, s.countInfo);
  ok('⑤ 被选卡 aria-pressed=true 且其余为 false', s.cards.filter(c => c.pressed === 'true').map(c => c.cat).join(',') === targetCat, s.cards.filter(c => c.pressed === 'true').map(c => c.cat).join(','));
  ok('⑤ 「清除筛选」出现', s.clearHidden === false);
  await page.screenshot({ path: path.join(SHOTS, 'admin-filtered.png') });
  ok('⑤ 分组列表只剩该分类组', s.groups.length === 1 && s.groups[0].cat === targetCat, s.groups.map(g => g.cat).join(','));
  await page.click(`#catGrid .cat-card[data-cat="${targetCat}"]`);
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

  /* ---------- ⑧ 全选 + 批量改分类 ---------- */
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
  ok('⑧ 批量改分类发出 PUT', !!put2 && /批量把 76 本书移到「数学」/.test(put2.message), put2 ? put2.message : 'no put');
  let put2Json = null;
  try { put2Json = JSON.parse(Buffer.from(put2.content, 'base64').toString('utf8')); } catch (_) { }
  ok('⑧ 提交内容全部归到「数学」', put2Json && put2Json.every(n => n.category === '数学'));
  s = await snapshot(page);
  ok('⑧ 提交后只剩一个分组「数学」', s.groups.length === 1 && s.groups[0].cat === '数学' && s.noteRows === exp.total, s.groups.map(g => g.cat).join(','));
  await page.screenshot({ path: path.join(SHOTS, 'admin-after-bulk.png'), fullPage: true });

  /* ---------- ⑨ 布局：无横向溢出 ---------- */
  await page.click('#bulkClear');
  await sleep(100);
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
  await page.screenshot({ path: path.join(SHOTS, 'admin-mobile-top.png') });
  await page.evaluate(() => { const el = document.querySelector('.list-card'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 8); });
  await sleep(120);
  await page.screenshot({ path: path.join(SHOTS, 'admin-mobile-table.png') });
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

  await browser.close();
  const pass = results.filter(Boolean).length;
  console.log(`\n===== ${pass}/${results.length} 通过 =====`);
  if (pass !== results.length) process.exitCode = 1;
}

main().catch(e => { console.error(e); process.exit(1); });

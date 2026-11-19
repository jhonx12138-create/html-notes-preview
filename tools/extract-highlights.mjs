/* 从读书笔记正文里提炼「观点卡片」素材。
 *
 * 背景：首页「今日回顾」的候选池只认 highlights.json 里手写的划线，
 * 而手写数据止步于 id 44，之后新增的书全部进不了池。这个脚本直接解析
 * notes/noteN.html，把「小节标题 + 正文里最有信息量的一段」提出来顶上。
 *
 * 用法：
 *   node tools/extract-highlights.mjs            # 只打印，不写文件
 *   node tools/extract-highlights.mjs --write     # 合并进 highlights.json（保留手写条目）
 *
 * 提取规则（可调）：
 *   1. 按 h2/h3 切节，最近的标题当作观点标题
 *   2. 每节最多贡献 1 条，避免同一章刷屏
 *   3. 长度 25~200 字，剔除导航块（├─│ 制表符）、图表引述（「下面这张表」）、表格行、外链
 *   4. 打分取前 3 条：长度适中 + 含判断词加分，「我/笔者」和元信息章节（局限/延伸/速查/怎么读）减分
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const WRITE = process.argv.includes('--write');
const WANT = 3;                 // 每本要几条
const CHARS_MIN = 18;
const CHARS_MAX = 200;

const notes = JSON.parse(fs.readFileSync(path.join(ROOT, 'notes.json'), 'utf8'));
const hlPath = path.join(ROOT, 'highlights.json');
const hl = JSON.parse(fs.readFileSync(hlPath, 'utf8'));

const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", hellip: '…', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };

function clean(s) {
  return String(s)
    .replace(/<br\s*\/?>/gi, ' ')      // 硬换行留一个空格（标题里常用来断行）
    .replace(/<[^>]+>/g, '')           // 其余标签直接删（换成空格会让「部分：<strong>心」变成「部分： 心」）
    .replace(/&([a-z]+);/gi, (m, k) => ENT[k.toLowerCase()] ?? ' ')
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n))
    .replace(/[\u3000\u00a0\s]+/g, ' ')
    .replace(/\s+(?=[，。：；、！？）」』】])/g, '')   // 中文标点前的空格
    .replace(/(?<=[。！？；])\s+(?=[\u4e00-\u9fff（「『【])/g, '')   // 句号后紧跟中文不该有空格
    .replace(/(?<=[（「『【])\s+/g, '')
    .trim();
}

/* 标题自带「02」「09」这种章序号，紧贴汉字，前端的 stripHeadingNo 认不出来，这里先削掉 */
function cleanTitle(t) {
  return String(t || '').replace(/^[\s]*0?\d{1,2}(?=[\u4e00-\u9fff])/, '').trim();
}

/* 这些章节是「关于书的元信息」，不是观点，上了卡片会很水 */
const META_TITLE = /导航|图谱|速查|速览|总览|全书地图|核心问题|怎么读|读法|留给读者|延伸|局限|时效|记忆钩子|金句|目录|索引|附录|致谢|参考文献/;
/* 这些段落是图表说明或排版残留 */
const META_PARA = /^(说明|注|提示|下面这|上面这|下图|上图|如图|见下|这张|本表|表中|读图|看图|数据来源|参见)|[│├└]|https?:|={3,}|^第\s*\d+\s*[章节]/;

function score(text, inMetaSection) {
  let s = 0;
  const len = text.length;
  if (len >= 40 && len <= 110) s += 4;
  else if (len >= 18 && len <= CHARS_MAX) s += 2;   // 短金句也留机会（原文里不少是 14~20 字）
  else s -= 4;
  if (/不是|而是|本质|关键|真正|因为|所以|意味着|区别|核心|往往|反而|恰恰|这才|并非/.test(text)) s += 3;
  /* 「这一章讲的是…」「第五到第九章…」是导读腔，说的是书的结构而不是书的观点，
     上卡片会显得很水。压一级，但不彻底排除——有些段落前半是导读后半才是真观点。 */
  if (/^(这一?章|这一?部分|这一?节|这本书|本书|第[一二三四五六七八九十百\d]+[章部节讲])/.test(text)) s -= 2;
  if (/^\d|^[（(]\d/.test(text)) s -= 2;          // 编号列表开头，信息密度低
  if (/(我|咱|笔者)(们)?[的]?/.test(text)) s -= 2; // 第一人称，个人化太重
  if (/[A-Za-z]{8,}/.test(text)) s -= 1;           // 长英文串，多半是术语/代码
  if (inMetaSection) s -= 3;
  return s;
}

function extract(file) {
  let html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  html = html.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '');
  const body = html.split(/<body[^>]*>/i).pop() || html;

  const re = /<(h2|h3|h4|p|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m, h2 = '', h3 = '';
  const cands = [];
  while ((m = re.exec(body))) {
    const tag = m[1].toLowerCase();
    const raw = m[2];
    const txt = clean(raw);
    if (!txt) continue;
    if (tag === 'h2') { h2 = txt; h3 = ''; continue; }
    if (tag === 'h3' || tag === 'h4') { h3 = txt; continue; }
    if (/<(img|svg|figure|table)\b/i.test(raw)) continue;   // 图注段落
    if (txt.length < CHARS_MIN || txt.length > CHARS_MAX) continue;
    if (META_PARA.test(txt)) continue;
    if (/[|｜]/.test(txt)) continue;                         // 表格残留
    const title = cleanTitle(h3 || h2);
    if (!title) continue;
    cands.push({
      title, text: txt, section: h2 || title,
      meta: META_TITLE.test(h2) || META_TITLE.test(h3),
      score: score(txt, META_TITLE.test(h2) || META_TITLE.test(h3)),
    });
  }

  cands.sort((a, b) => b.score - a.score);
  const out = [], usedTitle = new Set(), secCount = new Map();
  /* 三轮渐进放宽：
     ① 严格——只要真观点章节，每节 1 条，分数门槛 3；
     ② 放宽——允许「延伸/局限/记忆钩子」这类元信息章节顶上；
     ③ 兜底——同节再来 1 条、门槛降到 1。
     不够 3 条的书（如《抢占心智》段落普遍偏长）就不会只剩 1 条上卡。 */
  const passes = [
    { min: 3, perSec: 1, allowMeta: false },
    { min: 2, perSec: 1, allowMeta: true },
    { min: 1, perSec: 2, allowMeta: true },
  ];
  for (const pass of passes) {
    for (const c of cands) {
      if (out.length >= WANT) break;
      if (c.score < pass.min) continue;
      if (c.meta && !pass.allowMeta) continue;
      if (usedTitle.has(c.title)) continue;
      if ((secCount.get(c.section) || 0) >= pass.perSec) continue;
      usedTitle.add(c.title);
      secCount.set(c.section, (secCount.get(c.section) || 0) + 1);
      out.push({ title: c.title, text: c.text });
    }
  }
  return out;
}

const haveHl = new Set(hl.filter(h => h.points && h.points.length).map(h => String(h.id)));
const targets = notes.filter(n => !haveHl.has(String(n.id)) && n.file);

const report = [];
const merged = [];
for (const n of targets) {
  let pts = [];
  try { pts = extract(n.file); } catch (e) { pts = []; }
  report.push({ id: n.id, title: n.title, file: n.file, n: pts.length, pts });
  if (pts.length) merged.push({ id: String(n.id), auto: true, points: pts });
}

const totalPts = merged.reduce((s, x) => s + x.points.length, 0);
const lens = merged.flatMap(x => x.points.map(p => p.text.length));
const avg = lens.length ? (lens.reduce((a, b) => a + b, 0) / lens.length).toFixed(0) : 0;
console.log(`目标书目 ${targets.length} 本；成功提取 ${merged.length} 本 / ${totalPts} 条；平均长度 ${avg} 字；最短 ${Math.min(...lens)} / 最长 ${Math.max(...lens)}`);
const lack = report.filter(r => r.n < WANT);
if (lack.length) console.log(`不足 ${WANT} 条的：` + lack.map(r => `id${r.id}《${r.title}》${r.n}条`).join('  '));

if (WRITE) {
  fs.copyFileSync(hlPath, hlPath.replace(/\.json$/, '.bak.json'));
  const keep = hl.filter(h => !(h.auto && !haveHl.has(String(h.id)) && merged.some(m => m.id === String(h.id))));
  const next = keep.concat(merged).sort((a, b) => Number(a.id) - Number(b.id));
  fs.writeFileSync(hlPath, JSON.stringify(next, null, 1) + '\n');
  console.log(`\n已写入 highlights.json：条目 ${hl.length} → ${next.length}（原文件备份到 highlights.bak.json）`);
} else {
  const SHOW = 6;
  report.slice(0, SHOW).forEach(r => {
    console.log(`\n── id${r.id}《${r.title}》`);
    r.pts.forEach((p, i) => console.log(`  ${i + 1}. [${p.title}]\n     ${p.text}`));
    if (!r.pts.length) console.log('  （无合格段落）');
  });
  const lowest = report.slice().sort((a, b) => a.n - b.n).slice(0, 5);
  console.log('\n最少的几本：' + lowest.map(r => `id${r.id}${r.n}条`).join(' '));
}

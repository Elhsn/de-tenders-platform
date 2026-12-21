#!/usr/bin/env node
// Refresh public tenders data. No dependencies, Node 20+.
// Safe by design: fetch failures keep existing data and record source errors.
// Never bypasses login/paywalls/403, never invents apply links or dates.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tendersPath = path.join(root, 'data', 'tenders.json');
const sourcesPath = path.join(root, 'data', 'sources.json');
const now = new Date().toISOString();
const UA = { 'user-agent': 'de-tenders-platform/1.0 (+https://github.com/) public tender monitor' };

const FIELDS = [
  ['ERP وتخطيط موارد المؤسسات', ['erp', 'تخطيط موارد', 'odoo', 'sap', 'oracle', 'dynamics', 'نظام متكامل لإدارة']],
  ['ذكاء اصطناعي وبيانات', ['ذكاء اصطناعي', 'الذكاء الاصطناعي', 'artificial intelligence', 'machine learning', 'تعلم آلي', 'chatbot', 'روبوت محادثة', 'تحليل البيانات', 'ذكاء الأعمال', 'business intelligence']],
  ['أمن سيبراني', ['أمن سيبراني', 'الأمن السيبراني', 'cybersecurity', 'جدار ناري', 'firewall', 'fortigate', 'حماية البيانات']],
  ['أنظمة موارد بشرية ورواتب وحضور', ['موارد بشرية', 'رواتب', 'حضور وانصراف', 'hrms', 'payroll', 'بصمة']],
  ['برمجيات وتطبيقات', ['برنامج', 'برمجيات', 'تطبيق', 'نظام إلكتروني', 'software', 'application', 'منظومة إلكترونية', 'فاتورة إلكترونية', 'e-invoicing', 'crm', 'إدارة علاقات العملاء']],
  ['منصات وخدمات رقمية', ['منصة', 'بوابة إلكترونية', 'تحول رقمي', 'digital transformation', 'أتمتة', 'automation', 'rpa', 'إدارة مستندات', 'أرشفة إلكترونية']],
  ['دعم فني وتشغيل أنظمة', ['دعم فني', 'صيانة وتشغيل', 'تشغيل وصيانة', 'تجديد تراخيص', 'license renewal']],
  ['بنية تحتية وشبكات وتراخيص', ['شبكات', 'خوادم', 'سيرفر', 'تراخيص', 'cloud', 'حوسبة سحابية', 'استضافة']],
];
const HARDWARE_ONLY = ['أجهزة حاسب آلي وطابعات', 'توريد أجهزة حاسب', 'طابعات فقط', 'أثاث', 'تكييف'];
const norm = s => String(s || '').toLowerCase().replace(/[ً-ٰٟ]/g, '').replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const strip = html => String(html || '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
  .replace(/\s+/g, ' ').trim();
const canon = url => String(url||'').replace('ecepp.ebrd.com/delta/','ecepp.ebrd.com/').replace(/\/$/,'');
const idFor = url => 't-' + createHash('sha1').update(url).digest('hex').slice(0, 12);

function classify(text) {
  const t = norm(text); const fields = []; const keywords = [];
  for (const [field, words] of FIELDS) {
    const hit = words.filter(w => t.includes(norm(w)));
    if (hit.length) { fields.push(field); keywords.push(...hit); }
  }
  if (!fields.length) return null;
  if (HARDWARE_ONLY.some(h => t.includes(norm(h))) && fields.length === 1 && fields[0].startsWith('بنية')) return null;
  let relevance = 30 + keywords.length * 12;
  if (fields.some(f => f.startsWith('ERP'))) relevance += 25;
  if (fields.some(f => f.startsWith('ذكاء'))) relevance += 20;
  relevance = Math.min(100, relevance);
  return { field: fields[0], fields, matchedKeywords: [...new Set(keywords)],
    relevance, matchReason: `طابقت كلمات: ${[...new Set(keywords)].join('، ')} — المجال الأساسي ${fields[0]}` };
}

async function fetchText(url, timeoutMs = 20000) {
  const res = await fetch(url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

async function hotInformation(source) {
  // WordPress REST API of the tenders category.
  let catId = null;
  try {
    const cats = JSON.parse(await fetchText('https://hotinformation.news/wp-json/wp/v2/categories?search=' + encodeURIComponent('مناقصات') + '&per_page=20'));
    const cat = cats.find(c => norm(c.name).includes('مناقصات')) || cats[0];
    if (cat) catId = cat.id;
  } catch { /* fall through to search */ }
  const url = catId
    ? `https://hotinformation.news/wp-json/wp/v2/posts?categories=${catId}&per_page=50&_fields=id,date,link,title,content,excerpt`
    : 'https://hotinformation.news/wp-json/wp/v2/posts?search=' + encodeURIComponent('مناقصة') + '&per_page=50&_fields=id,date,link,title,content,excerpt';
  const posts = JSON.parse(await fetchText(url));
  const out = [];
  for (const p of posts) {
    const title = strip(p.title?.rendered);
    const body = strip(p.content?.rendered || p.excerpt?.rendered);
    const cls = classify(title + ' ' + body.slice(0, 1500));
    if (!cls) continue;
    out.push({
      id: idFor(p.link), entity: title.split(/[–|-]/)[0].trim() || null,
      description: title, publishedAt: p.date ? new Date(p.date).toISOString() : null, publishedKnown: !!p.date,
      tenderType: null, tenderNumber: null, ...cls, newspaper: 'Hot Information',
      sourceUrl: p.link, applyUrl: null, applyInfo: null,
      deadlineDate: null, deadlineRaw: null, inquiryDate: null, inquiryRaw: null,
      bookletDeadlineDate: null, bookletDeadlineRaw: null, bookletPriceRaw: null, guaranteeRaw: null,
      primarySource: 'hotinformation', firstSeenAt: now, lastUpdatedAt: now,
      fullText: body.slice(0, 4000) || null,
      sources: [{ sourceKey: 'hotinformation', sourceName: source.name, sourceUrl: p.link, applyUrl: null }],
    });
  }
  return { scanned: posts.length, tenders: out };
}

async function ebrd(source) {
  // Public ECEPP notices listing; parse notice links only, no login.
  const html = await fetchText('https://ecepp.ebrd.com/delta/viewNotice.html', 20000).catch(() => fetchText('https://ecepp.ebrd.com/', 20000));
  const links = [...html.matchAll(/href="([^"]*viewNotice[^"]*)"[^>]*>([^<]{8,200})</gi)];
  const out = [];
  for (const [, href, label] of links.slice(0, 100)) {
    const url = new URL(href.replace(/&amp;/g, '&'), 'https://ecepp.ebrd.com').href;
    const title = strip(label);
    if (!/egypt|مصر/i.test(title + html.slice(Math.max(0, html.indexOf(label) - 300), html.indexOf(label) + 300))) continue;
    const cls = classify(title);
    if (!cls) continue;
    out.push({
      id: idFor(url), entity: null, description: title, publishedAt: null, publishedKnown: false,
      tenderType: null, tenderNumber: null, ...cls, newspaper: null,
      sourceUrl: url, applyUrl: null, applyInfo: null,
      deadlineDate: null, deadlineRaw: null, inquiryDate: null, inquiryRaw: null,
      bookletDeadlineDate: null, bookletDeadlineRaw: null, bookletPriceRaw: null, guaranteeRaw: null,
      primarySource: 'ebrd', firstSeenAt: now, lastUpdatedAt: now, fullText: null,
      sources: [{ sourceKey: 'ebrd', sourceName: source.name, sourceUrl: url, applyUrl: null }],
    });
  }
  return { scanned: links.length, tenders: out };
}

async function healthCheck(source) {
  source.lastCheckedAt = now;
  try {
    const res = await fetch(source.url, { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(25000) });
    try { await res.body?.cancel(); } catch { /* ignore */ }
    if (res.status === 401 || res.status === 403) {
      source.accessStatus = 'مقيد/يحتاج تسجيل دخول';
      source.lastError = `رد المصدر بحالة ${res.status}؛ لم يتم تجاوز الحماية`;
    } else if (res.ok) {
      // A reachable homepage does not lift a known login/paywall restriction.
      if (String(source.accessStatus).includes('مقيد')) { /* keep restricted status */ }
      else if (!String(source.accessStatus).startsWith('يعمل')) source.accessStatus = 'يعمل';
      source.lastSuccessAt = now; if (!String(source.accessStatus).includes('مقيد')) source.lastError = null;
    } else {
      source.accessStatus = 'فشل الوصول';
      source.lastError = `رد المصدر بحالة ${res.status}`;
    }
  } catch (e) {
    if (!String(source.accessStatus).includes('مقيد')) source.accessStatus = 'فشل الوصول';
    source.lastError = 'تعذر الوصول: ' + String(e.cause?.code || e.message || e).slice(0, 200);
  }
}

async function main() {
  let tendersData, sourcesData;
  try {
    tendersData = JSON.parse(await readFile(tendersPath, 'utf8'));
    sourcesData = JSON.parse(await readFile(sourcesPath, 'utf8'));
  } catch (e) {
    console.error('Data file unreadable:', e.message);
    process.exit(1);
  }
  const tenders = tendersData.tenders || [];
  const sources = sourcesData.sources || [];
  const byUrl = new Map(), byKey = new Map();
  for (const t of tenders) {
    if (t.sourceUrl) byUrl.set(canon(t.sourceUrl), t);
    for (const s of t.sources || []) if (s.sourceUrl) byUrl.set(canon(s.sourceUrl), t);
    byKey.set(norm(t.entity) + '|' + norm(t.description), t);
  }
  const fetchers = { hotinformation: hotInformation, ebrd };
  let added = 0;
  for (const source of sources) {
    const fn = fetchers[source.key];
    if (fn) {
      try {
        const { scanned, tenders: fresh } = await fn(source);
        source.scanned = scanned; source.relevant = fresh.length; source.newCount = 0;
        source.lastCheckedAt = now; source.lastSuccessAt = now; source.lastError = null;
        if (!String(source.accessStatus).startsWith('يعمل')) source.accessStatus = 'يعمل';
        for (const t of fresh) {
          const existing = byUrl.get(canon(t.sourceUrl)) || byKey.get(norm(t.entity) + '|' + norm(t.description));
          if (existing) {
            const known = new Set((existing.sources || []).map(s => s.sourceUrl));
            for (const s of t.sources) if (!known.has(s.sourceUrl)) (existing.sources ||= []).push(s);
            existing.lastUpdatedAt = now;
          } else {
            tenders.push(t); byUrl.set(canon(t.sourceUrl), t);
            byKey.set(norm(t.entity) + '|' + norm(t.description), t);
            added++; source.newCount++;
          }
        }
        console.log(`${source.key}: scanned=${scanned} relevant=${fresh.length} new=${source.newCount}`);
      } catch (e) {
        source.lastCheckedAt = now; source.newCount = 0;
        source.lastError = 'تعذر الجلب: ' + String(e.cause?.code || e.message || e).slice(0, 200);
        console.log(`${source.key}: fetch failed (${source.lastError}); keeping existing data`);
      }
    } else {
      await healthCheck(source);
    }
  }
  tenders.sort((a, b) => (b.relevance || 0) - (a.relevance || 0));
  const meta = { generatedAt: now, tenderCount: tenders.length, sourceCount: sources.length,
    note: 'بيانات عامة مجمعة من مصادر منشورة؛ الحقول غير المذكورة في المصدر تظهر غير مذكور.' };
  await writeFile(tendersPath, JSON.stringify({ meta, tenders }, null, 1) + '\n');
  await writeFile(sourcesPath, JSON.stringify({ meta, sources }, null, 1) + '\n');
  console.log(`Done: ${tenders.length} tenders (${added} new), ${sources.length} sources checked.`);
}
main();

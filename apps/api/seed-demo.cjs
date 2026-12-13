// Demo members for trying the site: npm run seed:demo  (add -- --remove to delete them all).
// Emails are demoNNN@example.com (a reserved domain) and no mail is sent. Never run on a live platform.
require('dotenv').config();
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const mysql = require('mysql2/promise');
const { createClient } = require('@supabase/supabase-js');

const args = process.argv.slice(2);
const remove = args.includes('--remove');
const count = Number(args.find(a => /^\d+$/.test(a)) || 200);
const PENDING_EVERY = 20; // every 20th account is left waiting for activation, without a profile
const isDemo = email => /^demo\d{3}@example\.com$/.test(email || '');

const male = ['أحمد', 'محمد', 'عمر', 'خالد', 'يوسف', 'سامر', 'طارق', 'ليث', 'زيد', 'حمزة', 'معاذ', 'أنس', 'بشار', 'رامي', 'فادي', 'مؤمن', 'قصي', 'عبدالله', 'إبراهيم', 'نادر'];
const female = ['سارة', 'لينا', 'نور', 'دانا', 'رهف', 'آية', 'مريم', 'هبة', 'رنا', 'ديما', 'شهد', 'لمى', 'ياسمين', 'تالا', 'فرح', 'أسيل', 'بتول', 'سلمى', 'روان', 'جود'];
const cities = { JO: ['عمان', 'إربد', 'الزرقاء', 'العقبة', 'السلط', 'مادبا'], SA: ['الرياض', 'جدة', 'الدمام', 'مكة'], AE: ['دبي', 'أبوظبي', 'الشارقة', 'العين'] };
const bios = ['أبحث عن شريك حياة جاد يقدّر الأسرة والاحترام المتبادل.', 'هادئ الطباع وأحب الاستقرار والحوار الصريح.', 'أعمل بدوام كامل وأقضي وقت فراغي مع العائلة.', 'متفائل بطبعي وأؤمن أن التفاهم أساس كل بيت.', 'أحب التعلم والقراءة وأبحث عن شخص طموح.'];
const goals = ['تكوين أسرة مستقرة خلال سنة', 'زواج مبني على التفاهم والمودة', 'التعارف بجدية بحضور الأهل', 'شريك يشاركني بناء المستقبل'];
const interests = ['القراءة', 'السفر', 'الرياضة', 'الطبخ', 'القهوة', 'التصوير', 'التقنية', 'المشي', 'الفن', 'التطوع'];
const marital = ['single', 'single', 'single', 'single', 'divorced', 'widowed'];
const pick = (list, i) => list[i % list.length];

/** Deterministic profile for demo account number n (1-based). */
function profile(n) {
  const gender = n % 2 ? 'female' : 'male';
  const country = n % 10 < 7 ? 'JO' : n % 10 < 9 ? 'SA' : 'AE';
  const age = 20 + (n * 7) % 26;
  const birth = new Date(); birth.setUTCFullYear(birth.getUTCFullYear() - age); birth.setUTCDate(birth.getUTCDate() - (n * 13) % 300);
  return {
    name: pick(gender === 'female' ? female : male, Math.floor(n / 2)), gender, country, city: pick(cities[country], Math.floor(n / 3)),
    birth: birth.toISOString().slice(0, 10), bio: pick(bios, n), goals: pick(goals, Math.floor(n / 2)), marital: pick(marital, n),
    interests: [0, 3, 7].map(k => pick(interests, n + k)), verified: n % 6 === 0,
  };
}

async function main() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: key, DATABASE_URL } = process.env;
  if (!SUPABASE_URL || !key || !DATABASE_URL) throw new Error('Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and DATABASE_URL in apps/api/.env');
  if (!Number.isInteger(count) || count < 1 || count > 999) throw new Error('Count must be 1-999');
  const admin = createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } }).auth.admin;
  const existing = new Map();
  for (let page = 1; ; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    for (const u of data.users) if (isDemo(u.email)) existing.set(u.email, u.id);
    if (data.users.length < 200) break;
  }
  const db = await mysql.createConnection({ uri: DATABASE_URL, timezone: 'Z' });
  try {
    if (remove) {
      for (const [email, id] of existing) {
        await db.execute('delete from auth_users where id=?', [id]);
        const { error } = await admin.deleteUser(id);
        if (error) throw new Error(email + ': ' + error.message);
      }
      console.log(`Removed ${existing.size} demo accounts`);
      return;
    }
    let password = process.env.DEMO_PASSWORD;
    if (!password) {
      password = 'Demo-' + randomBytes(5).toString('hex');
      fs.appendFileSync(__dirname + '/.env', `\n# Shared password of the demo accounts (npm run seed:demo)\nDEMO_PASSWORD=${password}\n`);
    }
    const numbers = Array.from({ length: count }, (_, i) => i + 1);
    let created = 0;
    const one = async n => {
      const email = `demo${String(n).padStart(3, '0')}@example.com`;
      const pending = n % PENDING_EVERY === 0;
      let id = existing.get(email);
      if (!id) {
        const { data, error } = await admin.createUser({ email, password, email_confirm: !pending });
        if (error) throw new Error(email + ': ' + error.message);
        id = data.user.id;
        created++;
      }
      if (pending) return;
      const p = profile(n);
      await db.execute('insert into auth_users(id) values(?) on duplicate key update id=id', [id]);
      await db.execute(`insert into profiles(id,display_name,birth_date,gender,country,city,bio,marital_status,goals,interests,verified_at)
        values(?,?,?,?,?,?,?,?,?,?,${p.verified ? 'now(3)' : 'null'}) on duplicate key update id=id`,
        [id, p.name, p.birth, p.gender, p.country, p.city, p.bio, p.marital, p.goals, JSON.stringify(p.interests)]);
      await db.execute('insert into preferences(user_id) values(?) on duplicate key update user_id=user_id', [id]);
    };
    // A few at a time: fast enough without tripping Supabase limits.
    for (let i = 0; i < numbers.length; i += 4) await Promise.all(numbers.slice(i, i + 4).map(one));
    const pendingCount = numbers.filter(n => n % PENDING_EVERY === 0).length;
    console.log(`${count} demo accounts ready (${created} new): ${count - pendingCount} active with profiles, ${pendingCount} waiting for activation`);
    console.log(`Sign in as demo001@example.com … with password: ${password}`);
  } finally {
    await db.end();
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });

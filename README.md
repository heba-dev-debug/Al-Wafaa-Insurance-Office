# مكتب الوفاء للتأمين: نظام إدارة المكتب

نظام إلكتروني لإدارة **مكتب الوفاء للتأمين** بدل ملفات Excel والدفاتر الورقية. فيه العملاء ومركباتهم وعقاراتهم، وبوالص كل أنواع التأمين، ورخص المركبات والرخص الشخصية، والذمم والدفعات مربوطة بالدفتر والصفحة والسند. وكمان بيستورد بيانات Excel الحالية، وبيذكّر العملاء على **واتساب** قبل ما تنتهي وثائقهم، وبيعطي الموظفين قائمة متابعة يومية لحد التجديد. وفيه تقارير، وسجل لكل تعديل، وبوابة يشوف فيها العميل وثائقه.

- **المتطلبات الكاملة:** [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md). وفكرة المكتب الأصلية زي ما وصلت: [docs/ORIGINAL-SPEC.md](docs/ORIGINAL-SPEC.md).
- **المبدأ الأول:** الخصوصية والدقة التامة قبل أي ميزة. ولا شيكل بيضيع، ولا سجل بينمسح (D-15، D-16، D-17).
- **التواصل مع العملاء:** واتساب بس، رسالة أو مكالمة. الـSMS جاهز بالنظام بس معطّل (D-22).
- **الوصول:** من أي مكان وأي جهاز، للموظفين وللعملاء (D-26، D-27).
- **اللغة:** عربي (RTL). الإنجليزي بعد الإطلاق (D-11).
- **الشكل:** التصميم المعتمد من المكتب [design/wafaa-prototype.html](design/wafaa-prototype.html) (D-10).

## الفريق

| | مين | GitHub | شو بتعمل |
|---|---|---|---|
| **A** | **هبة** | `@heba-dev-debug` | الإعداد والنشر، الموظفين والصلاحيات وسجل التعديلات، **الفلوس** (الذمم، الدفعات، كشف الحساب، الصندوق)، الأرشيف والملفات، **استيراد Excel**، النسخ الاحتياطي والأمان |
| **B** | **دانة** | `@dana-mariam` | نظام التصميم والدخول، **العملاء والمركبات**، **البوالص والرخص**، **التنبيهات والمتابعة وواتساب**، البحث واللوحات والتقارير، **بوابة العميل** |

> **التقسيم حسب الأقسام (D-43):** كل وحدة ماسكة أقسامها **كاملة**، من قاعدة البيانات للشاشة. واللي بتخلّص أقسامها بتكمّل من أقسام الثانية عادي. وكل مهمة بـ Issue و PR صغير ([docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)).
>
> **الصلاحيات:** الاثنتين بنفس الصلاحيات على كل إشي من يوم الصفر، وكل الأسرار بخزنة مشتركة. ما في خطوة بتستنى شخص معيّن (D-44، [docs/ACCOUNTS.md](docs/ACCOUNTS.md)).

## الحالة الحالية

| | |
|---|---|
| فكرة المكتب والقرارات الأساسية | ✅ ([docs/ORIGINAL-SPEC.md](docs/ORIGINAL-SPEC.md)، [docs/DECISIONS.md](docs/DECISIONS.md)) |
| المتطلبات | ✅ ([docs/REQUIREMENTS.md](docs/REQUIREMENTS.md)) |
| التصميم | ✅ معتمد من المكتب (22 شاشة بـ [design/wafaa-prototype.html](design/wafaa-prototype.html)) |
| تحليل ملفات Excel والدفاتر | ⏳ بيستنى نسخة من المكتب ([docs/DATA-IMPORT.md](docs/DATA-IMPORT.md)) |
| أسئلة المكتب | 🔄 ([docs/CLIENT-QUESTIONS.md](docs/CLIENT-QUESTIONS.md)) |
| قاعدة البيانات | ⬜ (المسودة بـ [docs/DATABASE.md](docs/DATABASE.md)) |
| البرمجة | ⬜ |

الخطة الكاملة بـ [docs/PLAN.md](docs/PLAN.md).

## التقنيات

| الجزء | التقنية |
|---|---|
| الواجهة والسيرفر | [Next.js](https://nextjs.org) 16 (App Router) + TypeScript |
| التنسيق | Tailwind CSS v4، والألوان والخط (IBM Plex Sans Arabic) من `design/base.css` |
| قاعدة البيانات وتسجيل الدخول | [Supabase](https://supabase.com) (PostgreSQL + Auth + RLS)، منطقة Frankfurt |
| الملفات (صور السندات والبوالص والرخص) | Supabase Storage، bucket خاص بروابط مؤقتة |
| المهام المجدولة | `pg_cron` جوّا القاعدة (التنبيهات اليومية) |
| واتساب | زر برسالة جاهزة من أول يوم (مجاني)، والإرسال التلقائي عبر WhatsApp Cloud API لما يتوثّق حساب المكتب (D-22) |
| Excel | SheetJS بالمتصفح للقراءة والتصدير (D-31) |
| الاستضافة | Cloudflare Workers عبر OpenNext، والنشر من GitHub Actions |
| النسخ الاحتياطي | GitHub Actions نسخة يومية مشفّرة مع تجربة استرجاع، و Supabase Pro (D-33) |

## ابدأ من هون 👋

**أول مرة بالمشروع؟** اقرأ بالترتيب: هاد الملف ← [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) ← [docs/DECISIONS.md](docs/DECISIONS.md) ← [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) ← دورك بـ [docs/PLAN.md](docs/PLAN.md).

**الاثنتين:** [docs/BUILD.md](docs/BUILD.md) (كيف بنبني أي قسم) و [docs/ACCOUNTS.md](docs/ACCOUNTS.md) (الحسابات).

### إذا إنتِ A (هبة)
← **[docs/PLAN-A.md](docs/PLAN-A.md)**، و [docs/DATABASE.md](docs/DATABASE.md)، و [docs/DATA-IMPORT.md](docs/DATA-IMPORT.md)، و [docs/BACKUP.md](docs/BACKUP.md)

### إذا إنتِ B (دانة)
← **[docs/PLAN-B.md](docs/PLAN-B.md)**، و [docs/DATABASE.md](docs/DATABASE.md)، و [design/README.md](design/README.md)

## التشغيل على جهازك

> ⏳ المشروع لسا ما انعمل (مهمة 0.4). هاي الأوامر بتشتغل بعدها.

المتطلبات: Node.js 20 أو أحدث، و Git. وعلى **Windows**: [Microsoft Visual C++ Redistributable (x64)](https://aka.ms/vs/17/release/vc_redist.x64.exe)، لأن أداة Cloudflare (`workerd`) بتحتاجه.

```bash
git clone https://github.com/heba-dev-debug/Al-Wafaa-Insurance-Office.git
```
```bash
cd Al-Wafaa-Insurance-Office
```
```bash
npm install
```
```bash
cp .env.example .env.local
```
وعبّي المفاتيح من الخزنة المشتركة ([docs/ACCOUNTS.md](docs/ACCOUNTS.md))، وبعدين:
```bash
npm run dev
```
بيفتح على `http://localhost:3000`.

**لتشوف التصميم:** افتح `design/wafaa-prototype.html` بالمتصفح (دبل كليك)، واكبس "دخول" وتنقّل من القائمة.

## هيكل المجلدات (المخطّط)

```
app/(staff)/      شاشات الموظفين، مجلد لكل قسم (customers/، policies/، finance/…)
app/(portal)/     بوابة العميل والرابط الخاص
app/login/        تسجيل الدخول والتحقق بخطوتين
components/       المكوّنات المشتركة (نظام التصميم)
components/staff/ مكوّنات الشاشات، مجلد لكل قسم
components/portal/ مكوّنات بوابة العميل
lib/queries/      القراءة، ملف لكل قسم
lib/actions/      الكتابة، ملف لكل قسم
lib/auth/         الدخول والصلاحيات
supabase/         migrations + seed + اختبارات
design/           التصميم المعتمد و base.css
brand/            اللوجو والألوان
docs/             التوثيق
private/          أجوبة المكتب وملفاته الخاصة، ⛔ مش على GitHub
data/             ملفات Excel الحقيقية، ⛔ مش على GitHub
```
كل قسم صاحبته بتكتب ملفاته بكل هالمجلدات. مين ماسك أي قسم: [docs/PLAN.md](docs/PLAN.md).

## التوثيق

| الملف | شو فيه |
|---|---|
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | **شو طالب المكتب:** كل الأقسام بالتفصيل (R-1 لـ R-19) |
| [docs/ORIGINAL-SPEC.md](docs/ORIGINAL-SPEC.md) | فكرة المكتب زي ما وصلت، بدون تعديل بالمضمون |
| [docs/PLAN.md](docs/PLAN.md) | المراحل والمهام، ومين مسؤول عن كل مهمة |
| [docs/PLAN-A.md](docs/PLAN-A.md) | **خطة A (هبة):** أقسامها أسبوع بأسبوع، وبطاقة لكل شاشة |
| [docs/PLAN-B.md](docs/PLAN-B.md) | **خطة B (دانة):** أقسامها أسبوع بأسبوع، وبطاقة لكل شاشة |
| [docs/BUILD.md](docs/BUILD.md) | **كيف بنبني أي قسم:** الترتيب، الصفحات والمكوّنات، جلب البيانات، قواعد العرض، الممنوعات، واتساب |
| [docs/ACCOUNTS.md](docs/ACCOUNTS.md) | **الحسابات والأسرار:** مين عضو وين، والخزنة المشتركة، وشو بنعمل إذا تسرّب مفتاح |
| [docs/DATABASE.md](docs/DATABASE.md) | الجداول والعلاقات والحالات والصلاحيات والدوال والاختبارات، وأشكال البيانات |
| [docs/DATA-IMPORT.md](docs/DATA-IMPORT.md) | نقل بيانات Excel خطوة بخطوة، والمطابقة شيكل بشيكل |
| [docs/BACKUP.md](docs/BACKUP.md) | النسخ الاحتياطي والاسترجاع وتجربته |
| [docs/DECISIONS.md](docs/DECISIONS.md) | كل القرارات وليش |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) | طريقة الشغل: Git، الفروع، الـ PR، قاعدة البيانات |
| [docs/CLIENT-QUESTIONS.md](docs/CLIENT-QUESTIONS.md) | الأسئلة للمكتب، وشو انجاوب منها |
| [docs/LAUNCH.md](docs/LAUNCH.md) | قائمة جاهزية الإطلاق |

## قواعد مهمة

1. **ما في مفاتيح سرية بالكود ولا بأي ملف بالمستودع.** بالخزنة المشتركة، و GitHub Secrets، و `.env.local` على الجهاز ([docs/ACCOUNTS.md](docs/ACCOUNTS.md)).
2. **بيانات العملاء ما بتطلع برّا الإنتاج.** ولا ملف Excel ولا `data/` ولا `private/` على GitHub، ولا أسماء حقيقية بالبيانات التجريبية (D-32).
3. **أي تعديل على قاعدة البيانات بملف migration.** ما في تعديل يدوي من لوحة Supabase.
4. **الفلوس دقيقة:** المتبقي محسوب دايمًا، والدفعة ما بتنمسح ولا بتتعدّل، والتصحيح بقيد عكسي (D-15).
5. **السيرفر هو اللي بيقرر** المبالغ والحالات والصلاحيات، مش المتصفح (D-36).

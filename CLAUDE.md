# CLAUDE.md — قواعد العمل في مستودع منصّة البراك

> المرجع الملزم لبرنامج المُدَّكِر: `MUDDAKIR_RULES.md` (اقرأه كاملاً قبل أيّ عملٍ يمسّه).
> المرجع الملزم لقفل الحضور: `docs/ATTENDANCE_LOCK_RULES.md` (اقرأه قبل أيّ عملٍ يمسّ قفل يوم الحضور).
> المرجع الملزم للتوطين (ar/en/ru): `docs/I18N_GLOSSARY.md` (اقرأه قبل أيّ ترجمةٍ في `src/i18n/en` أو `src/i18n/ru`).

## الفحص والاختبارات (ويندوز)

- **على هذا الجهاز (ويندوز) لا يُشغَّل `vitest` محليّاً.** الفحص المحلّيّ = `tsc` + `lint` + `build` فقط.
- الاختبارات الكاملة تجري على CI، وتُتابَع عبر `gh pr checks --watch` **في المقدّمة**.
- **لا يُترَك أيّ أمر في الخلفيّة لانتظاره** (لا `run_in_background`، ولا حلقات انتظارٍ خلفيّة).

## الحسابات

- **حسابات البراك الوحيدة:** GitHub `halghatalbarrak`، وبريد Git `thmny88@gmail.com`، وVercel فريق `albarrak11` بحساب `thmny88`. أيّ ظهور لـ `alameen5509` أو `marsa1` أو `smsmf123321-afk` أو `istedama-creator` أو `albtaqtalsyahyt-sketch` يعني توقّفاً فوريّاً وإبلاغ المدير.
- **الدفع يمرّ عبر credential helper المحلّيّ المربوط بـ`.gh-albrrak`.** إن ظهر `alameen5509` أو أيّ حسابٍ ممنوع في أيّ ناتج، فتوقّف وأبلغ المدير فوراً. لا تُكمل أيّ عمليّة.
- **لا تستعمل `-c user.email=…` ولا `-c user.name=…` في أيّ أمر git.** اعتمد على إعداد المستودع المحلّيّ وحده، وتحقّق قبل كلّ commit أنّ `git config user.email` يساوي `thmny88@gmail.com`، وإلّا فتوقّف.

## الدفع والدمج

- الدفع وفتح الـ PR بحساب `halghatalbarrak`، وهويّة git للـ commits بريدها `thmny88@gmail.com`.
- **صدِّر `GH_CONFIG_DIR` صراحةً في بداية كلّ أمرٍ فيه `gh` أو `git push`** (لا تعتمد على `.claude/settings.local.json` وحده):
  - في Bash: `export GH_CONFIG_DIR="C:\Users\mmosa\.gh-albrrak"`
  - في PowerShell: `$env:GH_CONFIG_DIR = "C:\Users\mmosa\.gh-albrrak"`
- **الحارس قبل كلّ `push` أو دمج** — تحقّق أنّ الحساب النشط اسمه `halghatalbarrak` **تحديداً**، وإلّا فتوقّف:
  ```
  export GH_CONFIG_DIR="C:\Users\mmosa\.gh-albrrak"
  gh api user -q .login   # يجب أن يُرجع halghatalbarrak بالضبط، وإلّا توقّف
  ```
  (لا تستعمل `gh auth switch` ولا `gh auth status` — استعمل `gh api user -q .login` حصراً.)
- لا تغيّر إعدادات gh الافتراضيّة (`~/.config/gh`)، ولا تُسجّل خروج أيّ حسابٍ منها.
- لا دمج بلا إذنٍ صريح.

## أمان البيانات (ملزِم)

- **لا أسماء ولا جوالات ولا أيّ بيانٍ شخصيّ في مخرجات أيّ workflow أو سكربت CI.** المسموح: أعداد، ومعرّفات مقتطعة (أوّل ٨ أحرف)، وأسماء الحلقات/البرامج.
- **ممنوع الاتصال بقاعدة الإنتاج من هذا الجهاز** أو طباعة أيّ رابط اتصال أو كلمة سرّ — قراءة الإنتاج عبر workflow الـCI فقط.
- **لا تطبع قيمة `DATABASE_URL` أو `DIRECT_URL` أو أيّ رابط يبدأ بـ`postgresql://`** — في أيّ أمر، أيّ ناتج، أيّ ملف مؤقّت.
- **إن ظهر رابط اتصال في أيّ ناتج:** توقّف فوراً، اذكر المسار فقط (بلا قيمة)، وأبلغ المدير.
- **قواعد deny في `.claude/settings.local.json`** تمنع تنفيذ أيّ أمر يحتوي `postgresql://` أو `DIRECT_URL=` أو `DATABASE_URL=`.

## ترتيب العرض بالتاريخ

- **الأحدث أوّلاً في كلّ عرض**، والترتيب من `src/lib/date-order.ts` وحده: `dayColumns` لأعمدة الأيّام (اليوم أو آخر يوم حلقة بجانب الأسماء، ثمّ الأقدم، بلا أيّامٍ قادمة)، و`newestFirst` للقوائم والسجلّات، و`upcomingFirst` للمواعيد القادمة (الأقرب أوّلاً)، و`chartOrder` للرسوم (الأحدث يميناً).

## أسلوب العمل

- **ممنوع `gh auth` بكل أوامره (switch/login/logout/token).** للتحقّق من الحساب استعمل `gh api user -q .login` فقط.
- **نفّذ بلا استئذان، ولا تنتظر موافقة على الخطط.**
- اعرض الحصر أو الخطة ثم ابدأ فوراً، في سطرٍ واحد.
- **لا تسأل «هل أبدأ؟» أو «أيّ مسار؟».** اختر الأنسب، واذكر ما اخترته في سطر.
- التوقّف فقط عند ⚠️ ظهور حسابٍ أو فريقٍ أو مشروع غير مذكور في هذه التعليمات.
- **worktree فقط عند تشغيل وكلاء متوازين.** العمل التسلسليّ (وكيلٌ واحد بالتسلسل) يجري في المجلد الرئيسيّ على فرعٍ جديد (`git switch -c feat/…`)، لا worktree.
- **بعد دمج PR أيّ worktree، احذف مجلده وفرعه المحلّيّ فوراً** (`git worktree remove` ثم `git branch -D`).
- **لا تُنشئ worktree داخل مجلد المستودع.** المسار الصحيح دائماً: `D:\PROGRAM\albrrak-wt-<اسم>`.

## الـruleset وسياقات الفحوصات المطلوبة

- **لا يُضاف سياق إلى `required_status_checks`** إلا باسمه الحرفي كما يظهر في `gh pr checks` لـPR فعلي، وبعد اختبار PR تجريبي يُدمج بنجاح قبل الاعتماد.
- **الفحوص الإلزامية الخمسة في `main-protection`:** `tsc + lint + build` · `server rule tests (Postgres)` · `prod schema in sync (migrate status)` · `تحقّق من بريد المؤلف (thmny88 فقط)` · `E2E (Playwright)` — أُضيف الأخير فحصاً إلزاميّاً خامساً في الـruleset.

## قواعد commit وPR (للوكيل)

- **استعمل Bash لا PowerShell** في كل أوامر git/gh — Bash هو المحدّد في CLAUDE.md.
- **وصف commit وPR من ملف** (`git commit -F /tmp/msg.txt` و`gh pr create --body "$(cat file)"`) — لا تكتب الوصف مضمَّناً في السطر الواحد.
- **وكيلٌ واحد بالتسلسل** في `D:\PROGRAM\albrrak` مباشرةً — لا worktree إلا عند تشغيل وكلاء متوازين.
- **حدِّث `HANDOFF.md` قبل `/clear`** — أضف سطر «مدموج ✅ PR #N» لكل PR اندمج في الجلسة.

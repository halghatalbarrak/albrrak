import { setTestClassDays } from "./src/lib/circle-days";

// كثيرٌ من اختبارات الخادم يسجّل في «اليوم» الحقيقيّ وما حوله، وقد يوافق جمعةً أو سبتاً. فتُعدّ الأيّام
// القريبة كلّها أيّام حلقةٍ فيها. واختبار أيّام الحلقات نفسه يُلغي هذا ويستعمل تواريخ ثابتة.
const DAY = 86_400_000;
setTestClassDays(Array.from({ length: 81 }, (_, i) => new Date(Date.now() + 3 * 3_600_000 + (i - 40) * DAY).toISOString().slice(0, 10)));

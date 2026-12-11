# ניווט — ספר לימוד חי

קורס אינטראקטיבי בעברית ללימוד עצמי של ניווט יבשתי: קריאת מפה טופוגרפית, קווי גובה ותבליט, מצפנים וכלי ניווט,
התאמת מפה לשטח ושטח למפה, בניית ציר, לימוד ושינון ציר, ניווט בשטח עם מפה וניווט במפה סגורה. שמונה פרקי ליבה,
ושני מסלולים: מודול צבאי (פרק 9) ומודול אזרחי (פרק 10).

המפות של התרגילים והשאלות מחוללות (`src/terrain/`): תבליט מרעש עם זרע, ניקוז ושחיקה של נחלים, קווי גובה כל 10 מ'
עם קו ראשי כל 100 מ', ועליהם יישובים, דרכים, נקודות גובה ורשת קואורדינטות בסגנון רשת ישראל. אותו זרע נותן תמיד
אותה מפה, כך ששאלה יכולה לסמוך על הגבהים והמרחקים שבה.

הפלטפורמה לקוחה מהקורס "אינפי 2" (infi2lab): Astro 7, Preact, MDX ו-KaTeX, בעיצוב של "ספר חי". סוגי השאלות
החדשים: אזימוט (`azimuth`), נ"צ (`gridref`) וסימון נקודה במפה (`mappoint`).

**מצב:** הפלטפורמה, מפת הקורס (10 פרקים, 46 שיעורים), מנוע המפות, ופרקים 1–8, כל ליבת הקורס (כולל איורי התלת-ממד, החתך הטופוגרפי, המצפנים וכלי הניווט, הנוף מנקודה בשטח, בונה הצירים, שינון הציר, וההליכה בשטח במפה פתוחה ובמפה סגורה), מוכנים.

```powershell
npm install
npm run dev            # http://localhost:4321 ; the map presets: /dev/map/
npx vitest run         # terrain + unit tests (from PowerShell, cwd with an uppercase drive letter)
npm run lint:content   # schemas, TeX, objectives, map references, question-bank completeness
npm run check          # astro check
npm run build          # static site -> dist/
npm run e2e            # Playwright against the preview server on :4421
```

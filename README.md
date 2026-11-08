# מה אוכלים? — Cloudflare Worker

זוהי גרסת Cloudflare Workers עם Static Assets. היא מתאימה לפריסה שמריצה `npx wrangler deploy`.

האפליקציה מיועדת למשפחה אחת וכוללת כמה ילדים וכמה הורים. לכל הורה יש שם וקוד אישי משלו. באזור ההורה ניתן להוסיף או למחוק ילדים והורים, לראות בחירות נפרדות לכל ילד ולשנות את השם או הקוד של ההורה הפעיל.

## מבנה המאגר

- `worker.js` — ה-API, השמירה ושליחת המייל.
- `wrangler.jsonc` — הגדרות Worker והאתר הסטטי.
- `meal-planner/` — קובצי האתר וה-PWA.

אין להשתמש בקובץ `_redirects`; הניתוב למסך הראשי מוגדר באמצעות `not_found_handling` בתוך `wrangler.jsonc`.

## הגדרות Cloudflare

פקודת הפריסה היא:

```bash
npx wrangler deploy
```

לאחר הפריסה יש להוסיף ל-Worker חיבור KV בשם המדויק `MEAL_PLANNER` ולבצע Deploy נוסף.

Variables and Secrets:

- `PARENT_PIN` — הקוד ההתחלתי של ההורה הראשון (לאחר מכן אפשר לשנות אותו בתוך האפליקציה).
- `PARENT_EMAIL` — המייל של ההורה.
- `RESEND_API_KEY` — מפתח Resend, כ-Secret.
- `RESEND_FROM` — כתובת שולח מאומתת, אופציונלי.

לבדיקה, פותחים `/api` בסוף כתובת האתר. תשובת JSON מעידה שה-Worker וה-KV מחוברים.

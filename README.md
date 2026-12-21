# דפי נחיתה שעובדים בשבילך

הסיסטם של טל בשור לבניית דף נחיתה מקצועי בעברית, שלב אחרי שלב, עם Claude Code. מהאפיון ועד ליד שמגיע ל-CRM.

## לפני ההתקנה: Node

הסיסטם צריך במחשב את Node, בגרסה 22.12 ומעלה. בודקים בטרמינל: `node -v`. הפקודה לא נמצאה, או שהגרסה ישנה יותר → מורידים את הגרסה שמסומנת LTS מ-https://nodejs.org ומתקינים. אחרי ההתקנה סוגרים את Claude Code ופותחים מחדש. (`/page-start` בודק את זה בעצמו, ועוצר אם חסר.)

## עלויות

רוב הדרך חינמית, אבל דף של עסק באוויר עולה כסף: האחסון ב-Vercel דורש לשימוש מסחרי חבילה בתשלום, ודומיין עולה אם אין. כל המחירים במקום אחד: `plugins/tal-landing-pages/references/costs.md`.

## התקנה

בתוך Claude Code, שורה אחת בכל פעם:

    /plugin marketplace add talbs1988-dotcom/tal-landing-pages
    /plugin install tal-landing-pages@tal-landing-pages

ואז סוגרים את Claude Code ופותחים מחדש.

## מתחילים

    /page-start

ומשם, בכל רגע: `/page` — איפה אני ומה עכשיו.

## עם מוח העסק

יש כבר מוח עסק (התיקייה הראשית שהפלאגין tal-office בונה)? פותחים את Claude בתיקייה הראשית של המוח ומקלידים `/page-start`. דפי הנחיתה נפתחים כפרויקט ב-`projects/landing-pages`, נרשמים במפת העסק, ולוקחים את פרטי העסק מתעודת הזהות. עובדים מהתיקייה הראשית, בלי לפתוח תיקייה נפרדת.

אין מוח? לא צריך אותו. `/page-start` בונה לבד תיקייה ראשית לעסק באותו מבנה, עם דפי הנחיתה ב-`projects/landing-pages`. מי שיקים מוח אחר כך באותה תיקייה ימצא אותם במקום. מי שהתחיל בגרסה קודמת, בתיקייה `סיסטם דפי נחיתה`, ממשיך מאותו מקום.

## עדכון

מבקשים מ-Claude Code: "תעדכן את הפלאגין tal-landing-pages". או בטרמינל, שורה אחת בכל פעם:

    claude plugin marketplace update tal-landing-pages
    claude plugin update tal-landing-pages@tal-landing-pages

ואז סוגרים את Claude Code ופותחים מחדש. הדפים שכבר נבנו לא משתנים.

## השלבים

| שלב              | פקודה           |
| ---------------- | --------------- |
| 0. הכנה          | `/page-start`   |
| 1. אפיון         | `/page-brief`   |
| 2. קופי          | `/page-copy`    |
| 3. עיצוב         | `/page-design`  |
| 4. משפטי ונגישות | `/page-legal`   |
| 5. בדיקה         | `/page-check`   |
| 6. עלייה לאוויר  | `/page-live`    |
| 7. חיבורים       | `/page-connect` |

המדריך המלא: guide.tal-b.com/landing-pages

## קרדיטים

הפלאגין מתקין כלים חיצוניים מהמקור שלהם, ברישיון שלהם: Playwright MCP (Microsoft, Apache 2.0), taste-skill (Leonxlnx, MIT), impeccable (pbakaus, Apache 2.0), emil-design-eng (emilkowalski, MIT), ומתקין הסקילים skills (Vercel Labs, MIT).

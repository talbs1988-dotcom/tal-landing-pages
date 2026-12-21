// מוח העסק (הפלאגין tal-office): תיקייה ראשית אחת לעסק, שבה כל עבודה היא
// פרויקט ב-projects/. כאן: למצוא את המוח, לרשום בו את דפי הנחיתה, ולהעביר
// לפרויקט את אותן חסימות אבטחה.
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

export const BRAIN_MARKER = "<!-- tal-office:business -->";
export const BRAIN_PROJECT_MARKER = "<!-- tal-office:project -->";
export const BRAIN_PROJECT_DIR = "projects/landing-pages";

export async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

// התאריך במחשב של בעל העסק, לא לפי UTC (אחרת אחרי חצות נרשם אתמול).
export function localDate(d = new Date()) {
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export const stripBom = (text) => text.replace(/^\uFEFF/, "");
const firstLine = (text) => stripBom(text).trimStart().split(/\r?\n/, 1)[0].trim();

export async function isBrain(dir) {
  try {
    return firstLine(await readFile(join(dir, "CLAUDE.md"), "utf8")) === BRAIN_MARKER;
  } catch {
    return false;
  }
}

// המוח בתיקייה הזו או מעליה, או null.
export async function findBrain(dir) {
  let d = resolve(dir);
  for (;;) {
    if (await isBrain(d)) return d;
    const up = dirname(d);
    if (up === d) return null;
    d = up;
  }
}

// ערך של שורה בתעודת הזהות ("- שם העסק: ..."), או "" אם היא ריקה או עוד לא מולאה.
export async function brainField(brain, label) {
  const text = await readFile(join(brain, "CLAUDE.md"), "utf8");
  for (const line of text.split(/\r?\n/)) {
    const prefix = `- ${label}:`;
    if (!line.startsWith(prefix)) continue;
    const v = line.slice(prefix.length).trim();
    return /^(\[.*\]|\{\{.*\}\})$/.test(v) ? "" : v;
  }
  return "";
}

// מוסיף שורה בסעיף של קובץ מפה. "- עוד אין." מתחלף בשורה, ואחרת היא נכנסת
// אחרי הפריט האחרון. סעיף חסר נוסף לפני `before`, או בסוף הקובץ.
export function addToSection(text, { heading, line, before }) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start === -1) {
    const at = before ? lines.findIndex((l) => l.trim() === before) : -1;
    if (at !== -1) {
      lines.splice(at, 0, heading, "", line, "");
      return lines.join(eol);
    }
    return `${text.trimEnd()}${eol}${eol}${heading}${eol}${eol}${line}${eol}`;
  }
  let end = lines.findIndex((l, i) => i > start && /^#{1,2} /.test(l));
  if (end === -1) end = lines.length;
  let last = -1;
  for (let i = start + 1; i < end; i++) {
    if (/^- עוד אין\.?\s*$/.test(lines[i])) {
      lines[i] = line;
      return lines.join(eol);
    }
    if (/^- /.test(lines[i])) last = i;
  }
  // שורות מוזחות מתחת לפריט האחרון שייכות אליו
  if (last !== -1) while (last + 1 < end && /^\s+\S/.test(lines[last + 1])) last++;
  if (last !== -1) lines.splice(last + 1, 0, line);
  else lines.splice(start + 1, 0, "", line);
  return lines.join(eol);
}

// `folder` כבר רשום → לא נוגעים. שורה של דפי הנחיתה שמפנה לתיקייה שכבר לא
// קיימת (הסיסטם הועבר) → רק הנתיב שבה מתעדכן.
async function addLine(brain, path, folder, section) {
  if (!(await exists(path))) return "missing";
  const text = await readFile(path, "utf8");
  // רשום, עם לוכסן בסוף או בלי. "landing-pages-old" הוא תיקייה אחרת
  const bare = folder.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`${bare}(?![\\p{L}\\p{N}_-])`, "u").test(text)) return "already";
  for (const line of text.split(/\r?\n/)) {
    if (!/^- דפי נחיתה( ·|:)/.test(line)) continue;
    const old = line.split(" · ").map((x) => x.trim()).find((x) => x.endsWith("/"));
    if (!old || (await exists(join(brain, old)))) continue;
    await writeFile(path, text.replace(line, () => line.replace(old, () => folder)));
    return "updated";
  }
  await writeFile(path, addToSection(text, section));
  return "added";
}

// שורה במפת העסק ובמפת מחלקת השיווק. בטוח להריץ שוב.
export async function registerInBrain(brain, root, { today = new Date() } = {}) {
  const folder = `${relative(resolve(brain), resolve(root)).split("\\").join("/")}/`;
  const date = localDate(today);
  return {
    map: await addLine(brain, join(brain, "systems", "map.md"), folder, {
      heading: "## פרויקטים פעילים",
      line: `- דפי נחיתה · שיווק · בלי תהליך · ${folder} · נפתח ${date}`,
      before: "## המשימה הבאה למיפוי",
    }),
    department: await addLine(brain, join(brain, "systems", "marketing", "README.md"), folder, {
      heading: "## פרויקטים",
      line: `- דפי נחיתה: כל דפי הנחיתה של העסק, מהאפיון ועד הלידים · ${folder}`,
    }),
  };
}

const BASE_DENY = ["Read(./.env)", "Read(./**/.env)", "Edit(./.env)", "Edit(./**/.env)"];
// הכספת של המוח נמצאת מעל תיקיית הפרויקט. כלל עם "../" לא חוסם כלום (קלוד קוד
// מכיר רק נתיבים שמתחילים ב-//, ~/, / או ./), ולכן החסימה היא לפי שם, בכל מקום.
const VAULT_DENY = ["Read(//**/.env)", "Edit(//**/.env)"];

// אותן חסימות כמו במוח, גם כשפותחים את תיקיית הפרויקט ישירות. קובץ קיים לא
// נדרס: רק חסימות שחסרות בו נוספות. קובץ שבור נשאר כמו שהוא ("broken").
export async function projectSettings(brain, root) {
  const target = join(root, ".claude", "settings.json");
  const source = join(brain, ".claude", "settings.json");
  let own = {};
  let sourceBroken = false;
  if (await exists(source)) {
    try {
      own = JSON.parse(stripBom(await readFile(source, "utf8")));
    } catch {
      sourceBroken = true;
    }
  }
  const memory =
    typeof own?.autoMemoryDirectory === "string"
      ? { autoMemoryDirectory: own.autoMemoryDirectory }
      : {};
  const deny = Array.isArray(own?.permissions?.deny) ? own.permissions.deny : BASE_DENY;
  const wanted = [...new Set([...deny, ...VAULT_DENY])];
  if (await exists(target)) {
    let mine;
    try {
      mine = JSON.parse(stripBom(await readFile(target, "utf8")));
    } catch {
      return "broken";
    }
    if (!mine || typeof mine !== "object" || Array.isArray(mine)) return "broken";
    const have = Array.isArray(mine.permissions?.deny) ? mine.permissions.deny : [];
    const missing = wanted.filter((rule) => !have.includes(rule));
    const addMemory = memory.autoMemoryDirectory && !("autoMemoryDirectory" in mine);
    if (!missing.length && !addMemory) return sourceBroken ? "brain-settings-broken" : "already";
    if (addMemory) Object.assign(mine, memory);
    mine.permissions = { ...(mine.permissions ?? {}), deny: [...have, ...missing] };
    await writeFile(target, `${JSON.stringify(mine, null, 2)}\n`);
    return sourceBroken ? "brain-settings-broken" : "updated";
  }
  const settings = {
    ...memory,
    permissions: { deny: wanted },
  };
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(settings, null, 2)}\n`);
  return sourceBroken ? "brain-settings-broken" : "added";
}

// הסיסטם בתוך מוח העסק (tal-office). התבניות ב-fixtures/brain הן העתק של
// המפות שהפלאגין tal-office יוצר.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
  access,
} from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import {
  isBusinessRoot,
  locate,
  scaffoldBrainProject,
  scaffoldBusiness,
  scaffoldMain,
  scaffoldPage,
} from "../plugins/tal-landing-pages/scripts/scaffold.mjs";
import {
  addToSection,
  brainField,
  findBrain,
  isBrain,
  localDate,
} from "../plugins/tal-landing-pages/scripts/brain.mjs";

const FIXTURE = fileURLToPath(new URL("./fixtures/brain/", import.meta.url));
const CLI = fileURLToPath(
  new URL("../plugins/tal-landing-pages/scripts/scaffold.mjs", import.meta.url),
);
const tmp = async () => realpath(await mkdtemp(join(tmpdir(), "tlp-brain-")));
const read = (...p) => readFile(join(...p), "utf8");
const day = new Date("2026-12-21T09:00:00Z");
const EXTRA_RULE = "Read(./secrets/**)";

async function brain() {
  const dir = join(await tmp(), "breath-studio");
  await cp(FIXTURE, dir, { recursive: true });
  await mkdir(join(dir, "projects"), { recursive: true });
  await mkdir(join(dir, ".claude"));
  await writeFile(
    join(dir, ".claude", "settings.json"),
    JSON.stringify({
      autoMemoryDirectory: `${dir}/memory`,
      permissions: {
        defaultMode: "acceptEdits",
        deny: ["Read(./.env)", EXTRA_RULE],
      },
    }),
  );
  return dir;
}

test("המוח מזוהה רק לפי השורה הראשונה", async () => {
  const b = await brain();
  assert.equal(await isBrain(b), true);
  assert.equal(await findBrain(join(b, "projects")), b);
  const other = await tmp();
  await writeFile(
    join(other, "CLAUDE.md"),
    "# עסק\n\nטקסט על <!-- tal-office:business -->\n",
  );
  assert.equal(await isBrain(other), false);
  assert.equal(await isBrain(await tmp()), false);
});

test("brainField קורא ערך, ומחזיר ריק כשעוד לא מולא", async () => {
  const b = await brain();
  assert.equal(await brainField(b, "שם העסק"), "סטודיו נשימה");
  assert.equal(await brainField(b, "מה העסק עושה"), "");
  assert.equal(await brainField(b, "אין שורה כזו"), "");
});

test("דפי הנחיתה נפתחים כפרויקט במוח, ונרשמים בשתי המפות", async () => {
  const b = await brain();
  const r = await scaffoldBrainProject(b, { today: day });
  const root = join(b, "projects", "landing-pages");
  assert.deepEqual(r, {
    root,
    created: true,
    map: "added",
    department: "added",
    settings: "added",
  });
  const memory = await read(root, "CLAUDE.md");
  assert.ok(
    memory.startsWith(
      "<!-- tal-office:project -->\n<!-- tal-landing-pages:business -->",
    ),
  );
  assert.match(memory, /כל דפי הנחיתה של סטודיו נשימה/);
  assert.doesNotMatch(memory, /\{\{/);
  // פרטי העסק כתובים פעם אחת, במוח
  assert.doesNotMatch(memory, /המוצרים והמחירים: \[/);
  assert.equal(await isBusinessRoot(root), true);

  const map = await read(b, "systems", "map.md");
  const active = map.split("## פרויקטים פעילים")[1].split("## המשימה הבאה")[0];
  assert.match(
    active,
    /- דפי נחיתה · שיווק · בלי תהליך · projects\/landing-pages\/ · נפתח 2026-12-21/,
  );
  assert.doesNotMatch(active, /עוד אין/);
  const dept = await read(b, "systems", "marketing", "README.md");
  assert.match(dept.split("## פרויקטים")[1], /projects\/landing-pages\//);
  // הסעיפים האחרים במפת המחלקה לא השתנו
  assert.match(dept.split("## המתכונים")[1].split("## העובדים")[0], /עוד אין/);
});

test("הרצה שנייה לא משנה כלום", async () => {
  const b = await brain();
  await scaffoldBrainProject(b);
  const snapshot = async () => [
    await read(b, "systems", "map.md"),
    await read(b, "systems", "marketing", "README.md"),
    await read(b, "projects", "landing-pages", "CLAUDE.md"),
  ];
  const before = await snapshot();
  const r = await scaffoldBrainProject(b);
  assert.deepEqual(
    [r.created, r.map, r.department, r.settings],
    [false, "already", "already", "already"],
  );
  assert.deepEqual(before, await snapshot());
});

test("סיסטם שכבר קיים במוח נשאר במקומו, ורק נרשם במפה", async () => {
  const b = await brain();
  const old = join(b, "סיסטם דפי נחיתה");
  await scaffoldBusiness(old, { businessName: "סטודיו נשימה" });
  const r = await scaffoldBrainProject(b);
  assert.equal(r.root, old);
  assert.equal(r.created, false);
  assert.match(await read(b, "systems", "map.md"), /· סיסטם דפי נחיתה\/ ·/);
  const s = JSON.parse(await read(old, ".claude", "settings.json"));
  assert.ok(s.permissions.deny.includes("Read(//**/.env)"));
  await assert.rejects(access(join(b, "projects", "landing-pages")));
});

test("פרויקט שנפתח קודם במוח (office-project) נשמר, והסימן של המוח נשאר ראשון", async () => {
  const b = await brain();
  const root = join(b, "projects", "landing-pages");
  await mkdir(root, { recursive: true });
  await writeFile(
    join(root, "CLAUDE.md"),
    "<!-- tal-office:project -->\n\n# פרויקט: דפים\n\nמה שכתבתי\n",
  );
  // לא ממזגים לתיקייה תפוסה בלי לשאול
  assert.deepEqual(await scaffoldBrainProject(b), {
    root: null,
    created: false,
    occupied: root,
  });
  assert.doesNotMatch(await read(root, "CLAUDE.md"), /tal-landing-pages/);
  await scaffoldBrainProject(b, { merge: true });
  const memory = await read(root, "CLAUDE.md");
  assert.ok(
    memory.startsWith(
      "<!-- tal-office:project -->\n<!-- tal-landing-pages:business -->\n",
    ),
  );
  assert.match(memory, /מה שכתבתי/);
  assert.match(memory, /## החלטות/);
});

test("הגדרות הפרויקט: אותן חסימות, אותו זיכרון, בלי ההרשאות של המוח", async () => {
  const b = await brain();
  const { root } = await scaffoldBrainProject(b);
  const s = JSON.parse(await read(root, ".claude", "settings.json"));
  assert.equal(s.autoMemoryDirectory, `${b}/memory`);
  assert.equal(s.permissions.defaultMode, undefined);
  for (const rule of [
    "Read(./.env)",
    EXTRA_RULE,
    "Read(//**/.env)",
    "Edit(//**/.env)",
  ])
    assert.ok(s.permissions.deny.includes(rule), rule);
});

test("מוח בלי מפות או בלי הגדרות: הפרויקט נפתח, ואומרים מה חסר", async () => {
  const b = await tmp();
  await writeFile(
    join(b, "CLAUDE.md"),
    "<!-- tal-office:business -->\n\n- שם העסק: א\n",
  );
  const r = await scaffoldBrainProject(b);
  assert.equal(r.map, "missing");
  assert.equal(r.department, "missing");
  const s = JSON.parse(await read(r.root, ".claude", "settings.json"));
  assert.ok(s.permissions.deny.includes("Read(./.env)"));
});

test("בלי שם עסק, או בתיקייה שהיא לא מוח: שגיאה ברורה ולא נוצר כלום", async () => {
  const b = await tmp();
  await writeFile(
    join(b, "CLAUDE.md"),
    "<!-- tal-office:business -->\n\n- שם העסק: [למלא]\n",
  );
  await assert.rejects(scaffoldBrainProject(b), /חסר שם לעסק/);
  await assert.rejects(access(join(b, "projects")));
  await assert.rejects(
    scaffoldBrainProject(await tmp(), { businessName: "א" }),
    /לא תיקיית המוח/,
  );
});

test("locate: מהתיקייה הראשית של המוח ממשיכים בלי לפתוח מחדש", async () => {
  const b = await brain();
  assert.deepEqual(await locate(b), {
    root: null,
    roots: [],
    brain: b,
    workHere: true,
    openIn: b,
    mains: [],
    main: b,
  });
  const { root } = await scaffoldBrainProject(b);
  assert.deepEqual(await locate(b), {
    root,
    roots: [root],
    brain: b,
    workHere: true,
    openIn: b,
    mains: [],
    main: b,
  });
  const page = await scaffoldPage(root, { pageName: "סדנה" });
  const deep = await locate(join(page, "site"));
  assert.equal(deep.root, root);
  assert.equal(deep.workHere, true);
});

test("locate: מפרויקט אחר במוח מוצאים את הדפים, ושולחים לתיקייה הראשית", async () => {
  const b = await brain();
  const { root } = await scaffoldBrainProject(b);
  const other = join(b, "projects", "webinars");
  await mkdir(other);
  await writeFile(join(other, "CLAUDE.md"), "<!-- tal-office:project -->\n");
  assert.deepEqual(await locate(other), {
    root,
    roots: [root],
    brain: b,
    workHere: false,
    openIn: b,
    mains: [],
    main: b,
  });
});

test("locate בלי מוח: תיקייה ראשית עם CLAUDE.md ממשיכה, ותיקייה כללית פותחת מחדש", async () => {
  const main = await tmp();
  const root = join(main, "סיסטם דפי נחיתה");
  await scaffoldBusiness(root, { businessName: "א" });
  assert.deepEqual(await locate(main), {
    root,
    roots: [root],
    brain: null,
    workHere: false,
    openIn: root,
    mains: [],
    main: null,
  });
  await writeFile(join(main, "CLAUDE.md"), "# א\n");
  assert.deepEqual(await locate(main), {
    root,
    roots: [root],
    brain: null,
    workHere: true,
    openIn: main,
    mains: [],
    main: null,
  });
  assert.deepEqual(await locate(join(main, "אין", "כזו")), {
    root,
    roots: [root],
    brain: null,
    workHere: false,
    openIn: main,
    mains: [],
    main: null,
  });
});

test("locate מוצא גם ב-build/, ומחזיר רשימה כשיש כמה", async () => {
  const main = await tmp();
  await writeFile(join(main, "CLAUDE.md"), "# א\n");
  const a = join(main, "build", "lp-system");
  await scaffoldBusiness(a, { businessName: "א" });
  assert.equal((await locate(main)).root, a);
  const c = join(main, "projects", "landing-pages");
  await scaffoldBusiness(c, { businessName: "א" });
  const many = await locate(main);
  assert.equal(many.root, null);
  assert.deepEqual(many.roots, [a, c]);
});

test("addToSection: סעיף חסר נוסף, סדר נשמר, ושורות של ווינדוס נשארות", () => {
  const spec = { heading: "## פ", line: "- חדש", before: "## סוף" };
  assert.equal(
    addToSection("# א\n\n## סוף\n", spec),
    "# א\n\n## פ\n\n- חדש\n\n## סוף\n",
  );
  assert.equal(addToSection("# א\n", spec), "# א\n\n## פ\n\n- חדש\n");
  assert.equal(
    addToSection("## פ\n\n- ישן\n\n## סוף\n", spec),
    "## פ\n\n- ישן\n- חדש\n\n## סוף\n",
  );
  assert.equal(
    addToSection("## פ\r\n\r\n- עוד אין.\r\n", spec),
    "## פ\r\n\r\n- חדש\r\n",
  );
});

test("CLI: locate ו-brain מדפיסים JSON, ושגיאה יוצאת בעברית", async () => {
  const b = await brain();
  const run = (...a) =>
    spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8" });
  const made = run("brain", b);
  assert.equal(made.status, 0, made.stderr);
  const { root } = JSON.parse(made.stdout);
  assert.equal(JSON.parse(run("locate", b).stdout).root, root);
  const bad = run("brain", await tmp(), "א");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /לא תיקיית המוח/);
  assert.equal(run("locate").status, 1);
});

// ---- אחרי סבב הביקורת ----

test("locate: קלוד נפתח מעל המוח (למשל בתיקיית הבית), גם כשיש שם CLAUDE.md אישי", async () => {
  const b = await brain();
  const home = join(b, "..");
  await writeFile(join(home, "CLAUDE.md"), "# כללים אישיים\n");
  assert.deepEqual(await locate(home), {
    root: null,
    roots: [],
    brain: b,
    workHere: false,
    openIn: b,
    mains: [b],
    main: b,
  });
  const { root } = await scaffoldBrainProject(b);
  const found = await locate(home);
  assert.deepEqual([found.root, found.openIn, found.workHere], [root, b, false]);
});

test("locate: בלי מוח, הסיסטם שתי רמות מתחת לתיקיית מסמכים", async () => {
  const docs = await tmp();
  const main = join(docs, "סטודיו נשימה");
  await mkdir(main);
  await writeFile(join(main, "CLAUDE.md"), "# סטודיו נשימה\n");
  const root = join(main, "סיסטם דפי נחיתה");
  await scaffoldBusiness(root, { businessName: "סטודיו נשימה" });
  const r = await locate(docs);
  assert.deepEqual([r.root, r.openIn, r.workHere, r.brain], [root, main, false, null]);
});

test("locate: כמה עסקים מתחת → רשימה לבחירה, בלי ניחוש", async () => {
  const home = await tmp();
  for (const n of ["א", "ב"]) {
    await mkdir(join(home, n));
    await writeFile(join(home, n, "CLAUDE.md"), "<!-- tal-office:business -->\n- שם העסק: x\n");
  }
  const r = await locate(home);
  assert.deepEqual([r.root, r.openIn, r.workHere], [null, null, false]);
  assert.deepEqual(r.mains, [join(home, "א"), join(home, "ב")]);
});

test("סיסטם ישן שהפך בעצמו למוח: לא נכשל ולא יוצר כלום", async () => {
  const root = join(await tmp(), "סיסטם דפי נחיתה");
  await scaffoldBusiness(root, { businessName: "א" });
  const own = await read(root, "CLAUDE.md");
  await writeFile(join(root, "CLAUDE.md"), `<!-- tal-office:business -->\n${own}`);
  const r = await scaffoldBrainProject(root);
  assert.deepEqual([r.root, r.created, r.map], [root, false, "same"]);
  await assert.rejects(access(join(root, "projects")));
});

test("הסיסטם הועבר בתוך המוח: השורה במפות מתעדכנת ולא מוכפלת, והחסימה לכספת נוספת", async () => {
  const b = await brain();
  const old = join(b, "סיסטם דפי נחיתה");
  await scaffoldBusiness(old, { businessName: "סטודיו נשימה" });
  await scaffoldBrainProject(b);
  const moved = join(b, "projects", "landing-pages");
  await rename(old, moved);
  const r = await scaffoldBrainProject(b);
  assert.deepEqual([r.root, r.map, r.department, r.settings], [moved, "updated", "updated", "already"]);
  for (const f of ["map.md", join("marketing", "README.md")]) {
    const text = await read(b, "systems", f);
    assert.equal(text.match(/^- דפי נחיתה/gm).length, 1, f);
    assert.match(text, /projects\/landing-pages\//);
  }
  const s = JSON.parse(await read(moved, ".claude", "settings.json"));
  assert.ok(s.permissions.deny.includes("Read(//**/.env)"));
});

test("הגדרות קיימות של הפרויקט לא נדרסות, וקובץ שבור נשאר כמו שהוא", async () => {
  const b = await brain();
  const dir = join(b, "projects", "landing-pages", ".claude");
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "settings.json"),
    JSON.stringify({ model: "x", permissions: { allow: ["Bash(ls)"], deny: ["Read(./a)"] } }),
  );
  assert.equal((await scaffoldBrainProject(b, { merge: true })).settings, "updated");
  const s = JSON.parse(await read(dir, "settings.json"));
  assert.equal(s.model, "x");
  assert.deepEqual(s.permissions.allow, ["Bash(ls)"]);
  assert.equal(s.permissions.deny[0], "Read(./a)");
  await writeFile(join(dir, "settings.json"), "{ שבור");
  assert.equal((await scaffoldBrainProject(b)).settings, "broken");
  assert.equal(await read(dir, "settings.json"), "{ שבור");
});

test("שם עסק עם $ נכתב כמו שהוא, והתאריך לפי השעון המקומי", async () => {
  const root = join(await tmp(), "x");
  await scaffoldBusiness(root, { businessName: "מכירות $$ ו-$& כסף" });
  assert.match(await read(root, "CLAUDE.md"), /# מכירות \$\$ ו-\$& כסף/);
  assert.equal(localDate(new Date(2026, 11, 22, 0, 30)), "2026-12-22");
});

test("סיסטם ישן שנבנה בתוך תיקיית פרויקט נמצא, ולא נפתח שני במקומו", async () => {
  const b = await brain();
  const project = join(b, "projects", "landing-pages");
  await mkdir(project, { recursive: true });
  await writeFile(join(project, "CLAUDE.md"), "<!-- tal-office:project -->\n");
  const old = join(project, "סיסטם דפי נחיתה");
  await scaffoldBusiness(old, { businessName: "א" });
  assert.equal((await locate(b)).root, old);
  const r = await scaffoldBrainProject(b);
  assert.deepEqual([r.root, r.created], [old, false]);
  assert.equal(await isBusinessRoot(project), false);
});

test("שם אחר לפרויקט, ושם לא תקין", async () => {
  const b = await brain();
  const r = await scaffoldBrainProject(b, { folder: "sales-pages" });
  assert.equal(r.root, join(b, "projects", "sales-pages"));
  assert.match(await read(b, "systems", "map.md"), /projects\/sales-pages\//);
  await assert.rejects(scaffoldBrainProject(await brain(), { folder: "../x" }), /באנגלית/);
});

test("הגדרות המוח עם BOM נקראות, ושבורות מדווחות ומתקנות את עצמן אחר כך", async () => {
  const b = await brain();
  const src = join(b, ".claude", "settings.json");
  const good = await readFile(src, "utf8");
  await writeFile(src, `${good.slice(0, -1)},}`);
  const r = await scaffoldBrainProject(b);
  assert.equal(r.settings, "brain-settings-broken");
  await writeFile(src, `\uFEFF${good}`);
  assert.equal((await scaffoldBrainProject(b)).settings, "updated");
  const s = JSON.parse(await read(r.root, ".claude", "settings.json"));
  assert.ok(s.permissions.deny.includes(EXTRA_RULE));
  assert.equal(s.autoMemoryDirectory, `${b}/memory`);
});

test("קישור לתיקייה בכונן אחר נמצא, ואותה תיקייה לא נספרת פעמיים", async () => {
  const b = await brain();
  const far = join(await tmp(), "landing");
  await scaffoldBusiness(far, { businessName: "א" });
  await symlink(far, join(b, "projects", "landing-pages"), "junction");
  await symlink(far, join(b, "קיצור"), "junction");
  assert.equal((await locate(b)).roots.length, 1);
});

test("הרצה שנקטעה באמצע: ההרצה הבאה משלימה את מה שחסר", async () => {
  const b = await brain();
  const { root } = await scaffoldBrainProject(b);
  await rm(join(root, "legal"), { recursive: true });
  await scaffoldBrainProject(b);
  assert.match(await read(root, "legal", "business.md"), /./);
});

test("המפה: הערה מתחת לפרויקט נשארת צמודה אליו, ורישום בלי לוכסן מזוהה", async () => {
  const spec = { heading: "## פ", line: "- חדש" };
  assert.equal(
    addToSection("## פ\n\n- ישן\n  הערה\n\n## ס\n", spec),
    "## פ\n\n- ישן\n  הערה\n- חדש\n\n## ס\n",
  );
  const b = await brain();
  const map = join(b, "systems", "map.md");
  const text = await readFile(map, "utf8");
  const put = (l) => writeFile(map, text.replace("- עוד אין.", l));
  await put("- דפים · projects/landing-pages");
  assert.equal((await scaffoldBrainProject(b)).map, "already");
  await put("- דפים · projects/landing-pages-old/");
  assert.equal((await scaffoldBrainProject(b)).map, "added");
});

// ---- בלי מוח עסק: אותה ארכיטקטורה ----

test("בלי מוח: נבנית תיקייה ראשית עם projects/landing-pages, ועובדים ממנה", async () => {
  const docs = await tmp();
  const main = join(docs, "סטודיו נשימה");
  const r = await scaffoldMain(main, { businessName: "סטודיו נשימה" });
  const root = join(main, "projects", "landing-pages");
  assert.deepEqual(r, { root, main, created: true, memory: "added" });
  assert.match(await read(main, "CLAUDE.md"), /^# סטודיו נשימה: המוח של העסק/);
  assert.match(await read(main, "CLAUDE.md"), /- שם העסק: סטודיו נשימה/);
  // בלי הסימן של המוח, כדי ש-/office-start ידע שעוד לא הוקם מוח
  assert.equal(await isBrain(main), false);
  const page = await scaffoldPage(root, { pageName: "דף" });
  for (const from of [main, root, join(page, "site")]) {
    const l = await locate(from);
    assert.deepEqual([l.root, l.workHere], [root, true], from);
  }
  const above = await locate(docs);
  assert.deepEqual([above.root, above.openIn, above.workHere], [root, main, false]);
});

test("בלי מוח ואז הקמת מוח באותה תיקייה: דפי הנחיתה נשארים במקום ונרשמים", async () => {
  const main = join(await tmp(), "x");
  const { root } = await scaffoldMain(main, { businessName: "א" });
  await scaffoldPage(root, { pageName: "דף" });
  const own = await read(main, "CLAUDE.md");
  await writeFile(join(main, "CLAUDE.md"), `<!-- tal-office:business -->\n\n${own}`);
  await cp(join(FIXTURE, "systems"), join(main, "systems"), { recursive: true });
  const r = await scaffoldBrainProject(main);
  assert.deepEqual([r.root, r.created, r.map], [root, false, "added"]);
});

test("בלי מוח: CLAUDE.md קיים לא משתנה, והשם נלקח ממנו", async () => {
  const main = await tmp();
  const text = "# שלי\n\n- שם העסק: סטודיו נשימה\n";
  await writeFile(join(main, "CLAUDE.md"), text);
  const r = await scaffoldMain(main);
  assert.equal(r.memory, "kept");
  assert.equal(await read(main, "CLAUDE.md"), text);
  assert.match(await read(r.root, "CLAUDE.md"), /סטודיו נשימה/);
});

test("scaffoldMain: תיקיית מוח, סיסטם ישן, תיקייה תפוסה, ותיקיית הבית", async () => {
  const b = await brain();
  assert.equal((await scaffoldMain(b)).map, "added");

  const main = await tmp();
  const old = join(main, "סיסטם דפי נחיתה");
  await scaffoldBusiness(old, { businessName: "א" });
  const r = await scaffoldMain(main, { businessName: "א" });
  assert.deepEqual([r.root, r.created], [old, false]);

  const busy = await tmp();
  const taken = join(busy, "projects", "landing-pages");
  await mkdir(taken, { recursive: true });
  await writeFile(join(taken, "x.txt"), "x");
  assert.equal((await scaffoldMain(busy, { businessName: "א" })).occupied, taken);
  await assert.rejects(access(join(busy, "CLAUDE.md")));

  const home = await tmp();
  await assert.rejects(scaffoldMain(home, { businessName: "א", home }), /לא יוצרים תיקיית עסק/);
  await assert.rejects(scaffoldMain(await tmp()), /חסר שם לעסק/);
});

// ---- סבב ביקורת שני ----

test("סיסטם ישן בתיקייה פנימית כלשהי של המוח נמצא, ולא נפתח שני", async () => {
  const b = await brain();
  const site = join(b, "אתר");
  await mkdir(site);
  await writeFile(join(site, "CLAUDE.md"), "# האתר\n");
  const old = join(site, "סיסטם דפי נחיתה");
  await scaffoldBusiness(old, { businessName: "א" });
  assert.equal((await locate(b)).root, old);
  assert.equal((await locate(site)).root, old);
  assert.equal((await scaffoldBrainProject(b)).created, false);
});

test("שורה של פרויקט אחר במפה, ששמו מתחיל באותן מילים, לא נדרסת", async () => {
  const b = await brain();
  const map = join(b, "systems", "map.md");
  const other = "- דפי נחיתה ללקוחות · מכירות · סגירה · projects/client-pages/ · נפתח 2026-01-01";
  await writeFile(map, (await readFile(map, "utf8")).replace("- עוד אין.", other));
  assert.equal((await scaffoldBrainProject(b)).map, "added");
  const text = await readFile(map, "utf8");
  assert.ok(text.includes(other));
  assert.match(text, /- דפי נחיתה · שיווק .*projects\/landing-pages\//);
});

test("קיצור דרך לפרויקט לא מחליף את המקום האמיתי שלו", async () => {
  const b = await brain();
  const { root } = await scaffoldBrainProject(b);
  await symlink(root, join(b, "a-lp"), "junction");
  assert.deepEqual((await locate(b)).roots, [root]);
});

test("תיקיות ריקות מהרצה שנקטעה לא נחשבות עבודה אחרת, ודגל לא מוכר הוא שגיאה", async () => {
  const b = await brain();
  await mkdir(join(b, "projects", "landing-pages", "brand", "logo"), { recursive: true });
  assert.equal((await scaffoldBrainProject(b)).created, true);
  const bad = spawnSync(process.execPath, [CLI, "brain", await brain(), "--folder", "x"], {
    encoding: "utf8",
  });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /אפשרות לא מוכרת: --folder/);
});

// ---- סבב שלישי: משתתף בלי מוח עסק ----

test("בלי מוח: שיחה מתיקייה פנימית אחרת של העסק מוצאת את הסיסטם ומפנה לתיקייה הראשית", async () => {
  const home = await tmp();
  const main = join(home, "Documents", "סטודיו");
  const { root } = await scaffoldMain(main, { businessName: "סטודיו", home });
  for (const inner of ["לקוחות", "projects/webinar", "projects", "projects/webinar/a/b"]) {
    await mkdir(join(main, inner), { recursive: true });
    const l = await locate(join(main, inner), { home });
    assert.deepEqual([l.root, l.main, l.workHere, l.openIn], [root, main, false, main], inner);
  }
  const top = await locate(main, { home });
  assert.deepEqual([top.root, top.main, top.workHere], [root, main, true]);
  assert.equal((await locate(root, { home })).main, main);
});

test("בלי מוח: CLAUDE.md בתיקיית הבית לא נחשב תיקייה ראשית", async () => {
  const home = await tmp();
  await writeFile(join(home, "CLAUDE.md"), "# הכול\n");
  await scaffoldBusiness(join(home, "סיסטם דפי נחיתה"), { businessName: "א", home });
  const other = join(home, "אחר");
  await mkdir(other);
  assert.equal((await locate(other, { home })).root, null);
  assert.equal((await locate(home, { home })).main, null);
});

test("בלי מוח: תיקייה תפוסה מקבלת שם אחר עם --folder, ו-CLAUDE.md ריק מתמלא", async () => {
  const main = await tmp();
  await mkdir(join(main, "projects", "landing-pages"), { recursive: true });
  await writeFile(join(main, "projects", "landing-pages", "x.txt"), "x");
  await writeFile(join(main, "CLAUDE.md"), "\n\n");
  const run = spawnSync(process.execPath, [CLI, "main", main, "נשימה", "--folder=sales-pages"], {
    encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.equal(out.root, join(main, "projects", "sales-pages"));
  assert.equal(out.memory, "added");
  const text = await readFile(join(main, "CLAUDE.md"), "utf8");
  for (const line of ["שם העסק: נשימה", "איך לקוחות מגיעים:", "הצוות:", "הבידול והשיטה:", "מספרים והוכחות:"])
    assert.ok(text.includes(`- ${line}`), line);
  assert.equal((await locate(main)).root, out.root);
});

test("סוכנות עם לקוחות: תיקיית לקוח לא מקבלת את הדפים או את השם של הסוכנות", async () => {
  const home = await tmp();
  const agency = join(home, "agency");
  const own = await scaffoldMain(agency, { businessName: "הסוכנות", home });
  const c2 = join(agency, "clients", "c2");
  await mkdir(join(c2, "docs"), { recursive: true });
  await writeFile(join(c2, "CLAUDE.md"), "# לקוח\n\n- שם העסק: לקוח ב\n");
  assert.equal((await locate(c2, { home })).root, null);
  assert.equal((await locate(join(c2, "docs"), { home })).root, null);
  const made = await scaffoldMain(c2, { businessName: "לקוח ב", home });
  assert.equal((await locate(c2, { home })).root, made.root);

  const c4 = join(agency, "clients", "c4");
  const old = join(c4, "סיסטם דפי נחיתה");
  await scaffoldBusiness(old, { businessName: "לקוח ד", home });
  const l = await locate(c4, { home });
  assert.deepEqual([l.root, l.openIn, l.main], [old, old, null]);
  assert.equal((await locate(agency, { home })).root, own.root);
});

test("סיסטם ישן ותיקייה ראשית חדשה באותו מקום: שניהם מוצגים לבחירה", async () => {
  const home = await tmp();
  const docs = join(home, "Documents");
  const old = join(docs, "סיסטם דפי נחיתה");
  await scaffoldBusiness(old, { businessName: "א", home });
  const fresh = await scaffoldMain(join(docs, "ב"), { businessName: "ב", home });
  const l = await locate(docs, { home });
  assert.equal(l.root, null);
  assert.deepEqual([...l.roots].sort(), [old, fresh.root].sort());
  assert.deepEqual([...l.mains].sort(), [old, fresh.main].sort());
});

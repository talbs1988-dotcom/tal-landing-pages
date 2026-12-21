#!/usr/bin/env node
import { mkdir, writeFile, readFile, readdir, realpath, lstat, cp } from "node:fs/promises";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { initStatus, readStatus } from "./status.mjs";
import { syncBusiness } from "./business-sync.mjs";
import {
  BRAIN_PROJECT_DIR,
  BRAIN_PROJECT_MARKER,
  brainField,
  exists,
  findBrain,
  isBrain,
  localDate,
  projectSettings,
  registerInBrain,
  stripBom,
} from "./brain.mjs";

const TEMPLATES = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "templates",
);
const MARKER = "<!-- tal-landing-pages:business -->";
const BRAIN_TEMPLATE = "brain-project.md";

export const BUSINESS_DIRS = [
  "brand/logo",
  "brand/photos/ai",
  "brand/proof",
  "legal",
  // The business's own legal texts (optional). sync-business copies them to each page.
  "legal/texts",
  "landing-pages",
];
export const PAGE_DIRS = [
  "1-brief",
  "2-copy",
  "3-design",
  "images-inbox",
  "site",
  "4-checks",
  "5-connect",
];
const BUSINESS_FILES = [
  ["brand.md", "brand/brand.md"],
  ["voice.md", "brand/voice.md"],
  ["business.md", "legal/business.md"],
];

async function fill(templateName, vars) {
  let text = await readFile(join(TEMPLATES, templateName), "utf8");
  for (const [k, v] of Object.entries(vars))
    text = text.replaceAll(`{{${k}}}`, () => v);
  return text;
}

const blank = (s) => !s || !String(s).trim();

export async function isBusinessRoot(root) {
  const p = join(root, "CLAUDE.md");
  if (!(await exists(p))) return false;
  try {
    return (await readFile(p, "utf8")).includes(MARKER);
  } catch {
    return false;
  }
}

// The first business root at `dir` or above it, or null.
export async function findBusinessRoot(dir) {
  let d = resolve(dir);
  for (;;) {
    if (await isBusinessRoot(d)) return d;
    const up = dirname(d);
    if (up === d) return null;
    d = up;
  }
}

// CLAUDE.md: new file → the template. Existing file without the marker → keep
// the owner's text as is, add the marker on top and the template sections below.
async function writeBusinessMemory(root, businessName, templateName = "CLAUDE.md") {
  const p = join(root, "CLAUDE.md");
  const date = localDate();
  const template = await fill(templateName, { businessName, date });
  if (!(await exists(p))) {
    await writeFile(p, template);
    return;
  }
  const original = stripBom(await readFile(p, "utf8"));
  if (original.includes(MARKER)) return;
  const sections = template.slice(template.search(/^## /m));
  const gap = original.endsWith("\n") ? "\n" : "\n\n";
  // A project of the brain keeps the brain's marker on its first line.
  const opened = original.startsWith(BRAIN_PROJECT_MARKER);
  const top = opened
    ? `${BRAIN_PROJECT_MARKER}\n${MARKER}${original.slice(BRAIN_PROJECT_MARKER.length)}`
    : templateName === BRAIN_TEMPLATE
      ? `${BRAIN_PROJECT_MARKER}\n${MARKER}\n\n${original}`
      : `${MARKER}\n\n${original}`;
  await writeFile(p, `${top}${gap}---\n\n${sections}`);
}

// Business folders directly in the home folder, Desktop, Documents or
// Downloads would mix the business with everything else on the computer.
const NOT_A_BUSINESS_FOLDER = ["", "Desktop", "Documents", "Downloads"];
const samePath = (a, b) =>
  process.platform === "darwin" || process.platform === "win32"
    ? a.toLowerCase() === b.toLowerCase()
    : a === b;

export function assertNotHomeFolder(root, home = homedir(), businessName) {
  const here = resolve(root);
  for (const name of NOT_A_BUSINESS_FOLDER) {
    const banned = resolve(home, name);
    if (samePath(here, banned))
      throw new Error(
        `לא יוצרים תיקיית עסק ישירות ב-${banned}. יוצרים בתוכה תיקייה בשם העסק, למשל: ${join(banned, businessName || "<שם העסק>")}`,
      );
  }
}

// Folders inside `dir`, including links to folders on another drive.
async function subfolders(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => join(dir, e.name));
}

// Business folders that are direct children of `dir`, or inside the folders
// where a main business folder keeps its work (projects/, build/): the project
// itself, or a folder inside a project (an older version built it there).
const WORK_FOLDERS = ["projects", "build"];
export async function findBusinessRootsBelow(dir) {
  const base = resolve(dir);
  const candidates = await subfolders(base);
  for (const name of WORK_FOLDERS)
    for (const project of await subfolders(join(base, name))) {
      candidates.push(project);
      if (!(await isBusinessRoot(project))) candidates.push(...(await subfolders(project)));
    }
  return uniqueRoots(candidates);
}

// Inside the brain every folder with its own CLAUDE.md may hold an older system.
async function findBusinessRootsInBrain(brain) {
  const found = await findBusinessRootsBelow(brain);
  const deeper = [];
  for (const folder of await subfolders(brain))
    if (!(await isBusinessRoot(folder)) && (await exists(join(folder, "CLAUDE.md"))))
      deeper.push(...(await subfolders(folder)));
  return uniqueRoots([...found, ...deeper]);
}

const isLink = async (p) => (await lstat(p).catch(() => null))?.isSymbolicLink() ?? false;

// Keeps the system folders only. A folder that is also reached through a link
// counts once, under its real place.
async function uniqueRoots(candidates) {
  const links = [];
  const places = [];
  for (const c of candidates) ((await isLink(c)) ? links : places).push(c);
  const found = [];
  const seen = new Set();
  for (const c of [...places, ...links]) {
    if (!(await isBusinessRoot(c))) continue;
    const real = await realpath(c);
    if (seen.has(real)) continue;
    seen.add(real);
    found.push(c);
  }
  return found.sort((a, b) => a.localeCompare(b));
}

// Main business folders directly below `dir`: a brain, or a folder with its own
// CLAUDE.md that holds the system.
async function findMainFoldersBelow(dir) {
  const found = [];
  for (const path of await subfolders(dir)) {
    if (!(await exists(join(path, "CLAUDE.md")))) continue;
    const roots = await findBusinessRootsBelow(path);
    const brain = await isBrain(path);
    if (brain || roots.length) found.push({ path, brain, roots });
  }
  return found.sort((a, b) => a.path.localeCompare(b.path));
}

// Is `dir` a folder that holds everything on the computer, not one business?
const isGeneralFolder = (dir, home) =>
  NOT_A_BUSINESS_FOLDER.some((name) => samePath(resolve(dir), resolve(home, name)));

// Does the folder's CLAUDE.md describe a business of its own (even if the name
// is still empty)? Then the folders above it belong to somebody else.
async function namesBusiness(dir) {
  const text = await readFile(join(dir, "CLAUDE.md"), "utf8").catch(() => "");
  return /^- שם העסק:/m.test(text);
}

// The nearest main folder above `dir` (its own CLAUDE.md, the system below it),
// for a conversation that was opened in another folder of the business.
async function findMainAbove(dir, home) {
  if (await namesBusiness(dir)) return null;
  for (let d = dirname(resolve(dir)); dirname(d) !== d && !isGeneralFolder(d, home); d = dirname(d)) {
    if (!(await exists(join(d, "CLAUDE.md")))) continue;
    const roots = await findBusinessRootsBelow(d);
    if (roots.length) return { path: d, roots };
    if (await namesBusiness(d)) return null;
  }
  return null;
}

// The main folder a system belongs to: the nearest CLAUDE.md above it. An old
// system that holds its own business details belongs to no main folder.
async function mainOf(root, home) {
  if (await namesBusiness(root)) return null;
  for (let d = dirname(resolve(root)), i = 0; i < 3; d = dirname(d), i++) {
    if (dirname(d) === d || isGeneralFolder(d, home)) return null;
    if (await exists(join(d, "CLAUDE.md"))) return d;
  }
  return null;
}

// Everything a stage needs to know about folders, in one call:
//   root      the system folder, or null (none, or more than one)
//   main      the main folder of the business that holds `root` (the brain, or
//             a folder with its own CLAUDE.md). null: an old system on its own
//   roots     all the system folders that were found
//   brain     the business brain (tal-office): here, above, or one level below
//   workHere  true: keep working in this conversation, no reopening
//   openIn    the folder Claude should be opened in when workHere is false.
//             null: nothing was found, or there is more than one to choose from
//   mains     main business folders below, when Claude was opened above them
export async function locate(dir, { home = homedir() } = {}) {
  const found = await locateFolders(resolve(dir), home);
  const main = found.brain ?? (found.root ? await mainOf(found.root, home) : null);
  return { ...found, main };
}

async function locateFolders(here, home) {
  const brain = await findBrain(here);
  const inside = await findBusinessRoot(here);
  if (inside)
    return { root: inside, roots: [inside], brain, workHere: true, openIn: here, mains: [] };
  let roots = await (brain === here ? findBusinessRootsInBrain : findBusinessRootsBelow)(here);
  // A CLAUDE.md here means this is a main folder of a business: work from it.
  let workHere = brain === here || (await exists(join(here, "CLAUDE.md")));
  if (brain && brain !== here) {
    if (!roots.length) roots = await findBusinessRootsInBrain(brain);
    workHere = false;
  }
  if (!brain && (!roots.length || !workHere)) {
    const below = await findMainFoldersBelow(here);
    if (below.length) {
      // Systems that stand on their own beside the main folders count too.
      const alone = roots.map((r) => ({ path: r, brain: false, roots: [r] }));
      below.push(...alone);
      const one = below.length === 1 ? below[0] : null;
      roots = await uniqueRoots(below.flatMap((m) => m.roots));
      return {
        root: one && roots.length === 1 ? roots[0] : null,
        roots,
        brain: one?.brain ? one.path : null,
        workHere: false,
        openIn: one?.path ?? null,
        mains: below.map((m) => m.path),
      };
    }
  }
  let main = brain;
  // projects/ and build/ are the inside of a main folder, not a place of their own.
  const insideMain = WORK_FOLDERS.includes(basename(here)) && !workHere;
  if (!brain && (!roots.length || insideMain)) {
    const above = await findMainAbove(here, home);
    if (above) {
      if (!roots.length) roots = above.roots;
      main = above.path;
      workHere = false;
    }
  }
  const root = roots.length === 1 ? roots[0] : null;
  return { root, roots, brain, workHere, openIn: workHere ? here : (main ?? root), mains: [] };
}

export async function scaffoldBusiness(root, { businessName, home, template } = {}) {
  if (blank(businessName)) throw new Error("חסר שם לעסק");
  businessName = businessName.trim();
  assertNotHomeFolder(root, home, businessName);
  const here = resolve(root);
  const up = dirname(here);
  const above = up === here ? null : await findBusinessRoot(up);
  if (above) throw new Error(`כבר יש תיקיית עסק מעל התיקייה הזו: ${above}`);
  for (const d of BUSINESS_DIRS)
    await mkdir(join(root, d), { recursive: true });
  await writeBusinessMemory(root, businessName, template);
  for (const [tpl, target] of BUSINESS_FILES) {
    const p = join(root, target);
    if (!(await exists(p)))
      await writeFile(p, await fill(tpl, { businessName }));
  }
  if (!(await isBusinessRoot(root)))
    throw new Error(
      `לא הצלחתי לסמן את התיקייה כתיקיית עסק: ${root}. כדאי לבדוק את הקובץ CLAUDE.md שבה.`,
    );
  return root;
}

// Is there any file in the folder? Empty folders are not somebody's work.
async function hasFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    if (!e.isDirectory()) {
      if (e.name !== ".DS_Store") return true;
    } else if (await hasFiles(join(dir, e.name))) return true;
  }
  return false;
}

// Where a new landing pages project goes in the main folder of the business.
function projectTarget(main, folder) {
  if (folder && !/^[a-z0-9][a-z0-9-]*$/.test(folder))
    throw new Error(`שם התיקייה צריך להיות באנגלית, אותיות קטנות ומקפים: ${folder}`);
  return folder ? join(main, "projects", folder) : join(main, BRAIN_PROJECT_DIR);
}

// The landing pages as a project inside the business brain. Safe to run again:
// a system that is already in the brain is kept where it is, and only what is
// missing (a line in the maps, the project settings) is added.
//
// A folder with that name that already holds other work is never merged
// silently: `occupied` is returned, and the caller asks. merge: true continues
// in it, `folder` picks another name.
export async function scaffoldBrainProject(
  brainDir,
  { businessName, home, today, folder, merge = false } = {},
) {
  const brain = resolve(brainDir);
  if (!(await isBrain(brain)))
    throw new Error(`זו לא תיקיית המוח של העסק: ${brain}. ה-CLAUDE.md שלה צריך להתחיל בשורה של המוח.`);
  const name = blank(businessName) ? await brainField(brain, "שם העסק") : businessName.trim();
  if (blank(name)) throw new Error("חסר שם לעסק. הוא לא כתוב בתעודת הזהות של המוח.");
  // An older system folder that was later turned into the brain itself: it is
  // the main folder, so there is nothing to create or to register.
  if (await isBusinessRoot(brain))
    return { root: brain, created: false, map: "same", department: "same", settings: "same" };
  const below = await findBusinessRootsInBrain(brain);
  if (below.length > 1)
    throw new Error(`יש במוח יותר מתיקייה אחת של דפי נחיתה: ${below.join(", ")}`);
  const created = below.length === 0;
  const target = projectTarget(brain, folder);
  const root = created ? target : below[0];
  if (created && !merge) {
    if (await hasFiles(target)) return { root: null, created: false, occupied: target };
  }
  // On an existing system this only completes folders and files that are missing.
  await scaffoldBusiness(root, { businessName: name, home, template: BRAIN_TEMPLATE });
  const registered = await registerInBrain(brain, root, { today });
  const settings = await projectSettings(brain, root);
  return { root, created, ...registered, settings };
}

// The same structure for a business that has no brain yet: a main folder with
// the business rules (CLAUDE.md), and the landing pages in projects/landing-pages.
// If the brain is built there later, the project is already in its place.
// An existing CLAUDE.md is kept; a system that is already below is kept in place.
export async function scaffoldMain(mainDir, options = {}) {
  const main = resolve(mainDir);
  if (await isBrain(main)) return scaffoldBrainProject(main, options);
  const { home, folder, merge = false } = options;
  const p = join(main, "CLAUDE.md");
  const own = (await exists(p)) ? stripBom(await readFile(p, "utf8")).trim() : "";
  const name = blank(options.businessName)
    ? own && (await brainField(main, "שם העסק"))
    : options.businessName.trim();
  if (blank(name)) throw new Error("חסר שם לעסק");
  assertNotHomeFolder(main, home, name);
  const above = await findBusinessRoot(main);
  if (above) throw new Error(`כבר יש כאן תיקייה של דפי נחיתה: ${above}`);
  const below = await findBusinessRootsBelow(main);
  if (below.length > 1)
    throw new Error(`יש בתיקייה יותר מתיקייה אחת של דפי נחיתה: ${below.join(", ")}`);
  const created = below.length === 0;
  const root = created ? projectTarget(main, folder) : below[0];
  if (created && !merge) {
    if (await hasFiles(root)) return { root: null, created: false, occupied: root };
  }
  await scaffoldBusiness(root, { businessName: name, home, template: BRAIN_TEMPLATE });
  // The main file last: if anything above failed, no half-built main folder is left.
  let memory = "kept";
  if (!own) {
    await writeFile(p, await fill("business-root.md", { businessName: name, project: basename(root) }));
    memory = "added";
  }
  return { root, main, created, memory };
}

export function pageSlug(name) {
  return (
    name
      .trim()
      .replace(/[\\/:*?"<>|]/g, " ")
      .trim()
      .replace(/\s+/g, "-") || "דף"
  );
}

async function nextPageNumber(root) {
  const entries = await readdir(join(root, "landing-pages"), {
    withFileTypes: true,
  }).catch(() => []);
  // Only real pages count: NN- prefix and a status file. A "2026-backup"
  // folder must not push the next page to 2027.
  const nums = [];
  for (const e of entries) {
    const m = /^(\d+)-/.exec(e.name);
    if (!e.isDirectory() || !m) continue;
    if (!(await exists(join(root, "landing-pages", e.name, ".page", "status.json"))))
      continue;
    nums.push(parseInt(m[1], 10));
  }
  return String((nums.length ? Math.max(...nums) : 0) + 1).padStart(2, "0");
}

export async function scaffoldPage(root, { pageName } = {}) {
  if (blank(pageName)) throw new Error("חסר שם לדף");
  pageName = pageName.trim();
  if (!(await isBusinessRoot(root))) {
    throw new Error(
      `זו לא תיקיית עסק: ${root}. קודם מריצים את /page-start בתיקיית העסק.`,
    );
  }
  const dir = join(
    root,
    "landing-pages",
    `${await nextPageNumber(root)}-${pageSlug(pageName)}`,
  );
  if (await exists(dir))
    throw new Error(`התיקייה של הדף כבר קיימת, לא דורסים אותה: ${dir}`);
  for (const d of PAGE_DIRS) await mkdir(join(dir, d), { recursive: true });
  await initStatus(dir, { pageName });
  return dir;
}

// What never gets copied from the site template. `.env.example` is the one
// `.env*` file that does (names only, no values).
const SITE_TEMPLATE = join(TEMPLATES, "site");
export function isExcludedFromSite(name) {
  if (name === ".env.example") return false;
  return (
    name === "node_modules" ||
    name === ".next" ||
    name === ".vercel" ||
    name === ".env" ||
    name.startsWith(".env.") ||
    name === "next-env.d.ts" ||
    name === ".DS_Store" ||
    name.endsWith(".tsbuildinfo") ||
    // קבצי גיבוי (page.tsx.bak וכו'): כל מה שב-site/ עולה לאוויר
    name.endsWith(".bak")
  );
}

// Copies templates/site/ into <pageDir>/site/. Never overwrites: a non-empty
// site/ folder (a lone .gitkeep counts as empty) is an error and nothing is written.
export async function scaffoldSite(pageDir, { templateDir = SITE_TEMPLATE } = {}) {
  if (blank(pageDir)) throw new Error("חסרה תיקיית הדף");
  const page = resolve(pageDir);
  if (!(await exists(join(page, ".page", "status.json"))))
    throw new Error(
      `זו לא תיקיית דף: ${page}. תיקיית דף נוצרת עם /page-start ויש בה את .page/status.json.`,
    );
  if (!(await exists(join(templateDir, "package.json"))))
    throw new Error(`לא נמצאה תבנית האתר: ${templateDir}`);
  const site = join(page, "site");
  const existing = (await readdir(site).catch(() => [])).filter(
    (n) => n !== ".gitkeep",
  );
  if (existing.length > 0)
    throw new Error(
      `התיקייה site כבר לא ריקה, לא דורסים אותה: ${site}. כדי להתחיל מחדש צריך קודם למחוק אותה בעצמך.`,
    );
  await mkdir(site, { recursive: true });
  await cp(templateDir, site, {
    recursive: true,
    filter: (src) => src === templateDir || !isExcludedFromSite(basename(src)),
  });
  return site;
}

// Motion tools for a site that was created before they joined the template
// (pages started on an older version of the plugin). Idempotent: each part is
// added only if missing. Returns what was done; `install` means package.json
// gained `motion` and `npm install` must run.
const MOTION_CSS_MARKER = "===== כלי התנועה (components/motion) =====";
export async function scaffoldMotion(pageDir, { templateDir = SITE_TEMPLATE } = {}) {
  if (blank(pageDir)) throw new Error("חסרה תיקיית הדף");
  const site = join(resolve(pageDir), "site");
  if (!(await exists(join(site, "package.json"))))
    throw new Error(`אין עדיין אתר בתיקיית הדף: ${site}. קודם scaffold.mjs site.`);
  const done = [];
  if (!(await exists(join(site, "components", "motion", "index.ts")))) {
    await cp(join(templateDir, "components", "motion"), join(site, "components", "motion"), {
      recursive: true,
      filter: (src) => !isExcludedFromSite(basename(src)),
    });
    done.push("components/motion");
  }
  const cssPath = join(site, "app", "globals.css");
  const css = await readFile(cssPath, "utf8");
  if (!css.includes(MOTION_CSS_MARKER)) {
    const tpl = await readFile(join(templateDir, "app", "globals.css"), "utf8");
    const at = tpl.lastIndexOf("/*", tpl.indexOf(MOTION_CSS_MARKER));
    await writeFile(cssPath, `${css.trimEnd()}\n\n${tpl.slice(at)}`);
    done.push("globals.css");
  }
  const layoutPath = join(site, "app", "layout.tsx");
  let layout = await readFile(layoutPath, "utf8");
  if (!layout.includes("MotionRoot")) {
    const wrapped = layout.replace(/\{children\}/, "<MotionRoot>{children}</MotionRoot>");
    if (wrapped === layout)
      throw new Error(`לא מצאתי את {children} ב-${layoutPath}. צריך לעטוף אותו ב-<MotionRoot> בעצמך.`);
    layout = `import { MotionRoot } from "@/components/motion/MotionRoot";\n${wrapped}`;
    await writeFile(layoutPath, layout);
    done.push("app/layout.tsx");
  }
  const pkgPath = join(site, "package.json");
  const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
  const tplPkg = JSON.parse(await readFile(join(templateDir, "package.json"), "utf8"));
  let install = false;
  if (!pkg.dependencies?.motion) {
    pkg.dependencies = { ...(pkg.dependencies ?? {}), motion: tplPkg.dependencies.motion };
    await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
    done.push("package.json");
    install = true;
  }
  return { done, install };
}

// The section gallery (templates/gallery/) goes into the site as a temporary,
// noindex route: <site>/app/gallery-preview/. The design stage shows it to the
// business owner and reads its code, then deletes it (like brand-preview).
// Never overwrites: an existing gallery-preview is left as is.
const GALLERY_TEMPLATE = join(TEMPLATES, "gallery");
export async function scaffoldGallery(pageDir, { galleryDir = GALLERY_TEMPLATE } = {}) {
  if (blank(pageDir)) throw new Error("חסרה תיקיית הדף");
  const site = join(resolve(pageDir), "site");
  if (!(await exists(join(site, "package.json"))))
    throw new Error(`אין עדיין אתר בתיקיית הדף: ${site}. קודם scaffold.mjs site.`);
  const motion = await scaffoldMotion(pageDir);
  const target = join(site, "app", "gallery-preview");
  if (await exists(target)) return { created: false, path: target, motion };
  await cp(galleryDir, target, {
    recursive: true,
    filter: (src) => src === galleryDir || !isExcludedFromSite(basename(src)),
  });
  return { created: true, path: target, motion };
}

// The template files each stage starts from: [template name, path inside the
// page folder]. The only placeholder they get is {{pageName}}; design.md and
// references.md have none.
export const STAGE_FILES = {
  brief: [
    ["brief.md", "1-brief/brief.md"],
    ["customer-words.md", "1-brief/customer-words.md"],
  ],
  copy: [
    ["copy.md", "2-copy/copy.md"],
    ["images-list.md", "2-copy/images-list.md"],
  ],
  design: [
    ["design.md", "3-design/design.md"],
    ["references.md", "3-design/references.md"],
  ],
  check: [["report.md", "4-checks/report.md"]],
  // live has no file of its own: the address goes to the status note and site.config.ts
  connect: [["connections.md", "5-connect/connections.md"]],
};

// Copies the stage's template files into the page folder. Never overwrites:
// a file that is already there (even empty) is left as is and listed in `skipped`.
export async function scaffoldStageFiles(pageDir, stageId, { templatesDir = TEMPLATES } = {}) {
  if (blank(pageDir)) throw new Error("חסרה תיקיית הדף");
  if (blank(stageId) || !Object.hasOwn(STAGE_FILES, stageId))
    throw new Error(
      `שלב לא מוכר: ${stageId ?? ""}. אפשר: ${Object.keys(STAGE_FILES).join(", ")}`,
    );
  const page = resolve(pageDir);
  if (!(await exists(join(page, ".page", "status.json"))))
    throw new Error(
      `זו לא תיקיית דף: ${page}. תיקיית דף נוצרת עם /page-start ויש בה את .page/status.json.`,
    );
  const { pageName } = await readStatus(page);
  const created = [];
  const skipped = [];
  for (const [tpl, target] of STAGE_FILES[stageId]) {
    const p = join(page, target);
    if (await exists(p)) {
      skipped.push(p);
      continue;
    }
    let text = await readFile(join(templatesDir, tpl), "utf8");
    text = text.replaceAll("{{pageName}}", pageName || basename(page));
    await mkdir(dirname(p), { recursive: true });
    // "wx": if the file appeared in the meantime, fail instead of overwriting it.
    await writeFile(p, text, { flag: "wx" });
    created.push(p);
  }
  return { created, skipped };
}

const USAGE = [
  "שימוש:",
  "  scaffold.mjs locate <התיקייה הנוכחית>",
  "  scaffold.mjs main <התיקייה הראשית של העסק> <שם העסק> [--merge] [--folder=<שם באנגלית>]",
  "  scaffold.mjs brain <תיקיית המוח> [שם העסק] [--merge] [--folder=<שם באנגלית>]",
  "  scaffold.mjs business <תיקיית העסק> <שם העסק>",
  "  scaffold.mjs page <תיקיית העסק> <שם הדף>",
  "  scaffold.mjs site <תיקיית הדף>",
  "  scaffold.mjs gallery <תיקיית הדף>",
  "  scaffold.mjs motion <תיקיית הדף>",
  "  scaffold.mjs stage-files <תיקיית הדף> <brief|copy|design|check|connect>",
  "  scaffold.mjs sync-business <תיקיית הדף>",
  "  scaffold.mjs is-business <תיקייה>",
  "  scaffold.mjs find-root <תיקייה>",
  "  scaffold.mjs find-below <תיקייה>",
].join("\n");

class UsageError extends Error {}

async function cli([cmd, root, ...rest]) {
  const flags = cmd === "brain" || cmd === "main" ? rest.filter((a) => a.startsWith("--")) : [];
  for (const f of flags)
    if (f !== "--merge" && !/^--folder=./.test(f))
      throw new UsageError(`אפשרות לא מוכרת: ${f}\n${USAGE}`);
  const value = rest.filter((a) => !flags.includes(a)).join(" ");
  if (
    ![
      "locate",
      "main",
      "brain",
      "business",
      "page",
      "site",
      "gallery",
      "motion",
      "stage-files",
      "sync-business",
      "is-business",
      "find-root",
      "find-below",
    ].includes(cmd) ||
    blank(root)
  )
    throw new UsageError(USAGE);
  if (cmd === "locate") console.log(JSON.stringify(await locate(root), null, 2));
  else if (cmd === "brain" || cmd === "main")
    console.log(
      JSON.stringify(
        await (cmd === "main" ? scaffoldMain : scaffoldBrainProject)(root, {
          businessName: value,
          merge: flags.includes("--merge"),
          folder: flags.find((f) => f.startsWith("--folder="))?.slice("--folder=".length),
        }),
        null,
        2,
      ),
    );
  else if (cmd === "business")
    console.log(await scaffoldBusiness(root, { businessName: value }));
  else if (cmd === "page")
    console.log(await scaffoldPage(root, { pageName: value }));
  else if (cmd === "site") console.log(await scaffoldSite(root));
  else if (cmd === "gallery")
    console.log(JSON.stringify(await scaffoldGallery(root), null, 2));
  else if (cmd === "motion")
    console.log(JSON.stringify(await scaffoldMotion(root), null, 2));
  else if (cmd === "sync-business")
    console.log(
      JSON.stringify(await syncBusiness(root, { findBusinessRoot }), null, 2),
    );
  else if (cmd === "stage-files") {
    if (blank(value)) throw new UsageError(USAGE);
    console.log(JSON.stringify(await scaffoldStageFiles(root, value), null, 2));
  }
  else if (cmd === "is-business") console.log(await isBusinessRoot(root));
  else if (cmd === "find-below")
    console.log(JSON.stringify(await findBusinessRootsBelow(root), null, 2));
  else {
    const found = await findBusinessRoot(root);
    if (!found) {
      console.error(`לא נמצאה תיקיית עסק מעל ${root}`);
      process.exitCode = 2;
      return;
    }
    console.log(found);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  cli(process.argv.slice(2)).catch((e) => {
    console.error(
      e.code
        ? `לא הצלחתי לגשת לקובץ או לתיקייה (${e.code}): ${e.path ?? ""}`
        : e.message,
    );
    process.exit(1);
  });
}

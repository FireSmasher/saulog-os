const WIDGET_CODE = "PASTE_YOUR_CODE_HERE"
const WIDGET_URL = "PASTE_THE_WIDGET_ADDRESS_HERE"
// Saulog OS widgets for Scriptable. Lines 1 and 2 above are the only things you paste.
// One script, every widget: press and hold the widget, Edit Widget, and write in Parameter
//   streak, meals, gym, streak meals, streak gym, meals gym, all, week,
//   past meals, past gym, past streak
// Empty means all. Works small, wide, big, and on the lock screen. Light or dark like the phone.

const APP_URL = "https://firesmasher.github.io/saulog-os/next/"
const KEY = "saulog_widget_cache"
const two = (light, dark) => Color.dynamic(new Color(light), new Color(dark))
const BG = two("#ffffff", "#14181a")
const INK = two("#14181a", "#ffffff")
const SOFT = two("#5a6268", "#aab2b8")
const TRACK = two("#e4e8ea", "#343b40")
const FLAME = two("#d9540a", "#ff8a3d")
const ICE = two("#7cc8e0", "#5fb4cf")
const GYM = two("#007a99", "#4cc4e6")
// The background tells the day: warm once today counts, gold after a full week, cold after a freeze,
// night when it is late and there is still nothing (Edwin, 1 Jan 2027).
const SAFE = two("#fff4e8", "#241a12")
const GOLD = two("#fff6d1", "#262009")
const COLD = two("#eaf6fb", "#0f1c22")
const NIGHT = new Color("#24101a")
const NIGHT_SOFT = new Color("#e3c3cf")
const NIGHT_FLAME = new Color("#ff9a52")
const LATE_HOUR = 21

// What each size shows (picture, number or words), as picked by Edwin on 29 Dec 2026.
const LOOKS = {
  small: { streak: "picture", meals: "number", gym: "picture", mix: "picture", week: "days", "past meals": "bars", "past gym": "body", "past streak": "face" },
  medium: { streak: "words", meals: "picture", gym: "picture", mix: "picture", all: "number", week: "lines", "past meals": "bars", "past gym": "body", "past streak": "face" },
  large: { streak: "words", meals: "words", gym: "picture", mix: "picture", week: "lines", "past meals": "numbers", "past gym": "numbers", "past streak": "board" },
}
const SIZE = { small: [130, 130], medium: [310, 130], large: [310, 326] }
const SINGLE = ["week", "past meals", "past gym", "past streak"]

const num = (n) => Math.round(n).toLocaleString("en-GB")
const days = (n) => (n === 1 ? "day" : "days")

async function load() {
  try {
    const req = new Request(WIDGET_URL.replace(/\/+$/, "") + "?t=" + encodeURIComponent(WIDGET_CODE) + "&z=" + encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || ""))
    req.timeoutInterval = 10
    const data = await req.loadJSON()
    if (req.response.statusCode !== 200 || typeof data.streak !== "number") throw new Error("bad")
    Keychain.set(KEY, JSON.stringify({ data, savedOn: new Date().toDateString() }))
    return data
  } catch (e) {
    if (!Keychain.contains(KEY)) return null
    const { data, savedOn } = JSON.parse(Keychain.get(KEY))
    if (savedOn === new Date().toDateString()) return data
    // No internet since yesterday: nothing from today is known.
    return { ...data, doneToday: false, gymDone: false, kcal: 0, protein: 0, meals: [], photo: null, photoIn: false, old: true, moods: data.moodsOpen }
  }
}

// The character and the body are the app's own pictures, kept on the phone after the first time.
async function picture(name) {
  const fm = FileManager.local()
  const path = fm.joinPath(fm.cacheDirectory(), "saulog-" + name + ".png")
  if (fm.fileExists(path)) return fm.readImage(path)
  try {
    const img = await new Request(APP_URL + "widget/" + name + ".png").loadImage()
    fm.writeImage(path, img)
    return img
  } catch (e) {
    return null
  }
}

async function body(muscles) {
  const base = await picture("body")
  if (!base) return null
  const c = new DrawContext()
  c.size = base.size
  c.opaque = false
  c.respectScreenScale = false
  const all = new Rect(0, 0, base.size.width, base.size.height)
  c.drawImageInRect(base, all)
  for (const m of muscles) {
    const img = await picture("m-" + m)
    if (img) c.drawImageInRect(img, all)
  }
  return c.getImage()
}

function text(at, words, size, color, bold) {
  const t = at.addText(String(words))
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size)
  if (color) t.textColor = color
  t.minimumScaleFactor = 0.6
  return t
}

function image(at, img, w, h, round) {
  const i = at.addImage(img)
  i.imageSize = new Size(w, h)
  if (round) {
    i.applyFillingContentMode()
    i.cornerRadius = round
  } else i.applyFittingContentMode()
  return i
}

function block(at, w, h, color, round) {
  const s = at.addStack()
  s.size = new Size(Math.max(1, w), Math.max(1, h))
  s.backgroundColor = color
  s.cornerRadius = round
  return s
}

const row = (at, gap) => {
  const s = at.addStack()
  s.centerAlignContent()
  if (gap) s.spacing = gap
  return s
}
const col = (at, gap) => {
  const s = at.addStack()
  s.layoutVertically()
  if (gap) s.spacing = gap
  return s
}

// The calories of today, one block a meal, like the bar in the app.
function mealBar(at, d, w) {
  const goal = Math.max(d.kcalTarget, d.kcal, 1)
  const s = row(at, 3)
  const free = w - 3 * d.meals.length
  for (const m of d.meals) block(s, (m.kcal / goal) * free, 9, INK, 4)
  if (d.kcal < goal) block(s, ((goal - d.kcal) / goal) * free, 9, TRACK, 4)
}

function weekDots(at, d, w) {
  const s = row(at, 4)
  const size = Math.min(22, (w - 24) / 7)
  for (const x of d.week) block(s, size, size, x.streak ? FLAME : x.ice ? ICE : TRACK, size / 2)
}

function facts(kind, d) {
  if (kind === "streak") return { n: num(d.streak), sub: days(d.streak) }
  if (kind === "meals") return { n: num(d.kcal), sub: d.kcalTarget ? "of " + num(d.kcalTarget) + " kcal" : "kcal" }
  return { n: d.gym, sub: d.gym === "Rest day" ? "Easy today" : d.exercises + (d.exercises === 1 ? " exercise" : " exercises") }
}

const LINK = { streak: "streak", meals: "food", gym: "gym" }

async function cell(w, kind, d, look, width, height, mood) {
  const s = w.addStack()
  s.size = new Size(width, height)
  s.url = APP_URL + "?go=" + LINK[kind]
  s.centerAlignContent()
  const f = facts(kind, d)
  const wide = width > height * 1.55
  const low = height < 84
  const face = await picture(kind === "streak" ? mood : kind === "meals" ? (d.meals.length ? "happy" : mood) : d.gymDone ? "proud" : "wait")

  if (look === "words") {
    const tall = height > 200
    const inner = wide ? row(s, 12) : col(s, 10)
    if (face) image(inner, face, wide ? height * 0.9 : Math.min(180, height * 0.55), wide ? height * 0.9 : Math.min(180, height * 0.55))
    const words = col(inner, 4)
    const t = text(words, d.lines[kind === "streak" ? mood : kind], tall ? 26 : 19, INK, true)
    t.lineLimit = 4
    text(words, kind === "gym" ? f.n : f.n + " " + f.sub, 14, SOFT)
    s.addSpacer()
    return
  }

  if (look === "number") {
    const c = col(s, 4)
    c.addSpacer()
    const n = text(c, f.n, Math.min(44, width / 3), kind === "streak" ? FLAME : INK, true)
    n.lineLimit = 1
    text(c, f.sub, 13, SOFT).lineLimit = 1
    c.addSpacer(4)
    if (kind === "meals") mealBar(c, d, width - 12)
    if (kind === "streak") weekDots(c, d, width - 12)
    if (kind === "gym") {
      const g = row(c, 4)
      for (const x of d.week) block(g, (width - 36) / 7, 9, x.gym ? GYM : TRACK, 4)
    }
    c.addSpacer()
    s.addSpacer()
    return
  }

  // Pictures: his last meal, the muscles, the character.
  if (kind === "meals" && d.photoImage) {
    if (!wide && !low) {
      s.backgroundImage = d.photoImage
      s.cornerRadius = 16
      const c = col(s)
      c.size = new Size(width, height)
      c.setPadding(0, 10, 9, 10)
      const shade = new LinearGradient()
      shade.colors = [new Color("#000000", 0), new Color("#000000", 0.75)]
      shade.locations = [0.35, 1]
      c.backgroundGradient = shade
      c.addSpacer()
      text(c, f.n, 28, Color.white(), true).lineLimit = 1
      text(c, f.sub, 13, Color.white()).lineLimit = 1
      return
    }
    const pw = low ? height : Math.min(height, width * 0.45)
    image(s, d.photoImage, pw, height, 14)
    s.addSpacer(12)
    const c = col(s, 3)
    text(c, f.n, low ? 21 : 32, INK, true).lineLimit = 1
    text(c, f.sub, 13, SOFT).lineLimit = 1
    if (!low) mealBar(c, d, width - pw - 20)
    s.addSpacer()
    return
  }
  // No meal photo today: a plate waits, so the same face is not there twice.
  const plate = kind === "meals"
  const pic = plate ? SFSymbol.named("fork.knife.circle").image : kind === "gym" ? await body(d.gym === "Rest day" ? [] : d.gymMuscles.main) : face
  const draw = (at, w1, h1) => {
    const i = image(at, pic, plate ? w1 * 0.7 : w1, plate ? h1 * 0.7 : h1)
    if (plate) i.tintColor = SOFT
  }
  const side = wide || low
  const ph = Math.max(30, height - (side ? 4 : 42))
  const pw = Math.min(kind === "gym" ? ph * 1.02 : ph, side ? width * 0.5 : width)
  if (side) {
    const box = row(s)
    box.size = new Size(pw, ph)
    if (pic) draw(box, pw, ph)
    s.addSpacer(12)
    const c = col(s, 1)
    text(c, f.n, low ? 21 : kind === "streak" ? 48 : 30, kind === "streak" ? FLAME : INK, true).lineLimit = 1
    text(c, f.sub, 13, SOFT).lineLimit = 1
    s.addSpacer()
    return
  }
  const c = col(s, 4)
  const top = row(c)
  top.size = new Size(width, ph)
  if (pic) draw(top, pw, ph)
  const bottom = row(c, 5)
  bottom.size = new Size(width, 36)
  text(bottom, f.n, kind === "streak" ? 32 : width < 100 ? 16 : 22, kind === "streak" ? FLAME : INK, true).lineLimit = 1
  if (kind !== "gym" && width > 100) text(bottom, kind === "streak" ? f.sub : "kcal", 14, SOFT).lineLimit = 1
}

// Late and nothing in: one face, one clock, one thing to do. Nothing else.
function lateWords(d) {
  if (d.old || new Date().getHours() < LATE_HOUR) return null
  if (d.photoIn && !d.doneToday) return { face: "wait", top: "Your photo is in", sub: "Open me once" }
  if (!d.doneToday && d.streak > 0) return { face: "furious", top: d.freezes > 0 ? "A freeze goes in" : "Streak of " + num(d.streak) + " ends in", sub: "One photo saves it" }
  if (!d.meals.length && !d.photoIn) return { face: "offended", top: "No food today", sub: "One photo is enough" }
  return null
}

function midnight() {
  const m = new Date()
  m.setHours(24, 0, 0, 0)
  return m
}

function clock(at, size, color, middle) {
  const t = at.addDate(midnight())
  t.applyTimerStyle()
  t.font = Font.boldSystemFont(size)
  if (color) t.textColor = color
  t.lineLimit = 1
  t.minimumScaleFactor = 0.6
  if (middle) t.centerAlignText()
  else t.leftAlignText()
}

async function late(w, words, size, width, height) {
  w.backgroundColor = NIGHT
  w.url = APP_URL + "?go=food"
  const face = await picture(words.face)
  const line = (at, s, px, color, bold, middle) => {
    const t = text(at, s, px, color, bold)
    t.lineLimit = 1
    if (middle) t.centerAlignText()
  }
  if (size === "medium") {
    const s = row(w, 14)
    if (face) image(s, face, height * 0.95, height * 0.95)
    const c = col(s, 2)
    line(c, words.top, 16, Color.white(), true)
    clock(c, 42, NIGHT_FLAME)
    line(c, words.sub, 14, NIGHT_SOFT)
    return
  }
  const big = size === "large"
  const top = row(w)
  top.size = new Size(width, big ? 180 : 58)
  top.addSpacer()
  if (face) image(top, face, big ? 180 : 58, big ? 180 : 58)
  top.addSpacer()
  w.addSpacer(big ? 14 : 4)
  line(w, words.top, big ? 22 : 14, Color.white(), true, true)
  clock(w, big ? 60 : 28, NIGHT_FLAME, true)
  line(w, words.sub, big ? 17 : 12, NIGHT_SOFT, false, true)
}

const TITLE = { week: "This week", "past meals": "Your meals", "past gym": "Your workouts", "past streak": "Streak" }

async function past(w, kind, d, look, width, height, mood) {
  w.url = APP_URL + "?go=" + (kind === "past gym" ? "gym" : kind === "past meals" ? "food" : "streak")
  const big = height > 200
  text(w, kind === "past streak" && width < 200 ? num(d.streak) + " " + days(d.streak) : TITLE[kind], 14, INK, true)
  w.addSpacer(8)
  const h = height - 26

  if (look === "days" || look === "lines") {
    const s = col(w, look === "days" ? 5 : big ? 26 : 10)
    const lines = [["streak", FLAME, "flame.fill"], ["food", INK, "fork.knife"], ["gym", GYM, "dumbbell.fill"]]
    for (const [k, color, icon] of lines) {
      const r = row(s, look === "days" ? 4 : 6)
      if (look === "lines") {
        const pic = r.addImage(SFSymbol.named(icon).image)
        pic.imageSize = new Size(20, 20)
        pic.tintColor = color
        r.addSpacer(6)
      }
      const cw = look === "days" ? (width - 24) / 7 : (width - 76) / 7
      const ch = look === "days" ? (h - 10) / 3 : big ? 46 : 22
      for (const x of d.week) block(r, cw, ch, x[k] ? color : k === "streak" && x.ice ? ICE : TRACK, look === "days" ? 4 : 8)
    }
    if (big) {
      const r = row(s, 6)
      r.addSpacer(26)
      for (const x of d.week) {
        const l = row(r)
        l.size = new Size((width - 76) / 7, 20)
        text(l, x.letter, 14, x.today ? INK : SOFT, x.today)
      }
    }
    return
  }
  if (look === "bars") {
    const s = w.addStack()
    s.spacing = width > 200 ? 12 : 5
    s.bottomAlignContent()
    const most = Math.max(d.kcalTarget, ...d.eaten.map((x) => x.kcal), 1)
    const bw = (width - 6 * s.spacing) / 7
    for (const x of d.eaten) {
      const c = col(s, 4)
      c.size = new Size(bw, h)
      c.addSpacer()
      block(c, bw, (x.kcal / most) * (h - 24), x.kcal ? INK : TRACK, 4)
      const l = row(c)
      l.size = new Size(bw, 14)
      text(l, x.letter, 11, SOFT)
    }
    return
  }
  if (look === "body") {
    const s = row(w, 14)
    const pic = await body(d.weekMuscles.main)
    if (pic) image(s, pic, h * 1.02, h)
    if (width < 200) return
    const c = col(s, 2)
    text(c, num(d.gymThisWeek), 40, INK, true)
    text(c, d.gymThisWeek === 1 ? "workout this week" : "workouts this week", 13, SOFT)
    s.addSpacer()
    return
  }
  if (look === "numbers") {
    const list =
      kind === "past meals"
        ? [[num(d.kcalADay), "kcal a day"], [num(d.proteinADay) + " g", "protein a day"], [num(d.mealsThisWeek), "meals this week"]]
        : [[num(d.gymThisWeek), "workouts this week"], [num(d.gymThisMonth), "workouts this month"], [num(d.setsThisWeek), "sets this week"]]
    for (const [n, words] of list) {
      text(w, n, 46, INK, true)
      text(w, words, 15, SOFT)
      w.addSpacer()
    }
    return
  }
  if (look === "board") {
    const c = col(w, 4)
    const size = (width - 13 * 4) / 14
    const high = (h - 11 * 4) / 12
    for (let y = 0; y < 12; y++) {
      const r = row(c, 4)
      for (const x of d.board.slice(y * 14, y * 14 + 14)) block(r, size, high, x === "1" ? FLAME : x === "f" ? ICE : TRACK, 5)
    }
    return
  }
  const s = row(w, 14)
  const face = await picture(mood)
  if (face) image(s, face, h, h)
  if (width < 200) return
  const c = col(s, 2)
  text(c, num(d.streak) + " " + days(d.streak), 32, FLAME, true)
  text(c, "Best: " + num(d.best), 14, SOFT)
  s.addSpacer()
}

// Lock screen: the iPhone gives everything one colour.
const ICON = { streak: "flame.fill", meals: "fork.knife", gym: "dumbbell.fill" }
function lock(w, family, kinds, d, mood) {
  const kind = kinds[0]
  const words = kind === "gym" || SINGLE.includes(kind) ? null : lateWords(d)
  if (words && family === "accessoryInline") {
    const s = w.addStack()
    s.addImage(SFSymbol.named("moon.fill").image)
    s.addText(words.top.replace(/ ends in$/, " at risk"))
    return
  }
  if (words && family === "accessoryRectangular") {
    text(w, words.top, 14, null, true).lineLimit = 1
    clock(w, 24, null)
    text(w, words.sub, 12).lineLimit = 1
    return
  }
  const all = kinds.length > 1 || (family === "accessoryInline" && !ICON[kind])
  if (family === "accessoryInline") {
    const left = Math.max(0, d.kcalTarget - d.kcal)
    const protein = Math.max(0, d.proteinTarget - d.protein)
    const line = all
      ? d.streak + " " + days(d.streak) + ". " + d.short[mood]
      : kind === "streak"
        ? d.streak + " " + days(d.streak)
        : kind === "meals"
          ? num(left) + " kcal left, " + num(protein) + " g protein"
          : d.lines.gym
    const s = w.addStack()
    s.addImage(SFSymbol.named(ICON[all ? "streak" : kind] || ICON.streak).image)
    s.addText(line)
    return
  }
  if (family === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true
    const icon = row(w)
    icon.addSpacer()
    const i = icon.addImage(SFSymbol.named(ICON[kind] || ICON.streak).image)
    i.imageSize = new Size(20, 20)
    icon.addSpacer()
    const n = text(w, kind === "meals" ? (d.kcal >= 1000 ? (d.kcal / 1000).toFixed(1) + "k" : num(d.kcal)) : kind === "gym" ? num(d.gymThisWeek) : num(d.streak), 17, null, true)
    n.centerAlignText()
    return
  }
  if (kind === "week") {
    const s = row(w, 4)
    for (const x of d.week) {
      const c = col(s, 2)
      const l = row(c)
      l.size = new Size(17, 14)
      text(l, x.letter, 11, null, x.today)
      const i = row(c)
      i.size = new Size(17, 18)
      const mark = i.addImage(SFSymbol.named(x.streak ? "flame.fill" : x.ice ? "snowflake" : "circle").image)
      mark.imageSize = new Size(14, 14)
    }
    return
  }
  if (all) {
    const s = row(w, 8)
    for (const [icon, n] of [["flame.fill", num(d.streak)], ["fork.knife", num(d.kcal)], ["dumbbell.fill", num(d.gymThisWeek)]]) {
      const c = col(s, 2)
      const i = c.addImage(SFSymbol.named(icon).image)
      i.imageSize = new Size(18, 18)
      text(c, n, 17, null, true).lineLimit = 1
    }
    return
  }
  const s = row(w, 8)
  const i = s.addImage(SFSymbol.named(ICON[kind] || ICON.streak).image)
  i.imageSize = new Size(32, 32)
  const c = col(s)
  const f = facts(kind, d)
  text(c, kind === "streak" ? f.n + " " + f.sub : kind === "meals" ? f.n + " kcal" : f.n, 17, null, true).lineLimit = 1
  text(c, kind === "streak" ? (d.doneToday ? "Safe today" : "Not safe yet") : kind === "meals" ? num(d.protein) + " of " + num(d.proteinTarget) + " g protein" : d.gymThisWeek + " this week", 13).lineLimit = 1
}

function kindsOf(words) {
  const p = String(words || "all").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim()
  if (SINGLE.includes(p)) return [p]
  const kinds = ["streak", "meals", "gym"].filter((k) => p.split(" ").includes(k))
  return kinds.length ? kinds : ["streak", "meals", "gym"]
}

async function build(d, family, words) {
  const w = new ListWidget()
  w.url = APP_URL
  w.refreshAfterDate = new Date(Math.min(Date.now() + 15 * 60 * 1000, midnight().getTime() + 5000)) // the clock must not run on after midnight
  const onLock = family.startsWith("accessory")
  if (!d) {
    if (!onLock) w.backgroundColor = BG
    text(w, "Open Saulog OS", 14, onLock ? null : INK, true)
    return w
  }
  const kinds = kindsOf(words)
  const mood = d.moods[new Date().getHours()]
  if (onLock) {
    lock(w, family, kinds, d, mood)
    return w
  }
  w.backgroundColor = mood === "frozen" ? COLD : !d.doneToday ? BG : d.gold ? GOLD : SAFE
  w.setPadding(14, 14, 14, 14)
  const size = LOOKS[family] ? family : "large"
  const [width, height] = SIZE[size]
  const looks = LOOKS[size]
  if (SINGLE.includes(kinds[0])) {
    await past(w, kinds[0], d, looks[kinds[0]], width, height, mood)
    return w
  }
  const lateNow = kinds.length === 1 && kinds[0] === "gym" ? null : lateWords(d)
  if (lateNow) {
    await late(w, lateNow, size, width, height)
    return w
  }
  if (d.photo) d.photoImage = await new Request(d.photo).loadImage().catch(() => null)
  const look = kinds.length === 1 ? looks[kinds[0]] : kinds.length === 3 && looks.all ? looks.all : looks.mix
  if (kinds.length === 1) w.url = APP_URL + "?go=" + LINK[kinds[0]]
  const side = size === "medium"
  const gap = side ? 16 : 8
  const n = kinds.length
  const s = side ? row(w, gap) : col(w, gap)
  for (const k of kinds) await cell(s, k, d, look, side ? (width - gap * (n - 1)) / n : width, side ? height : (height - gap * (n - 1)) / n, mood)
  return w
}

const family = config.widgetFamily || "medium"
const widget = await build(await load(), family, args.widgetParameter)
if (config.runsInWidget) Script.setWidget(widget)
else await widget.presentMedium()
Script.complete()

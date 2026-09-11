const defaults = {
  carbs: ["לחם", "טוסט", "פיתה", "טורטיה", "לחמניה", "לחם מטוגן"],
  spreads: ["חמאה", "אבוקדו", "שוקולד", "גבינה צהובה", "קוטג׳"],
  vegetables: ["מלפפון", "עגבניה שרי", "פלפל"],
  fruits: ["ענבים", "בננה", "דובדבנים"],
  lunch: ["פסטה בולונז", "סושי", "ראמן"]
}

const initialState = () => ({
  inventory: Object.fromEntries(Object.entries(defaults).map(([key, items]) => [key, items.map(name => ({ name, available: true }))])),
  children: [{ id: "omer", name: "עומר" }],
  selections: { omer: { morning: null, lunch: null } }
})

function normalizeState(value) {
  const state = value || initialState()
  if (!Array.isArray(state.children) || !state.children.length) state.children = [{ id: "omer", name: "עומר" }]
  if (state.selections?.morning !== undefined || state.selections?.lunch !== undefined) {
    state.selections = { [state.children[0].id]: { morning: state.selections.morning || null, lunch: state.selections.lunch || null } }
  }
  if (!state.selections || typeof state.selections !== "object") state.selections = {}
  state.children.forEach(child => {
    if (!state.selections[child.id]) state.selections[child.id] = { morning: null, lunch: null }
  })
  return state
}

const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } })

const escapeHtml = value => String(value).replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char])

async function hashPin(pin) {
  const data = new TextEncoder().encode(String(pin))
  const digest = await crypto.subtle.digest("SHA-256", data)
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("")
}

async function verifyParentPin(env, pin) {
  const savedHash = await env.MEAL_PLANNER.get("parent-pin-hash")
  if (savedHash) return await hashPin(pin) === savedHash
  return String(pin) === String(env.PARENT_PIN || "2468")
}

async function sendEmail(env, selection) {
  if (!env.RESEND_API_KEY || !env.PARENT_EMAIL) return
  const mealName = selection.meal === "morning" ? "ארוחת עשר" : "ארוחת צהריים"
  const chosen = Object.values(selection.items || {}).flat().map(escapeHtml).join(", ")
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: env.RESEND_FROM || "Meal Planner <onboarding@resend.dev>",
      to: [env.PARENT_EMAIL],
      subject: `${selection.childName} בחר/ה: ${mealName}`,
      html: `<div dir="rtl" style="font-family:Arial,sans-serif"><h2>${escapeHtml(selection.childName)} — ${mealName}</h2><p><b>הבחירה:</b> ${chosen || "לא נבחרו פריטים"}</p><p><b>הערה:</b> ${escapeHtml(selection.note || "אין")}</p><p>הבחירה מופיעה גם באזור ההורה באתר.</p></div>`
    })
  })
  if (!response.ok) throw new Error("email delivery failed")
}

async function handleApi(request, env, ctx, pathname) {
  if (!env.MEAL_PLANNER) return json({ error: "חיבור האחסון MEAL_PLANNER אינו מוגדר" }, 500)
  const action = pathname.replace(/^\/api\/?/, "")
  let state = normalizeState(await env.MEAL_PLANNER.get("state", "json"))

  if (request.method === "GET" && !action) return json(state)

  const providedPin = request.headers.get("x-parent-pin") || ""
  if (action === "verify" && request.method === "POST") return await verifyParentPin(env, providedPin) ? json({ ok: true }) : json({ error: "קוד שגוי" }, 401)

  if (action === "pin" && request.method === "POST") {
    if (!await verifyParentPin(env, providedPin)) return json({ error: "אין הרשאה" }, 401)
    const body = await request.json()
    const newPin = String(body.newPin || "").trim()
    if (!/^\d{4,8}$/.test(newPin)) return json({ error: "הקוד חייב להכיל 4 עד 8 ספרות" }, 400)
    await env.MEAL_PLANNER.put("parent-pin-hash", await hashPin(newPin))
    return json({ ok: true })
  }

  if (action === "inventory" && request.method === "POST") {
    if (!await verifyParentPin(env, providedPin)) return json({ error: "אין הרשאה" }, 401)
    const body = await request.json()
    state.inventory = body.inventory
    await env.MEAL_PLANNER.put("state", JSON.stringify(state))
    return json(state)
  }

  if (action === "children" && request.method === "POST") {
    if (!await verifyParentPin(env, providedPin)) return json({ error: "אין הרשאה" }, 401)
    const body = await request.json()
    if (!Array.isArray(body.children) || !body.children.length || body.children.length > 20) return json({ error: "רשימת ילדים לא תקינה" }, 400)
    const children = body.children.map(child => ({ id: String(child.id || "").slice(0, 80), name: String(child.name || "").trim().slice(0, 30) })).filter(child => child.id && child.name)
    if (!children.length) return json({ error: "חייב להישאר לפחות ילד אחד" }, 400)
    const nextSelections = {}
    children.forEach(child => { nextSelections[child.id] = state.selections[child.id] || { morning: null, lunch: null } })
    state.children = children
    state.selections = nextSelections
    await env.MEAL_PLANNER.put("state", JSON.stringify(state))
    return json(state)
  }

  if (action === "selection" && request.method === "POST") {
    const body = await request.json()
    if (!["morning", "lunch"].includes(body.meal)) return json({ error: "סוג ארוחה לא תקין" }, 400)
    const child = state.children.find(item => item.id === body.childId)
    if (!child) return json({ error: "הילד לא נמצא" }, 404)
    if (!state.selections[child.id]) state.selections[child.id] = { morning: null, lunch: null }
    state.selections[child.id][body.meal] = { childId: child.id, childName: child.name, meal: body.meal, items: body.items || {}, note: String(body.note || "").slice(0, 300), savedAt: new Date().toISOString() }
    await env.MEAL_PLANNER.put("state", JSON.stringify(state))
    ctx.waitUntil(sendEmail(env, state.selections[child.id][body.meal]).catch(console.error))
    return json(state)
  }

  return json({ error: "לא נמצא" }, 404)
}

export default {
  async fetch(request, env, ctx) {
    try {
      const url = new URL(request.url)
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return handleApi(request, env, ctx, url.pathname)
      return env.ASSETS.fetch(request)
    } catch (error) {
      console.error(error)
      return json({ error: "אירעה שגיאה בשרת" }, 500)
    }
  }
}

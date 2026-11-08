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
  parents: [{ id: "parent-1", name: "הורה 1" }],
  selections: { omer: { morning: null, lunch: null } }
})

function normalizeState(value) {
  const state = value || initialState()
  if (!Array.isArray(state.children) || !state.children.length) state.children = [{ id: "omer", name: "עומר" }]
  if (!Array.isArray(state.parents) || !state.parents.length) state.parents = [{ id: "parent-1", name: "הורה 1" }]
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

async function verifyParentPin(env, state, parentId, pin) {
  const parent = state.parents.find(item => item.id === parentId)
  if (!parent) return false
  const savedHash = await env.MEAL_PLANNER.get(`parent-pin-hash:${parentId}`)
  if (savedHash) return await hashPin(pin) === savedHash
  // הורים שנוצרו בגרסה הישנה מתחילים עם הקוד המשותף הישן,
  // ויקבלו מפתח אישי ברגע שישנו את הקוד באזור ההורה.
  const legacyHash = await env.MEAL_PLANNER.get("parent-pin-hash")
  if (legacyHash) return await hashPin(pin) === legacyHash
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

  const providedParentId = request.headers.get("x-parent-id") || ""
  const providedPin = request.headers.get("x-parent-pin") || ""
  const isAuthorized = () => verifyParentPin(env, state, providedParentId, providedPin)
  if (action === "verify" && request.method === "POST") return await isAuthorized() ? json({ ok: true }) : json({ error: "שם הורה או קוד שגויים" }, 401)

  if (action === "pin" && request.method === "POST") {
    if (!await isAuthorized()) return json({ error: "אין הרשאה" }, 401)
    const body = await request.json()
    const newPin = String(body.newPin || "").trim()
    if (!/^\d{4,8}$/.test(newPin)) return json({ error: "הקוד חייב להכיל 4 עד 8 ספרות" }, 400)
    await env.MEAL_PLANNER.put(`parent-pin-hash:${providedParentId}`, await hashPin(newPin))
    return json({ ok: true })
  }

  if (action === "inventory" && request.method === "POST") {
    if (!await isAuthorized()) return json({ error: "אין הרשאה" }, 401)
    const body = await request.json()
    state.inventory = body.inventory
    await env.MEAL_PLANNER.put("state", JSON.stringify(state))
    return json(state)
  }

  if (action === "children" && request.method === "POST") {
    if (!await isAuthorized()) return json({ error: "אין הרשאה" }, 401)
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

  if (action === "parents/add" && request.method === "POST") {
    if (!await isAuthorized()) return json({ error: "אין הרשאה" }, 401)
    const body = await request.json()
    const name = String(body.name || "").trim().slice(0, 30)
    const pin = String(body.pin || "").trim()
    if (!name) return json({ error: "יש להזין שם להורה" }, 400)
    if (!/^\d{4,8}$/.test(pin)) return json({ error: "הקוד חייב להכיל 4 עד 8 ספרות" }, 400)
    if (state.parents.length >= 20) return json({ error: "לא ניתן להוסיף יותר מ-20 הורים" }, 400)
    if (state.parents.some(parent => parent.name.toLowerCase() === name.toLowerCase())) return json({ error: "כבר קיים הורה בשם הזה" }, 400)
    const parent = { id: crypto.randomUUID(), name }
    await env.MEAL_PLANNER.put(`parent-pin-hash:${parent.id}`, await hashPin(pin))
    state.parents.push(parent)
    await env.MEAL_PLANNER.put("state", JSON.stringify(state))
    return json(state)
  }

  if (action === "parents/rename" && request.method === "POST") {
    if (!await isAuthorized()) return json({ error: "אין הרשאה" }, 401)
    const body = await request.json()
    const parentId = String(body.parentId || "")
    const name = String(body.name || "").trim().slice(0, 30)
    if (parentId !== providedParentId) return json({ error: "ניתן לשנות רק את שם ההורה הפעיל" }, 403)
    if (!name) return json({ error: "יש להזין שם להורה" }, 400)
    if (state.parents.some(parent => parent.id !== parentId && parent.name.toLowerCase() === name.toLowerCase())) return json({ error: "כבר קיים הורה בשם הזה" }, 400)
    state.parents = state.parents.map(parent => parent.id === parentId ? { ...parent, name } : parent)
    await env.MEAL_PLANNER.put("state", JSON.stringify(state))
    return json(state)
  }

  if (action === "parents/delete" && request.method === "POST") {
    if (!await isAuthorized()) return json({ error: "אין הרשאה" }, 401)
    const body = await request.json()
    const parentId = String(body.parentId || "")
    if (state.parents.length === 1) return json({ error: "חייב להישאר לפחות הורה אחד" }, 400)
    if (parentId === providedParentId) return json({ error: "לא ניתן למחוק את ההורה הפעיל" }, 400)
    if (!state.parents.some(parent => parent.id === parentId)) return json({ error: "ההורה לא נמצא" }, 404)
    state.parents = state.parents.filter(parent => parent.id !== parentId)
    await env.MEAL_PLANNER.put("state", JSON.stringify(state))
    await env.MEAL_PLANNER.delete(`parent-pin-hash:${parentId}`)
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

const defaults = {
  carbs: ["לחם", "טוסט", "פיתה", "טורטיה", "לחמניה", "לחם מטוגן"],
  spreads: ["חמאה", "אבוקדו", "שוקולד", "גבינה צהובה", "קוטג׳"],
  vegetables: ["מלפפון", "עגבניה שרי", "פלפל"],
  fruits: ["ענבים", "בננה", "דובדבנים"],
  lunch: ["פסטה בולונז", "סושי", "ראמן"]
}

const labels = {
  carbs: ["פחמימה", "🍞"],
  spreads: ["ממרחים", "🧀"],
  vegetables: ["ירקות", "🥒"],
  fruits: ["פירות", "🍌"],
  lunch: ["ארוחת צהריים", "🍝"]
}

const initialState = () => ({
  inventory: Object.fromEntries(Object.entries(defaults).map(([key, items]) => [key, items.map(name => ({ name, available: true }))])),
  children: [{ id: "omer", name: "עומר" }],
  parents: [{ id: "parent-1", name: "הורה 1" }],
  selections: { omer: { morning: null, lunch: null } }
})

let state = initialState()
let route = location.hash.replace("#", "") || "home"
let parentUnlocked = sessionStorage.getItem("parentUnlocked") === "yes"
let selectedChildId = localStorage.getItem("mealPlannerChildId") || "omer"
let selectedParentId = sessionStorage.getItem("mealPlannerParentId") || "parent-1"
let draft = { morning: {}, lunch: { lunch: [] }, notes: { morning: "", lunch: "" } }
let deferredInstallPrompt = null

const app = document.querySelector("#app")
const toast = document.querySelector("#toast")
const backButton = document.querySelector("#back-button")
const installButton = document.querySelector("#install-button")

function escapeHtml(value = "") {
  return String(value).replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[char]))
}

function showToast(message) {
  toast.textContent = message
  toast.classList.add("show")
  clearTimeout(showToast.timer)
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2800)
}

function normalizeState(value) {
  const next = value || initialState()
  if (!Array.isArray(next.children) || !next.children.length) next.children = [{ id: "omer", name: "עומר" }]
  if (!Array.isArray(next.parents) || !next.parents.length) next.parents = [{ id: "parent-1", name: "הורה 1" }]
  if (next.selections?.morning !== undefined || next.selections?.lunch !== undefined) {
    next.selections = { [next.children[0].id]: { morning: next.selections.morning || null, lunch: next.selections.lunch || null } }
  }
  if (!next.selections || typeof next.selections !== "object") next.selections = {}
  next.children.forEach(child => {
    if (!next.selections[child.id]) next.selections[child.id] = { morning: null, lunch: null }
  })
  if (!next.children.some(child => child.id === selectedChildId)) selectedChildId = next.children[0].id
  if (!next.parents.some(parent => parent.id === selectedParentId)) selectedParentId = next.parents[0].id
  localStorage.setItem("mealPlannerChildId", selectedChildId)
  sessionStorage.setItem("mealPlannerParentId", selectedParentId)
  return next
}

function selectedChild() {
  return state.children.find(child => child.id === selectedChildId) || state.children[0]
}

function selectedParent() {
  return state.parents.find(parent => parent.id === selectedParentId) || state.parents[0]
}

function parentAuthHeaders() {
  return {
    "x-parent-id": selectedParentId,
    "x-parent-pin": sessionStorage.getItem("parentPin") || ""
  }
}

async function api(path = "", options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) }
  })
  if (!response.ok) {
    const error = new Error((await response.json().catch(() => ({}))).error || "שגיאת תקשורת")
    error.status = response.status
    throw error
  }
  return response.json()
}

async function loadState() {
  try {
    state = normalizeState(await api())
    localStorage.setItem("mealPlannerState", JSON.stringify(state))
  } catch {
    state = normalizeState(JSON.parse(localStorage.getItem("mealPlannerState") || "null") || initialState())
  }
  render()
}

function saveLocal() {
  localStorage.setItem("mealPlannerState", JSON.stringify(state))
}

function navigate(next) {
  location.hash = next
}

function homeView() {
  return `
    <section class="hero">
      <div class="hero-copy">
        <p class="eyebrow">התכנון היומי שלנו</p>
        <h1>אז מה אוכלים היום?</h1>
        <p>בוחרים ארוחה בכמה לחיצות, שומרים, וההורה כבר יודע בדיוק מה להכין.</p>
        <div class="button-row">
          <button class="primary-button" data-go="morning">לבחירת ארוחת עשר</button>
          <button class="secondary-button" data-go="lunch">לבחירת צהריים</button>
        </div>
      </div>
      <div class="hero-art"><div class="plate">😋</div></div>
    </section>
    <section class="panel" style="margin-top:22px">
      <h3>מי בוחר עכשיו?</h3>
      <p class="panel-subtitle">לחצו על שם הילד לפני בחירת הארוחה.</p>
      <div class="choices">${state.children.map(child => `<button class="choice ${child.id === selectedChildId ? "selected" : ""}" data-select-child="${escapeHtml(child.id)}">${escapeHtml(child.name)}</button>`).join("")}</div>
    </section>
    <section class="meal-grid">
      <article class="meal-card morning">
        <h3>ארוחת עשר</h3>
        <p>בחרו פחמימה, ממרחים, ירקות ופירות. אפשר לסמן כמה שרוצים.</p>
        <button class="primary-button" data-go="morning">מתחילים לבחור</button>
      </article>
      <article class="meal-card lunch">
        <h3>ארוחת צהריים</h3>
        <p>בחרו את המנות שמתחשק לאכול היום והוסיפו בקשה מיוחדת.</p>
        <button class="primary-button" data-go="lunch">לבחירת צהריים</button>
      </article>
    </section>`
}

function choiceGroup(category, meal) {
  const available = (state.inventory[category] || []).filter(item => item.available)
  if (!available.length) return `<div class="empty">כרגע אין אפשרויות זמינות בקטגוריה הזו</div>`
  const selected = draft[meal][category] || []
  return `<div class="choices">${available.map(item => `
    <button class="choice ${selected.includes(item.name) ? "selected" : ""}" data-choice="${escapeHtml(category)}" data-meal="${meal}" data-value="${escapeHtml(item.name)}" aria-pressed="${selected.includes(item.name)}">${escapeHtml(item.name)}</button>
  `).join("")}</div>`
}

function mealView(meal) {
  const isMorning = meal === "morning"
  const child = selectedChild()
  const categories = isMorning ? ["carbs", "spreads", "vegetables", "fruits"] : ["lunch"]
  const count = Object.values(draft[meal]).flat().length
  return `
    <div class="page-heading">
      <div><p class="eyebrow">הבחירה של ${escapeHtml(child.name)}</p><h2>${isMorning ? "ארוחת עשר" : "ארוחת צהריים"}</h2><p>אפשר לבחור כמה דברים. כל לחיצה מוסיפה או מסירה בחירה.</p></div>
      <span class="status-pill">${isMorning ? "לבית הספר" : "אחרי הלימודים"}</span>
    </div>
    ${categories.map(category => `<section class="category"><h3 class="category-title"><span>${labels[category][1]}</span>${labels[category][0]}</h3>${choiceGroup(category, meal)}</section>`).join("")}
    <section class="note-card"><label for="meal-note">משהו שחשוב לדעת?</label><textarea id="meal-note" maxlength="300" placeholder="לדוגמה: בלי עגבנייה בתוך הכריך">${escapeHtml(draft.notes[meal])}</textarea></section>
    <div class="save-bar"><span class="selection-count">נבחרו ${count} אפשרויות</span><button class="primary-button" id="save-meal" data-meal="${meal}" ${count ? "" : "disabled"}>שמירת הבחירה</button></div>`
}

function formatSelection(selection, meal) {
  if (!selection) return `<div class="empty">עדיין לא נשמרה בחירה</div>`
  const categories = meal === "morning" ? ["carbs", "spreads", "vegetables", "fruits"] : ["lunch"]
  return `<div class="selection-summary">
    <strong>${meal === "morning" ? "🥪 ארוחת עשר" : "🍝 ארוחת צהריים"}</strong>
    ${categories.map(key => selection.items[key]?.length ? `<p><b>${labels[key][0]}:</b> ${selection.items[key].map(escapeHtml).join(", ")}</p>` : "").join("")}
    ${selection.note ? `<p><b>הערה:</b> ${escapeHtml(selection.note)}</p>` : ""}
    <p><small>נשמר ${new Date(selection.savedAt).toLocaleString("he-IL")}</small></p>
  </div>`
}

function inventoryGroup(category) {
  return `<div class="inventory-group">
    <div class="inventory-header"><strong>${labels[category][1]} ${labels[category][0]}</strong><small>לחיצה משנה זמינות</small></div>
    <div class="inventory-items">${state.inventory[category].map((item, index) => `
      <span class="inventory-chip ${item.available ? "" : "off"}">
        <button data-delete="${category}" data-index="${index}" aria-label="מחיקת ${escapeHtml(item.name)}">×</button>
        <span data-toggle="${category}" data-index="${index}">${escapeHtml(item.name)}</span>
      </span>`).join("")}</div>
    <form class="add-row" data-add-form="${category}"><input class="text-input" name="item" maxlength="40" placeholder="הוספת אפשרות חדשה"><button>הוספה</button></form>
  </div>`
}

function childSelectionsView(child) {
  const selections = state.selections[child.id] || { morning: null, lunch: null }
  return `<div style="margin-top:18px"><h3>${escapeHtml(child.name)}</h3>${formatSelection(selections.morning, "morning")}${formatSelection(selections.lunch, "lunch")}</div>`
}

function parentView() {
  if (!parentUnlocked) return `<section class="panel" style="max-width:520px;margin:auto;text-align:center"><div style="font-size:54px">🔒</div><h2>אזור ההורה</h2><p class="panel-subtitle">הכניסה מוגנת בקוד ההורה שהוגדר באתר.</p><button class="primary-button" id="unlock-parent">כניסה עם קוד</button></section>`
  const parent = selectedParent()
  return `
    <div class="page-heading"><div><p class="eyebrow">אזור ההורה</p><h2>שלום ${escapeHtml(parent.name)}</h2><p>כאן רואים מה נבחר ומעדכנים מה יש בבית.</p></div><button class="danger-button" id="lock-parent">נעילה</button></div>
    <section class="panel" style="margin-bottom:20px">
      <h3>הורה פעיל: ${escapeHtml(parent.name)}</h3>
      <p class="panel-subtitle">לכל הורה יש קוד אישי משלו.</p>
      <button class="secondary-button" id="switch-parent" type="button">החלפת הורה</button>
    </section>
    <section class="parent-grid">
      <article class="panel"><h3>הבחירות האחרונות</h3><p class="panel-subtitle">הבחירות מוצגות בנפרד לכל ילד.</p>${state.children.map(childSelectionsView).join("")}</article>
      <article class="panel"><h3>מה יש בבית?</h3><p class="panel-subtitle">לחצו על רכיב כדי לסמן שיש או שאין בבית. × מוחק אותו מהרשימה.</p>${Object.keys(labels).map(inventoryGroup).join("")}</article>
    </section>
    <section class="panel" style="max-width:540px;margin-top:20px">
      <h3>ניהול ילדים</h3>
      <p class="panel-subtitle">הוסיפו ילד נוסף או מחקו ילד שאינו משתמש באפליקציה.</p>
      <div class="inventory-items">${state.children.map(child => `<span class="inventory-chip"><button type="button" data-delete-child="${escapeHtml(child.id)}" aria-label="מחיקת ${escapeHtml(child.name)}">×</button><span>${escapeHtml(child.name)}</span></span>`).join("")}</div>
      <form class="add-row" id="add-child-form"><input class="text-input" name="childName" maxlength="30" placeholder="שם הילד" required><button type="submit">הוספה</button></form>
      <p class="error hidden" id="children-error"></p>
    </section>
    <section class="panel" style="max-width:540px;margin-top:20px">
      <h3>ניהול הורים</h3>
      <p class="panel-subtitle">לכל הורה יש שם וקוד אישי. כדי למחוק את ההורה הפעיל, התחברו קודם כהורה אחר.</p>
      <div class="inventory-items">${state.parents.map(item => `<span class="inventory-chip">${item.id === selectedParentId ? `<span>✓</span>` : `<button type="button" data-delete-parent="${escapeHtml(item.id)}" aria-label="מחיקת ${escapeHtml(item.name)}">×</button>`}<span>${escapeHtml(item.name)}</span></span>`).join("")}</div>
      <form id="rename-parent-form" style="margin-top:14px"><label for="rename-parent-name">שינוי השם שלי</label><div class="add-row"><input class="text-input" id="rename-parent-name" name="parentName" maxlength="30" value="${escapeHtml(parent.name)}" required><button type="submit">שינוי שם</button></div></form>
      <form id="add-parent-form" style="margin-top:18px"><label for="new-parent-name">הוספת הורה</label><input class="text-input" id="new-parent-name" name="parentName" maxlength="30" placeholder="שם ההורה החדש" required style="margin-top:8px"><input class="text-input" name="parentPin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" placeholder="קוד אישי חדש" required style="margin-top:10px"><input class="text-input" name="confirmParentPin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" placeholder="הקלדת הקוד שוב" required style="margin-top:10px"><button class="primary-button" type="submit" style="margin-top:12px">הוספת הורה</button></form>
      <p class="error hidden" id="parents-error"></p>
    </section>
    <section class="panel" style="max-width:540px;margin-top:20px">
      <h3>שינוי קוד ההורה</h3>
      <p class="panel-subtitle">שינוי הקוד האישי של ${escapeHtml(parent.name)}. הקוד חייב להכיל 4 עד 8 ספרות.</p>
      <form id="change-pin-form">
        <input class="text-input" name="newPin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" placeholder="קוד חדש" required>
        <input class="text-input" name="confirmPin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" placeholder="הקלדת הקוד שוב" required style="margin-top:10px">
        <p class="error hidden" id="change-pin-error"></p>
        <button class="primary-button" type="submit" style="margin-top:12px">שמירת הקוד החדש</button>
      </form>
    </section>`
}

function render() {
  route = location.hash.replace("#", "") || "home"
  if (!['home', 'morning', 'lunch', 'parent'].includes(route)) route = "home"
  app.innerHTML = route === "home" ? homeView() : route === "parent" ? parentView() : mealView(route)
  backButton.classList.toggle("hidden", route === "home")
  document.querySelectorAll(".bottom-nav button").forEach(button => button.classList.toggle("active", button.dataset.route === route))
  app.focus({ preventScroll: true })
}

function openPinModal() {
  document.querySelector("#modal-root").innerHTML = `<div class="modal-backdrop"><form class="modal" id="pin-form"><h3>כניסת הורה</h3><p class="panel-subtitle">בחרו את שם ההורה והקלידו את הקוד האישי שלו.</p><label for="parent-login-select">שם ההורה</label><select class="text-input" id="parent-login-select" name="parentId" required>${state.parents.map(parent => `<option value="${escapeHtml(parent.id)}" ${parent.id === selectedParentId ? "selected" : ""}>${escapeHtml(parent.name)}</option>`).join("")}</select><label for="parent-login-pin" style="display:block;margin-top:12px">קוד אישי</label><input class="text-input" id="parent-login-pin" name="pin" inputmode="numeric" type="password" autocomplete="current-password" required autofocus><p class="error hidden" id="pin-error">השם או הקוד אינם נכונים</p><div class="button-row"><button class="primary-button">כניסה</button><button class="secondary-button" type="button" id="close-modal">ביטול</button></div></form></div>`
}

async function persistInventory() {
  saveLocal()
  try { state = normalizeState(await api("/inventory", { method: "POST", headers: parentAuthHeaders(), body: JSON.stringify({ inventory: state.inventory }) })) } catch { showToast("נשמר במכשיר הזה בלבד") }
  render()
}

async function persistChildren() {
  saveLocal()
  try {
    state = normalizeState(await api("/children", { method: "POST", headers: parentAuthHeaders(), body: JSON.stringify({ children: state.children }) }))
    saveLocal()
    showToast("רשימת הילדים נשמרה ✓")
  } catch (error) {
    showToast(error.status === 401 ? "יש לצאת ולהיכנס מחדש לאזור ההורה" : "לא ניתן היה לשמור את רשימת הילדים")
  }
  render()
}

async function saveMeal(meal) {
  const child = selectedChild()
  const payload = { childId: child.id, meal, items: draft[meal], note: draft.notes[meal], savedAt: new Date().toISOString() }
  if (!state.selections[child.id]) state.selections[child.id] = { morning: null, lunch: null }
  state.selections[child.id][meal] = payload
  saveLocal()
  try {
    state = await api("/selection", { method: "POST", body: JSON.stringify(payload) })
    showToast("הבחירה נשמרה ונשלחה להורה ✓")
  } catch {
    showToast("הבחירה נשמרה במכשיר הזה ✓")
  }
  if ("Notification" in window && Notification.permission === "granted") new Notification("הבחירה נשמרה", { body: meal === "morning" ? "ארוחת העשר נשמרה" : "ארוחת הצהריים נשמרה", icon: "icons/icon-192.png" })
  draft[meal] = meal === "morning" ? {} : { lunch: [] }
  draft.notes[meal] = ""
  setTimeout(() => navigate("home"), 500)
}

document.addEventListener("click", async event => {
  const go = event.target.closest("[data-go], [data-route]")
  if (go) return navigate(go.dataset.go || go.dataset.route)
  const childButton = event.target.closest("[data-select-child]")
  if (childButton) {
    selectedChildId = childButton.dataset.selectChild
    localStorage.setItem("mealPlannerChildId", selectedChildId)
    draft = { morning: {}, lunch: { lunch: [] }, notes: { morning: "", lunch: "" } }
    showToast(`עכשיו בוחרים עבור ${selectedChild().name}`)
    return render()
  }
  const choice = event.target.closest("[data-choice]")
  if (choice) {
    const { choice: category, meal, value } = choice.dataset
    const values = draft[meal][category] || []
    draft[meal][category] = values.includes(value) ? values.filter(item => item !== value) : [...values, value]
    draft.notes[meal] = document.querySelector("#meal-note")?.value || ""
    return render()
  }
  if (event.target.id === "save-meal") {
    draft.notes[event.target.dataset.meal] = document.querySelector("#meal-note").value.trim()
    return saveMeal(event.target.dataset.meal)
  }
  if (event.target.id === "unlock-parent") return openPinModal()
  if (event.target.id === "switch-parent") {
    parentUnlocked = false
    sessionStorage.removeItem("parentUnlocked")
    sessionStorage.removeItem("parentPin")
    return openPinModal()
  }
  if (event.target.id === "close-modal" || event.target.classList.contains("modal-backdrop")) document.querySelector("#modal-root").innerHTML = ""
  if (event.target.id === "lock-parent") { parentUnlocked = false; sessionStorage.removeItem("parentUnlocked"); sessionStorage.removeItem("parentPin"); render() }
  const toggle = event.target.closest("[data-toggle]")
  if (toggle) { state.inventory[toggle.dataset.toggle][Number(toggle.dataset.index)].available = !state.inventory[toggle.dataset.toggle][Number(toggle.dataset.index)].available; await persistInventory() }
  const remove = event.target.closest("[data-delete]")
  if (remove) { state.inventory[remove.dataset.delete].splice(Number(remove.dataset.index), 1); await persistInventory() }
  const deleteChild = event.target.closest("[data-delete-child]")
  if (deleteChild) {
    if (state.children.length === 1) return showToast("חייב להישאר לפחות ילד אחד")
    const childId = deleteChild.dataset.deleteChild
    state.children = state.children.filter(child => child.id !== childId)
    delete state.selections[childId]
    if (selectedChildId === childId) selectedChildId = state.children[0].id
    localStorage.setItem("mealPlannerChildId", selectedChildId)
    await persistChildren()
  }
  const deleteParent = event.target.closest("[data-delete-parent]")
  if (deleteParent) {
    if (state.parents.length === 1) return showToast("חייב להישאר לפחות הורה אחד")
    const parentId = deleteParent.dataset.deleteParent
    try {
      state = normalizeState(await api("/parents/delete", { method: "POST", headers: parentAuthHeaders(), body: JSON.stringify({ parentId }) }))
      saveLocal()
      showToast("ההורה נמחק ✓")
      render()
    } catch (error) {
      showToast(error.status === 401 ? "יש לצאת ולהיכנס מחדש לאזור ההורה" : error.message)
    }
  }
})

document.addEventListener("submit", async event => {
  event.preventDefault()
  if (event.target.id === "pin-form") {
    const formData = new FormData(event.target)
    const parentId = String(formData.get("parentId") || "")
    const pin = String(formData.get("pin") || "")
    try {
      await api("/verify", { method: "POST", headers: { "x-parent-id": parentId, "x-parent-pin": pin }, body: "{}" })
    } catch (error) {
      if (error.status === 401 || parentId !== state.parents[0].id || pin !== "2468") return document.querySelector("#pin-error").classList.remove("hidden")
    }
    selectedParentId = parentId
    parentUnlocked = true
    sessionStorage.setItem("mealPlannerParentId", parentId)
    sessionStorage.setItem("parentUnlocked", "yes")
    sessionStorage.setItem("parentPin", pin)
    document.querySelector("#modal-root").innerHTML = ""
    return render()
  }
  if (event.target.id === "change-pin-form") {
    const formData = new FormData(event.target)
    const newPin = String(formData.get("newPin") || "").trim()
    const confirmPin = String(formData.get("confirmPin") || "").trim()
    const errorElement = document.querySelector("#change-pin-error")
    if (!/^\d{4,8}$/.test(newPin)) {
      errorElement.textContent = "הקוד חייב להכיל 4 עד 8 ספרות"
      return errorElement.classList.remove("hidden")
    }
    if (newPin !== confirmPin) {
      errorElement.textContent = "שני הקודים אינם זהים"
      return errorElement.classList.remove("hidden")
    }
    try {
      await api("/pin", { method: "POST", headers: parentAuthHeaders(), body: JSON.stringify({ newPin }) })
      sessionStorage.setItem("parentPin", newPin)
      event.target.reset()
      showToast("קוד ההורה שונה בהצלחה ✓")
    } catch (error) {
      errorElement.textContent = error.status === 401 ? "יש לצאת ולהיכנס מחדש לאזור ההורה" : error.message
      errorElement.classList.remove("hidden")
    }
    return
  }
  if (event.target.id === "add-child-form") {
    const input = event.target.querySelector('input[name="childName"]')
    const name = input.value.trim()
    const errorElement = document.querySelector("#children-error")
    if (state.children.some(child => child.name.toLowerCase() === name.toLowerCase())) {
      errorElement.textContent = "כבר קיים ילד בשם הזה"
      return errorElement.classList.remove("hidden")
    }
    const id = crypto.randomUUID ? crypto.randomUUID() : `child-${Date.now()}`
    state.children.push({ id, name })
    state.selections[id] = { morning: null, lunch: null }
    selectedChildId = id
    localStorage.setItem("mealPlannerChildId", id)
    input.value = ""
    await persistChildren()
    return
  }
  if (event.target.id === "add-parent-form") {
    const formData = new FormData(event.target)
    const name = String(formData.get("parentName") || "").trim()
    const parentPin = String(formData.get("parentPin") || "").trim()
    const confirmParentPin = String(formData.get("confirmParentPin") || "").trim()
    const errorElement = document.querySelector("#parents-error")
    if (state.parents.some(parent => parent.name.toLowerCase() === name.toLowerCase())) {
      errorElement.textContent = "כבר קיים הורה בשם הזה"
      return errorElement.classList.remove("hidden")
    }
    if (!/^\d{4,8}$/.test(parentPin)) {
      errorElement.textContent = "הקוד חייב להכיל 4 עד 8 ספרות"
      return errorElement.classList.remove("hidden")
    }
    if (parentPin !== confirmParentPin) {
      errorElement.textContent = "שני הקודים אינם זהים"
      return errorElement.classList.remove("hidden")
    }
    try {
      state = normalizeState(await api("/parents/add", { method: "POST", headers: parentAuthHeaders(), body: JSON.stringify({ name, pin: parentPin }) }))
      saveLocal()
      event.target.reset()
      showToast("ההורה והקוד האישי נוספו ✓")
      render()
    } catch (error) {
      errorElement.textContent = error.status === 401 ? "יש לצאת ולהיכנס מחדש לאזור ההורה" : error.message
      errorElement.classList.remove("hidden")
    }
    return
  }
  if (event.target.id === "rename-parent-form") {
    const name = String(new FormData(event.target).get("parentName") || "").trim()
    const errorElement = document.querySelector("#parents-error")
    if (state.parents.some(parent => parent.id !== selectedParentId && parent.name.toLowerCase() === name.toLowerCase())) {
      errorElement.textContent = "כבר קיים הורה בשם הזה"
      return errorElement.classList.remove("hidden")
    }
    try {
      state = normalizeState(await api("/parents/rename", { method: "POST", headers: parentAuthHeaders(), body: JSON.stringify({ parentId: selectedParentId, name }) }))
      saveLocal()
      showToast("שם ההורה שונה ✓")
      render()
    } catch (error) {
      errorElement.textContent = error.status === 401 ? "יש לצאת ולהיכנס מחדש לאזור ההורה" : error.message
      errorElement.classList.remove("hidden")
    }
    return
  }
  const category = event.target.dataset.addForm
  if (category) {
    const input = event.target.querySelector('input[name="item"]')
    const name = input.value.trim()
    if (name && !state.inventory[category].some(item => item.name === name)) state.inventory[category].push({ name, available: true })
    await persistInventory()
  }
})

document.addEventListener("input", event => {
  if (event.target.id === "meal-note" && (route === "morning" || route === "lunch")) draft.notes[route] = event.target.value
})

window.addEventListener("hashchange", render)
backButton.addEventListener("click", () => history.length > 1 ? history.back() : navigate("home"))
window.addEventListener("beforeinstallprompt", event => { event.preventDefault(); deferredInstallPrompt = event; installButton.classList.remove("hidden") })
installButton.addEventListener("click", async () => { if (!deferredInstallPrompt) return; deferredInstallPrompt.prompt(); await deferredInstallPrompt.userChoice; deferredInstallPrompt = null; installButton.classList.add("hidden") })
window.addEventListener("appinstalled", () => showToast("האפליקציה הותקנה בהצלחה"))

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js")
loadState()
setInterval(() => { if (route === "parent" && parentUnlocked) loadState() }, 15000)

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
  inventory: Object.fromEntries(
    Object.entries(defaults).map(([key, items]) => [
      key,
      items.map(name => ({ name, available: true }))
    ])
  ),
  selections: {
    morning: null,
    lunch: null
  }
})

let state = initialState()
let route = location.hash.replace("#", "") || "home"
let parentUnlocked = sessionStorage.getItem("parentUnlocked") === "yes"

let draft = {
  morning: {},
  lunch: { lunch: [] },
  notes: {
    morning: "",
    lunch: ""
  }
}

let deferredInstallPrompt = null

const app = document.querySelector("#app")
const toast = document.querySelector("#toast")
const backButton = document.querySelector("#back-button")
const installButton = document.querySelector("#install-button")

function escapeHtml(value = "") {
  return String(value).replace(
    /[&<>'"]/g,
    char =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&#39;",
        '"': "&quot;"
      })[char]
  )
}

function showToast(message) {
  toast.textContent = message
  toast.classList.add("show")

  clearTimeout(showToast.timer)

  showToast.timer = setTimeout(() => {
    toast.classList.remove("show")
  }, 2800)
}

async function api(path = "", options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(options.headers || {})
    }
  })

  if (!response.ok) {
    const responseBody = await response.json().catch(() => ({}))
    const error = new Error(responseBody.error || "שגיאת תקשורת")
    error.status = response.status
    throw error
  }

  return response.json()
}

async function loadState() {
  try {
    state = await api()
    localStorage.setItem("mealPlannerState", JSON.stringify(state))
  } catch {
    state =
      JSON.parse(localStorage.getItem("mealPlannerState") || "null") ||
      initialState()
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
          <button class="primary-button" data-go="morning">
            לבחירת ארוחת עשר
          </button>

          <button class="secondary-button" data-go="lunch">
            לבחירת צהריים
          </button>
        </div>
      </div>

      <div class="hero-art">
        <div class="plate">😋</div>
      </div>
    </section>

    <section class="meal-grid">
      <article class="meal-card morning">
        <h3>ארוחת עשר</h3>
        <p>בחרו פחמימה, ממרחים, ירקות ופירות. אפשר לסמן כמה שרוצים.</p>

        <button class="primary-button" data-go="morning">
          מתחילים לבחור
        </button>
      </article>

      <article class="meal-card lunch">
        <h3>ארוחת צהריים</h3>
        <p>בחרו את המנות שמתחשק לאכול היום והוסיפו בקשה מיוחדת.</p>

        <button class="primary-button" data-go="lunch">
          לבחירת צהריים
        </button>
      </article>
    </section>
  `
}

function choiceGroup(category, meal) {
  const available = (state.inventory[category] || []).filter(
    item => item.available
  )

  if (!available.length) {
    return `
      <div class="empty">
        כרגע אין אפשרויות זמינות בקטגוריה הזו
      </div>
    `
  }

  const selected = draft[meal][category] || []

  return `
    <div class="choices">
      ${available
        .map(
          item => `
            <button
              class="choice ${selected.includes(item.name) ? "selected" : ""}"
              data-choice="${escapeHtml(category)}"
              data-meal="${meal}"
              data-value="${escapeHtml(item.name)}"
              aria-pressed="${selected.includes(item.name)}"
            >
              ${escapeHtml(item.name)}
            </button>
          `
        )
        .join("")}
    </div>
  `
}

function mealView(meal) {
  const isMorning = meal === "morning"

  const categories = isMorning
    ? ["carbs", "spreads", "vegetables", "fruits"]
    : ["lunch"]

  const count = Object.values(draft[meal]).flat().length

  return `
    <div class="page-heading">
      <div>
        <p class="eyebrow">בחירת הילד</p>
        <h2>${isMorning ? "ארוחת עשר" : "ארוחת צהריים"}</h2>
        <p>אפשר לבחור כמה דברים. כל לחיצה מוסיפה או מסירה בחירה.</p>
      </div>

      <span class="status-pill">
        ${isMorning ? "לבית הספר" : "אחרי הלימודים"}
      </span>
    </div>

    ${categories
      .map(
        category => `
          <section class="category">
            <h3 class="category-title">
              <span>${labels[category][1]}</span>
              ${labels[category][0]}
            </h3>

            ${choiceGroup(category, meal)}
          </section>
        `
      )
      .join("")}

    <section class="note-card">
      <label for="meal-note">משהו שחשוב לדעת?</label>

      <textarea
        id="meal-note"
        maxlength="300"
        placeholder="לדוגמה: בלי עגבנייה בתוך הכריך"
      >${escapeHtml(draft.notes[meal])}</textarea>
    </section>

    <div class="save-bar">
      <span class="selection-count">
        נבחרו ${count} אפשרויות
      </span>

      <button
        class="primary-button"
        id="save-meal"
        data-meal="${meal}"
        ${count ? "" : "disabled"}
      >
        שמירת הבחירה
      </button>
    </div>
  `
}

function formatSelection(selection, meal) {
  if (!selection) {
    return `
      <div class="empty">
        עדיין לא נשמרה בחירה
      </div>
    `
  }

  const categories =
    meal === "morning"
      ? ["carbs", "spreads", "vegetables", "fruits"]
      : ["lunch"]

  return `
    <div class="selection-summary">
      <strong>
        ${meal === "morning" ? "🥪 ארוחת עשר" : "🍝 ארוחת צהריים"}
      </strong>

      ${categories
        .map(key =>
          selection.items[key]?.length
            ? `
              <p>
                <b>${labels[key][0]}:</b>
                ${selection.items[key].map(escapeHtml).join(", ")}
              </p>
            `
            : ""
        )
        .join("")}

      ${
        selection.note
          ? `
            <p>
              <b>הערה:</b>
              ${escapeHtml(selection.note)}
            </p>
          `
          : ""
      }

      <p>
        <small>
          נשמר ${new Date(selection.savedAt).toLocaleString("he-IL")}
        </small>
      </p>
    </div>
  `
}

function inventoryGroup(category) {
  return `
    <div class="inventory-group">
      <div class="inventory-header">
        <strong>
          ${labels[category][1]} ${labels[category][0]}
        </strong>

        <small>לחיצה משנה זמינות</small>
      </div>

      <div class="inventory-items">
        ${state.inventory[category]
          .map(
            (item, index) => `
              <span class="inventory-chip ${item.available ? "" : "off"}">
                <button
                  type="button"
                  data-delete="${category}"
                  data-index="${index}"
                  aria-label="מחיקת ${escapeHtml(item.name)}"
                >
                  ×
                </button>

                <span
                  data-toggle="${category}"
                  data-index="${index}"
                >
                  ${escapeHtml(item.name)}
                </span>
              </span>
            `
          )
          .join("")}
      </div>

      <form class="add-row" data-add-form="${category}">
        <input
          class="text-input"
          name="item"
          maxlength="40"
          placeholder="הוספת אפשרות חדשה"
          required
        >

        <button type="submit">הוספה</button>
      </form>
    </div>
  `
}

function parentView() {
  if (!parentUnlocked) {
    return `
      <section
        class="panel"
        style="max-width:520px;margin:auto;text-align:center"
      >
        <div style="font-size:54px">🔒</div>
        <h2>אזור ההורה</h2>

        <p class="panel-subtitle">
          הכניסה מוגנת בקוד ההורה שהוגדר באתר.
        </p>

        <button class="primary-button" id="unlock-parent">
          כניסה עם קוד
        </button>
      </section>
    `
  }

  return `
    <div class="page-heading">
      <div>
        <p class="eyebrow">אזור ההורה</p>
        <h2>לוח המשפחה</h2>
        <p>כאן רואים מה נבחר ומעדכנים מה יש בבית.</p>
      </div>

      <button class="danger-button" id="lock-parent">
        נעילה
      </button>
    </div>

    <section class="parent-grid">
      <article class="panel">
        <h3>הבחירות האחרונות</h3>

        <p class="panel-subtitle">
          המסך מתעדכן אוטומטית.
        </p>

        ${formatSelection(state.selections.morning, "morning")}
        ${formatSelection(state.selections.lunch, "lunch")}
      </article>

      <article class="panel">
        <h3>מה יש בבית?</h3>

        <p class="panel-subtitle">
          לחצו על רכיב כדי לסמן שיש או שאין בבית.
          לחיצה על × מוחקת אותו מהרשימה.
        </p>

        ${Object.keys(labels).map(inventoryGroup).join("")}
      </article>
    </section>
  `
}

function render() {
  route = location.hash.replace("#", "") || "home"

  if (!["home", "morning", "lunch", "parent"].includes(route)) {
    route = "home"
  }

  if (route === "home") {
    app.innerHTML = homeView()
  } else if (route === "parent") {
    app.innerHTML = parentView()
  } else {
    app.innerHTML = mealView(route)
  }

  backButton.classList.toggle("hidden", route === "home")

  document
    .querySelectorAll(".bottom-nav button")
    .forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.route === route
      )
    })

  app.focus({ preventScroll: true })
}

function openPinModal() {
  document.querySelector("#modal-root").innerHTML = `
    <div class="modal-backdrop">
      <form class="modal" id="pin-form">
        <h3>קוד הורה</h3>

        <p class="panel-subtitle">
          הקלידו את קוד ההורה.
        </p>

        <input
          class="text-input"
          name="pin"
          inputmode="numeric"
          type="password"
          autocomplete="current-password"
          required
          autofocus
        >

        <p class="error hidden" id="pin-error">
          הקוד אינו נכון
        </p>

        <div class="button-row">
          <button class="primary-button" type="submit">
            כניסה
          </button>

          <button
            class="secondary-button"
            type="button"
            id="close-modal"
          >
            ביטול
          </button>
        </div>
      </form>
    </div>
  `
}

async function persistInventory() {
  saveLocal()

  const pin = sessionStorage.getItem("parentPin") || ""

  try {
    state = await api("/inventory", {
      method: "POST",
      headers: {
        "x-parent-pin": pin
      },
      body: JSON.stringify({
        inventory: state.inventory
      })
    })

    saveLocal()
    showToast("הרשימה נשמרה ✓")
  } catch (error) {
    if (error.status === 401) {
      parentUnlocked = false
      sessionStorage.removeItem("parentUnlocked")
      sessionStorage.removeItem("parentPin")
      showToast("קוד ההורה השתנה. יש להיכנס מחדש")
    } else {
      showToast("לא ניתן היה לשמור בשרת")
    }
  }

  render()
}

async function saveMeal(meal) {
  const payload = {
    meal,
    items: draft[meal],
    note: draft.notes[meal],
    savedAt: new Date().toISOString()
  }

  state.selections[meal] = payload
  saveLocal()

  try {
    state = await api("/selection", {
      method: "POST",
      body: JSON.stringify(payload)
    })

    saveLocal()
    showToast("הבחירה נשמרה ונשלחה להורה ✓")
  } catch {
    showToast("הבחירה נשמרה במכשיר הזה בלבד")
  }

  if (
    "Notification" in window &&
    Notification.permission === "granted"
  ) {
    new Notification("הבחירה נשמרה", {
      body:
        meal === "morning"
          ? "ארוחת העשר נשמרה"
          : "ארוחת הצהריים נשמרה",
      icon: "icons/icon-192.png"
    })
  }

  draft[meal] =
    meal === "morning"
      ? {}
      : { lunch: [] }

  draft.notes[meal] = ""

  setTimeout(() => {
    navigate("home")
  }, 500)
}

document.addEventListener("click", async event => {
  const go = event.target.closest("[data-go], [data-route]")

  if (go) {
    navigate(go.dataset.go || go.dataset.route)
    return
  }

  const choice = event.target.closest("[data-choice]")

  if (choice) {
    const {
      choice: category,
      meal,
      value
    } = choice.dataset

    const values = draft[meal][category] || []

    draft[meal][category] = values.includes(value)
      ? values.filter(item => item !== value)
      : [...values, value]

    draft.notes[meal] =
      document.querySelector("#meal-note")?.value || ""

    render()
    return
  }

  if (event.target.id === "save-meal") {
    draft.notes[event.target.dataset.meal] =
      document.querySelector("#meal-note").value.trim()

    await saveMeal(event.target.dataset.meal)
    return
  }

  if (event.target.id === "unlock-parent") {
    openPinModal()
    return
  }

  if (
    event.target.id === "close-modal" ||
    event.target.classList.contains("modal-backdrop")
  ) {
    document.querySelector("#modal-root").innerHTML = ""
    return
  }

  if (event.target.id === "lock-parent") {
    parentUnlocked = false
    sessionStorage.removeItem("parentUnlocked")
    sessionStorage.removeItem("parentPin")
    render()
    return
  }

  const toggle = event.target.closest("[data-toggle]")

  if (toggle) {
    const category = toggle.dataset.toggle
    const index = Number(toggle.dataset.index)

    state.inventory[category][index].available =
      !state.inventory[category][index].available

    await persistInventory()
    return
  }

  const remove = event.target.closest("[data-delete]")

  if (remove) {
    const category = remove.dataset.delete
    const index = Number(remove.dataset.index)

    state.inventory[category].splice(index, 1)

    await persistInventory()
  }
})

document.addEventListener("submit", async event => {
  event.preventDefault()

  if (event.target.id === "pin-form") {
    const pin = new FormData(event.target).get("pin")

    try {
      await api("/verify", {
        method: "POST",
        headers: {
          "x-parent-pin": pin
        },
        body: "{}"
      })
    } catch (error) {
      document
        .querySelector("#pin-error")
        .classList.remove("hidden")

      return
    }

    parentUnlocked = true
    sessionStorage.setItem("parentUnlocked", "yes")
    sessionStorage.setItem("parentPin", pin)

    document.querySelector("#modal-root").innerHTML = ""
    render()
    return
  }

  const category = event.target.dataset.addForm

  if (category) {
    const input =
      event.target.querySelector('input[name="item"]')

    const name = input.value.trim()

    if (!name) {
      return
    }

    const alreadyExists =
      state.inventory[category].some(
        item => item.name.toLowerCase() === name.toLowerCase()
      )

    if (alreadyExists) {
      showToast("האפשרות הזו כבר קיימת")
      return
    }

    state.inventory[category].push({
      name,
      available: true
    })

    input.value = ""

    await persistInventory()
  }
})

document.addEventListener("input", event => {
  if (
    event.target.id === "meal-note" &&
    (route === "morning" || route === "lunch")
  ) {
    draft.notes[route] = event.target.value
  }
})

window.addEventListener("hashchange", render)

backButton.addEventListener("click", () => {
  if (history.length > 1) {
    history.back()
  } else {
    navigate("home")
  }
})

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault()
  deferredInstallPrompt = event
  installButton.classList.remove("hidden")
})

installButton.addEventListener("click", async () => {
  if (!deferredInstallPrompt) {
    return
  }

  deferredInstallPrompt.prompt()
  await deferredInstallPrompt.userChoice

  deferredInstallPrompt = null
  installButton.classList.add("hidden")
})

window.addEventListener("appinstalled", () => {
  showToast("האפליקציה הותקנה בהצלחה")
})

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js")
}

loadState()

setInterval(() => {
  if (route === "parent" && parentUnlocked) {
    loadState()
  }
}, 15000)

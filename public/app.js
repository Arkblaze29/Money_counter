// Money Counter front end. Plain DOM + fetch; all amounts are integer cents.

const BAND_COLOURS = {
  100000: "var(--n1000)",
  10000: "var(--n100)",
  5000: "var(--n50)",
  1000: "var(--n10)",
  500: "var(--n5)",
  200: "var(--n2)",
  100: "var(--brass)",
  50: "var(--silver)",
  20: "var(--silver)",
  10: "var(--silver)",
};

const LAST_USER_KEY = "money-counter:last-user";

const state = {
  denominations: [],
  users: [],
  userId: null,
  sessions: [],
  // "idle" | "loading" | "error" for the selected user's saved counts.
  sessionsStatus: "idle",
  editingId: null,
  saving: false,
  deletingUser: false,
  // True when the sheet holds a count that couldn't be saved (its user or
  // saved count was deleted elsewhere): switching users then keeps it.
  // Any fillForm() call (save, Clear, Edit) turns it off again.
  keepSheet: false,
};

const $ = (id) => document.getElementById(id);

// Same rules as formatSGD in src/money.js.
function formatSGD(cents) {
  const dollars = Math.floor(cents / 100).toLocaleString("en-US");
  return `$${dollars}.${String(cents % 100).padStart(2, "0")}`;
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function setStatus(message, isError = false) {
  const el = $("status");
  el.textContent = message;
  el.classList.toggle("is-error", isError);
}

// ---------- denomination grid ----------

function buildGrid() {
  const body = $("grid-body");
  body.replaceChildren();
  let previousKind = null;
  for (const d of state.denominations) {
    const row = document.createElement("tr");
    if (previousKind && d.kind !== previousKind) row.classList.add("group-start");
    previousKind = d.kind;

    const inputId = `count-${d.cents}`;

    const nameCell = document.createElement("td");
    const label = document.createElement("label");
    label.className = "denom";
    label.htmlFor = inputId;
    const swatch = document.createElement("span");
    swatch.className = `swatch ${d.kind}`;
    swatch.style.setProperty("--band", BAND_COLOURS[d.cents]);
    swatch.setAttribute("aria-hidden", "true");
    // "note"/"coin" is its own span so small screens can hide it visually.
    // Both sit in one inline span so the space between them survives flex.
    const name = document.createElement("span");
    const kind = document.createElement("span");
    kind.className = "denom-kind";
    kind.textContent = d.kind === "note" ? " note" : " coin";
    name.append(d.label, kind);
    label.append(swatch, name);
    nameCell.append(label);

    const inputCell = document.createElement("td");
    const input = document.createElement("input");
    input.id = inputId;
    input.className = "count-input";
    input.type = "number";
    input.min = "0";
    input.step = "1";
    input.inputMode = "numeric";
    input.placeholder = "0";
    input.dataset.cents = d.cents;
    inputCell.append(input);

    const totalCell = document.createElement("td");
    totalCell.className = "num line-total";
    totalCell.id = `line-${d.cents}`;
    totalCell.textContent = formatSGD(0);

    row.append(nameCell, inputCell, totalCell);
    body.append(row);
  }
}

function countInputs() {
  return [...document.querySelectorAll(".count-input")];
}

// Reads every input. Returns { counts, valid }.
function readCounts() {
  const counts = {};
  let valid = true;
  for (const input of countInputs()) {
    const raw = input.value.trim();
    const n = raw === "" ? 0 : Number(raw);
    const ok = Number.isInteger(n) && n >= 0 && n <= 10_000_000 && !input.validity.badInput;
    input.setAttribute("aria-invalid", ok ? "false" : "true");
    if (!ok) valid = false;
    counts[input.dataset.cents] = ok ? n : 0;
  }
  return { counts, valid };
}

function recalc() {
  const { counts, valid } = readCounts();
  let notes = 0;
  let coins = 0;
  for (const d of state.denominations) {
    const line = d.cents * counts[d.cents];
    const cell = $(`line-${d.cents}`);
    cell.textContent = formatSGD(line);
    cell.classList.toggle("has-value", line > 0);
    if (d.kind === "note") notes += line;
    else coins += line;
  }
  $("notes-total").textContent = formatSGD(notes);
  $("coins-total").textContent = formatSGD(coins);
  $("grand-total").textContent = formatSGD(notes + coins);
  updateSaveButton();
  // Input problems get their own line, so they never overwrite (or clear)
  // a load, save or delete message in the status line.
  // Only touch it when it changes: rewriting a role="alert" element on every
  // keystroke can make screen readers announce it again each time.
  const inputError = $("input-error");
  const errorText = valid ? "" : "Counts must be whole numbers, 0 or more.";
  if (inputError.textContent !== errorText) {
    inputError.textContent = errorText;
    inputError.hidden = valid;
  }
  return { counts, valid };
}

function fillForm(counts = {}, label = "") {
  state.keepSheet = false;
  for (const input of countInputs()) {
    const n = counts[input.dataset.cents] || 0;
    input.value = n ? String(n) : "";
  }
  $("label-input").value = label;
  recalc();
}

function setEditing(session) {
  state.editingId = session ? session.id : null;
  $("sheet-title").textContent = session ? "Edit count" : "New count";
  $("editing-note").hidden = !session;
  $("save-btn").textContent = session ? "Update count" : "Save count";
  renderHistory();
}

function defaultLabel() {
  const now = new Date();
  return "Count " + now.toLocaleString("en-SG", { dateStyle: "medium", timeStyle: "short" });
}

function updateSaveButton() {
  const invalid = document.querySelector('.count-input[aria-invalid="true"]');
  $("save-btn").disabled = Boolean(invalid) || !state.userId || state.saving;
}

async function saveCount(event) {
  event.preventDefault();
  if (state.saving) return; // a double click must not save twice
  const { counts, valid } = recalc();
  if (!valid || !state.userId) return;
  const typedLabel = $("label-input").value;
  const label = typedLabel.trim() || defaultLabel();
  // The user controls are locked while saving (see renderUsers), so the
  // selected user can't change under the save or its recovery.
  state.saving = true;
  updateSaveButton();
  renderUsers();
  try {
    try {
      if (state.editingId) {
        await api("PUT", `/api/sessions/${state.editingId}`, { label, counts });
        setStatus(`Updated "${label}".`);
      } else {
        await api("POST", `/api/users/${state.userId}/sessions`, { label, counts });
        setStatus(`Saved "${label}".`);
      }
    } catch (err) {
      if (err.status === 404) await keepUnsavedCount(counts, typedLabel);
      else setStatus(err.message, true);
      return;
    }
    setEditing(null);
    fillForm();
    // The count is saved now: a failed list reload must not look like a
    // failed save (which could lead to saving it twice).
    await reloadSessionsAfterChange();
  } finally {
    state.saving = false;
    updateSaveButton();
    renderUsers();
  }
}

// A save got "not found": the user, or the saved count being edited, was
// deleted elsewhere. Keep what was typed as a new, unsaved count that
// survives switching users, then refresh the user list.
async function keepUnsavedCount(counts, typedLabel) {
  const userId = state.userId;
  const wasEditing = Boolean(state.editingId);
  setEditing(null);
  state.keepSheet = true;
  const recovered = await recoverFromMissingUser({
    message: null,
    // An edit can 404 because only the count was deleted: stay on the
    // same user if they still exist.
    preferId: wasEditing ? userId : null,
    failurePrefix: "Your count is still here, but",
  });
  fillForm(counts, typedLabel);
  state.keepSheet = true;
  if (!recovered) return;
  if (state.userId && state.userId === userId) {
    showRecoveryMessage(
      "That saved count was deleted elsewhere. Your changes are still here: choose Save count to save them as a new count.",
    );
  } else if (state.userId) {
    showRecoveryMessage(
      "That user no longer exists. Your count is still here: choose a user and save it.",
    );
  } else {
    showRecoveryMessage(
      "That user no longer exists. Your count is still here: add a user, then save it.",
    );
  }
}

// ---------- users ----------

function renderUsers() {
  const select = $("user-select");
  select.replaceChildren();
  if (state.users.length === 0) {
    const opt = document.createElement("option");
    opt.textContent = "No users yet";
    opt.value = "";
    select.append(opt);
  }
  for (const user of state.users) {
    const opt = document.createElement("option");
    opt.value = user.id;
    opt.textContent = user.name;
    select.append(opt);
  }
  select.value = state.userId || "";
  // Locked while a user is being deleted or a count saved, so the selected
  // user can't change underneath either.
  const locked = state.deletingUser || state.saving;
  select.disabled = state.users.length === 0 || locked;
  $("delete-user-btn").disabled = !state.userId || locked;
  $("new-user-btn").disabled = locked;
}

// options.recovering is passed on to selectUser (see there).
async function loadUsers(preferId, options) {
  state.users = await api("GET", "/api/users");
  const wanted = preferId || localStorage.getItem(LAST_USER_KEY);
  const found = state.users.find((u) => u.id === wanted);
  await selectUser(found ? found.id : state.users[0]?.id || null, options);
}

// recovering: true when called from recoverFromMissingUser, so a second
// "not found" shows an error instead of starting another reload.
async function selectUser(id, { recovering = false } = {}) {
  state.userId = id;
  // Clear the old user's list now, so it is never shown (or edited,
  // deleted or counted) under the new user while their list loads.
  state.sessions = [];
  state.sessionsStatus = id ? "loading" : "idle";
  if (id) localStorage.setItem(LAST_USER_KEY, id);
  setEditing(null);
  if (!state.keepSheet) fillForm();
  setStatus("");
  renderUsers();
  try {
    await loadSessions();
  } catch (err) {
    if (id !== state.userId) return;
    if (err.status === 404 && !recovering) {
      await recoverFromMissingUser();
      return;
    }
    state.sessionsStatus = "error";
    renderHistory();
    setStatus(`Could not load saved counts: ${err.message}`, true);
  }
}

// Called when the server says the selected user doesn't exist (deleted
// in another tab, say): refresh the user list and pick someone who still
// exists, instead of showing a bare "user not found".
// preferId keeps that user selected if they still exist. Pass message: null
// to show your own message afterwards. Returns false if the reload failed
// (an error is shown then).
async function recoverFromMissingUser({
  message = "That user no longer exists, so the user list was refreshed.",
  preferId = null,
  failurePrefix = "That user no longer exists, and",
} = {}) {
  if (!preferId) localStorage.removeItem(LAST_USER_KEY);
  try {
    await loadUsers(preferId, { recovering: true });
  } catch (err) {
    state.sessionsStatus = "error";
    renderHistory();
    setStatus(`${failurePrefix} the user list could not be reloaded: ${err.message}`, true);
    return false;
  }
  if (message) showRecoveryMessage(message);
  return true;
}

// Shows a recovery message without hiding an error from loading the newly
// picked user's saved counts: both stay in the status line.
function showRecoveryMessage(message) {
  const loadError = state.sessionsStatus === "error" ? $("status").textContent : "";
  setStatus(loadError ? `${message} ${loadError}` : message, true);
}

function openNewUserDialog() {
  $("new-user-name").value = "";
  $("new-user-error").textContent = "";
  $("new-user-dialog").showModal();
  $("new-user-name").focus();
}

async function createUser(event) {
  event.preventDefault();
  const name = $("new-user-name").value.trim();
  if (!name) {
    $("new-user-error").textContent = "Enter a name.";
    return;
  }
  let user;
  try {
    user = await api("POST", "/api/users", { name });
  } catch (err) {
    // The dialog is still open, so the error shows next to the name.
    $("new-user-error").textContent = err.message;
    return;
  }
  $("new-user-dialog").close();
  try {
    await loadUsers(user.id);
  } catch (err) {
    // The dialog is closed now; report on the page instead.
    setStatus(`Added ${user.name}, but the user list could not be reloaded: ${err.message}`, true);
  }
}

// In-page replacement for window.confirm(), which some embedded browsers
// block. Resolves true only if the destructive button was pressed;
// Cancel, Escape and closing the dialog all resolve false.
// It answers from the button press (submit) or Escape (cancel) directly:
// the dialog's "close" event arrives with the next rendered frame, which
// a page that isn't being drawn (e.g. a hidden preview pane) may never get.
function confirmAction({ title, message, confirmLabel }) {
  const dialog = $("confirm-dialog");
  const form = dialog.querySelector("form");
  $("confirm-title").textContent = title;
  $("confirm-message").textContent = message;
  $("confirm-ok").textContent = confirmLabel;
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    const finish = (answer) => {
      form.removeEventListener("submit", onSubmit);
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("close", onClose);
      if (dialog.open) dialog.close();
      resolve(answer);
    };
    const onSubmit = (event) => {
      event.preventDefault();
      finish(event.submitter?.value === "confirm");
    };
    const onCancel = (event) => {
      event.preventDefault();
      finish(false);
    };
    // Fallback for any other way the dialog gets closed.
    const onClose = () => finish(dialog.returnValue === "confirm");
    form.addEventListener("submit", onSubmit);
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("close", onClose);
  });
}

// Only one delete at a time: the saved-count check below is async, so a
// second click could otherwise start another delete before the dialog opens.
// The user dropdown is locked too, so the user being deleted can't change
// under the dialog.
async function deleteUser() {
  if (state.deletingUser) return;
  const user = state.users.find((u) => u.id === state.userId);
  if (!user) return;
  state.deletingUser = true;
  renderUsers();
  try {
    await confirmAndDeleteUser(user);
  } finally {
    state.deletingUser = false;
    renderUsers();
  }
}

async function confirmAndDeleteUser(user) {
  // Ask the server rather than trusting the on-screen list, which may
  // still be loading or out of date.
  let count;
  try {
    count = (await api("GET", `/api/users/${user.id}/sessions`)).length;
  } catch (err) {
    if (err.status === 404) await recoverFromMissingUser();
    else setStatus(`Could not check ${user.name}'s saved counts: ${err.message}`, true);
    return;
  }
  const ok = await confirmAction({
    title: `Delete ${user.name}?`,
    message:
      count === 0
        ? "This user has no saved counts. This can't be undone."
        : `This also deletes their ${count} saved ${count === 1 ? "count" : "counts"}. This can't be undone.`,
    confirmLabel: "Delete user",
  });
  if (!ok) return;
  try {
    await api("DELETE", `/api/users/${user.id}`);
    localStorage.removeItem(LAST_USER_KEY);
    await loadUsers();
  } catch (err) {
    if (err.status === 404) await recoverFromMissingUser();
    else setStatus(err.message, true);
  }
}

// ---------- history ----------

async function loadSessions() {
  const userId = state.userId;
  const sessions = userId ? await api("GET", `/api/users/${userId}/sessions`) : [];
  // The user may have switched profiles while this request was in flight;
  // a late answer for the old user must not replace the new user's list.
  if (userId !== state.userId) return;
  state.sessions = sessions;
  state.sessionsStatus = "idle";
  renderHistory();
}

function displayLabel(session) {
  return session.label || "Untitled count";
}

function renderHistory() {
  const list = $("history-list");
  const empty = $("history-empty");
  const exportLink = $("export-link");
  list.replaceChildren();

  if (!state.userId) {
    empty.textContent = "Add a user to start saving counts. Each user keeps their own history.";
  } else if (state.sessionsStatus === "loading") {
    empty.textContent = "Loading saved counts…";
  } else if (state.sessionsStatus === "error") {
    empty.textContent =
      "Saved counts could not be loaded. Check that the server is running, then reload the page.";
  } else if (state.sessions.length === 0) {
    empty.textContent = "No saved counts yet. Fill in the sheet and choose Save count.";
  }
  empty.hidden = Boolean(state.userId && state.sessions.length);

  const canExport = Boolean(state.userId && state.sessions.length);
  // A link with no href can't be focused or followed, so Enter does nothing.
  if (canExport) exportLink.href = `/api/users/${state.userId}/sessions.csv`;
  else exportLink.removeAttribute("href");
  exportLink.setAttribute("aria-disabled", String(!canExport));

  for (const session of state.sessions) {
    const item = document.createElement("li");
    item.className = "history-item";
    if (session.id === state.editingId) item.classList.add("is-editing");

    const text = document.createElement("div");
    const label = document.createElement("div");
    label.className = "history-label";
    label.textContent = displayLabel(session);
    const date = document.createElement("div");
    date.className = "history-date";
    date.textContent = new Date(session.createdAt).toLocaleString("en-SG", {
      dateStyle: "medium",
      timeStyle: "short",
    });
    text.append(label, date);

    const total = document.createElement("div");
    total.className = "history-total";
    total.textContent = formatSGD(session.total);

    const actions = document.createElement("div");
    actions.className = "history-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "link-btn";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => {
      fillForm(session.counts, session.label);
      setEditing(session);
      setStatus("");
      $("label-input").focus();
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "link-btn";
    del.textContent = "Delete";
    del.addEventListener("click", () => deleteSession(session));
    actions.append(edit, del);

    item.append(text, total, actions);
    list.append(item);
  }
}

async function deleteSession(session) {
  const ok = await confirmAction({
    title: "Delete saved count?",
    message: `"${displayLabel(session)}" (${formatSGD(session.total)}) will be removed. This can't be undone.`,
    confirmLabel: "Delete count",
  });
  if (!ok) return;
  try {
    await api("DELETE", `/api/sessions/${session.id}`);
  } catch (err) {
    // "Not found" means it was already deleted elsewhere: same result.
    if (err.status !== 404) {
      setStatus(err.message, true);
      return;
    }
  }
  if (state.editingId === session.id) {
    setEditing(null);
    fillForm();
  }
  setStatus(`Deleted "${displayLabel(session)}".`);
  await reloadSessionsAfterChange();
}

// Reloads the list after a save or delete has gone through. If that fails,
// the error is added to the "Saved"/"Deleted" message instead of replacing it.
async function reloadSessionsAfterChange() {
  const userId = state.userId;
  const done = $("status").textContent;
  try {
    await loadSessions();
  } catch (err) {
    if (userId !== state.userId) return;
    if (err.status === 404) {
      await recoverFromMissingUser({
        message: `${done} That user has since been deleted elsewhere, so the user list was refreshed.`,
      });
      return;
    }
    state.sessionsStatus = "error";
    renderHistory();
    setStatus(`${done} The saved counts list could not be reloaded: ${err.message}`, true);
  }
}

// ---------- wiring ----------

function wireEvents() {
  $("count-form").addEventListener("submit", saveCount);
  $("count-form").addEventListener("input", recalc);

  // Enter moves to the next count box, so you can type counts in one go.
  $("grid-body").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !event.target.matches(".count-input")) return;
    event.preventDefault();
    const inputs = countInputs();
    const next = inputs[inputs.indexOf(event.target) + 1];
    if (next) next.focus();
    else $("save-btn").focus();
  });

  $("clear-btn").addEventListener("click", () => {
    fillForm({}, state.editingId ? $("label-input").value : "");
    setStatus("");
  });
  $("cancel-edit-btn").addEventListener("click", () => {
    setEditing(null);
    fillForm();
    setStatus("");
  });

  $("user-select").addEventListener("change", (e) => selectUser(e.target.value));
  $("new-user-btn").addEventListener("click", openNewUserDialog);
  $("delete-user-btn").addEventListener("click", deleteUser);
  $("new-user-form").addEventListener("submit", createUser);
  $("new-user-cancel").addEventListener("click", () => $("new-user-dialog").close());
}

async function init() {
  wireEvents();
  try {
    state.denominations = await api("GET", "/api/denominations");
    buildGrid();
    await loadUsers();
  } catch (err) {
    setStatus(`Could not reach the server: ${err.message}`, true);
  }
}

init();

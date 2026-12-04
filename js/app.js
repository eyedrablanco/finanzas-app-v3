import { accountIsReferenced, createAccount, validateAccount } from "./domain/accounts.js";
import {
  calculateAccountBalance,
  calculateAvailableCredit,
  calculateCategoryTotals,
  calculateCreditDebt,
  calculateFinancialPosition,
  calculatePeriodSummary,
} from "./domain/calculations.js";
import { createId, localDateString } from "./domain/ids.js";
import { createMovement, DEFAULT_CATEGORIES, movementDuplicateKey, validateMovement } from "./domain/movements.js";
import { loadState, saveState, StorageError, STORAGE_KEY } from "./data/storage.js";
import {
  accountCSVRows,
  commitAccountImport,
  commitMovementImport,
  movementCSVRows,
  previewAccountImport,
  previewMovementImport,
} from "./services/import-export.js";

const viewRoot = document.querySelector("#app-view");
const dialogRoot = document.querySelector("#dialog-root");
const toastRoot = document.querySelector("#toast");
const app = {
  state: null,
  storageError: null,
  view: "home",
  movementFilters: { query: "", from: "", to: "", type: "", category: "", account: "" },
  reportMonth: localDateString().slice(0, 7),
  pendingImport: null,
  toastTimer: null,
};

const accountTypeLabels = { cash: "Efectivo", bank: "Banco", credit: "Tarjeta de crédito" };
const movementTypeLabels = { income: "Ingreso", expense: "Gasto", transfer: "Transferencia" };

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function formatMoney(cents, currency = app.state?.settings.currency ?? "CAD") {
  try {
    return new Intl.NumberFormat(app.state?.settings.locale ?? "es-CA", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

function formatDate(date) {
  if (!date) return "";
  return new Intl.DateTimeFormat(app.state?.settings.locale ?? "es-CA", {
    day: "numeric", month: "short", year: "numeric",
  }).format(new Date(`${date}T12:00:00`));
}

function formatMonth(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat(app.state?.settings.locale ?? "es-CA", {
    month: "long", year: "numeric",
  }).format(new Date(year, month - 1, 1));
}

function monthRange(monthKey) {
  const [year, month] = monthKey.split("-").map(Number);
  const from = `${monthKey}-01`;
  const end = new Date(year, month, 0).getDate();
  return { from, to: `${monthKey}-${String(end).padStart(2, "0")}` };
}

function accountById(id) {
  return app.state.accounts.find((account) => account.id === id);
}

function activeAccounts() {
  return app.state.accounts.filter((account) => account.active);
}

function downloadFile(filename, content, type = "text/csv;charset=utf-8") {
  const blob = new Blob(["\ufeff", content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function showToast(message, isError = false) {
  toastRoot.textContent = message;
  toastRoot.classList.toggle("error-toast", isError);
  toastRoot.classList.add("visible");
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => toastRoot.classList.remove("visible"), 3600);
}

function persist(nextState, message = "Cambios guardados.") {
  try {
    saveState(nextState);
    app.state = nextState;
    app.storageError = null;
    applyTheme();
    render();
    if (message) showToast(message);
    return true;
  } catch (error) {
    showToast(error.message || "No se pudieron guardar los cambios.", true);
    return false;
  }
}

function applyTheme() {
  const theme = app.state?.settings.theme;
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

function setView(view) {
  if (!["home", "movements", "reports", "settings"].includes(view)) return;
  app.view = view;
  document.querySelectorAll("[data-view]").forEach((button) => {
    const active = button.dataset.view === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  render();
  document.querySelector("#main-content").focus({ preventScroll: true });
}

function movementOptions(type, selectedId) {
  const accounts = app.state.accounts.filter((account) => account.active || account.id === selectedId);
  return accounts.map((account) => `<option value="${escapeHTML(account.id)}" ${account.id === selectedId ? "selected" : ""}>${escapeHTML(account.name)}${account.active ? "" : " (inactiva)"}</option>`).join("");
}

function movementIcon(type) {
  return ({ income: "↙", expense: "↗", transfer: "⇄" })[type] ?? "•";
}

function movementRow(movement, { actions = false } = {}) {
  const source = accountById(movement.sourceAccountId);
  const destination = accountById(movement.destinationAccountId);
  const accountText = movement.type === "income"
    ? `A ${destination?.name ?? "cuenta eliminada"}`
    : movement.type === "expense"
      ? `Desde ${source?.name ?? "cuenta eliminada"}`
      : `${source?.name ?? "cuenta eliminada"} → ${destination?.name ?? "cuenta eliminada"}`;
  const sign = movement.type === "income" ? "+" : movement.type === "expense" ? "−" : "";
  const amountClass = movement.type === "income" ? "positive" : movement.type === "expense" ? "negative" : "";
  return `<div class="movement-row">
    <span class="movement-icon ${movement.type}" aria-hidden="true">${movementIcon(movement.type)}</span>
    <div class="movement-description">
      <strong>${escapeHTML(movement.description)}</strong>
      <small>${escapeHTML(accountText)} · ${escapeHTML(movement.category)} · ${escapeHTML(formatDate(movement.date))}</small>
    </div>
    <div class="movement-meta">
      <span class="movement-amount ${amountClass}">${sign}${escapeHTML(formatMoney(movement.amountCents))}</span>
      ${actions ? `<span class="movement-actions">
        <button class="button button-quiet button-small" type="button" data-action="edit-movement" data-id="${escapeHTML(movement.id)}" aria-label="Editar ${escapeHTML(movement.description)}">Editar</button>
        <button class="button button-quiet button-small button-danger" type="button" data-action="delete-movement" data-id="${escapeHTML(movement.id)}" aria-label="Eliminar ${escapeHTML(movement.description)}">×</button>
      </span>` : ""}
    </div>
  </div>`;
}

function emptyState(title, description, buttonLabel = "Añadir movimiento", action = "new-movement") {
  return `<div class="empty-state">
    <span class="empty-state-icon" aria-hidden="true">⌁</span>
    <h3>${escapeHTML(title)}</h3>
    <p>${escapeHTML(description)}</p>
    <button class="button button-primary button-small" type="button" data-action="${action}">${escapeHTML(buttonLabel)}</button>
  </div>`;
}

function renderDashboard() {
  const today = localDateString();
  const { from, to } = monthRange(today.slice(0, 7));
  const summary = calculatePeriodSummary(app.state.movements, from, to);
  const cashAccounts = app.state.accounts.filter((account) => account.type === "cash");
  const bankAccounts = app.state.accounts.filter((account) => account.type === "bank");
  const cash = cashAccounts.reduce((total, account) => total + calculateAccountBalance(account.id, app.state.movements), 0);
  const bank = bankAccounts.reduce((total, account) => total + calculateAccountBalance(account.id, app.state.movements), 0);
  const position = calculateFinancialPosition(app.state.accounts, app.state.movements);
  const credits = app.state.accounts.filter((account) => account.type === "credit");
  const recent = [...app.state.movements].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  const money = (accounts) => accounts.map((account) => {
    const balance = calculateAccountBalance(account.id, app.state.movements);
    return `<div class="account-row">
      <div class="account-name"><span class="account-icon" aria-hidden="true">${account.type === "cash" ? "▣" : "▤"}</span><span><strong>${escapeHTML(account.name)}</strong><small>${escapeHTML(accountTypeLabels[account.type])}${account.active ? "" : " · Inactiva"}</small></span></div>
      <span class="account-amount ${balance < 0 ? "negative" : ""}">${escapeHTML(formatMoney(balance))}</span>
    </div>`;
  }).join("");
  const creditRows = credits.length ? credits.map((account) => {
    const debt = calculateCreditDebt(account.id, app.state.movements);
    const availableCredit = calculateAvailableCredit(account, app.state.movements);
    const fraction = account.creditLimitCents > 0 ? Math.min(100, Math.max(0, debt / account.creditLimitCents * 100)) : 0;
    const isHigh = account.creditLimitCents > 0 && availableCredit <= account.creditLimitCents * .1;
    return `<div class="account-row credit-account-row">
      <div class="account-name"><span class="account-icon credit-card-icon" aria-hidden="true"></span><span><strong>${escapeHTML(account.name)}</strong><small>${account.creditLimitCents === null ? "Límite sin configurar" : `Disponible ${escapeHTML(formatMoney(availableCredit))}`}${account.active ? "" : " · Inactiva"}</small></span></div>
      <span class="account-amount ${debt > 0 ? "negative" : debt < 0 ? "positive" : ""}">${debt < 0 ? "A favor " : "Deuda "}${escapeHTML(formatMoney(Math.abs(debt)))}${account.creditLimitCents !== null ? `<small>Límite ${escapeHTML(formatMoney(account.creditLimitCents))}</small>` : ""}</span>
      ${account.creditLimitCents !== null ? `<span class="sr-only">${Math.round(fraction)}% utilizado${isHigh ? ", crédito disponible bajo" : ""}</span>` : ""}
    </div>`;
  }).join("") : `<div class="empty-inline">Aún no hay tarjetas configuradas. Añádelas en Configuración.</div>`;

  return `<section class="page-intro">
    <div class="eyebrow">${escapeHTML(new Intl.DateTimeFormat(app.state.settings.locale, { weekday: "long", day: "numeric", month: "long" }).format(new Date(`${today}T12:00:00`)))}</div>
    <h1>Tu dinero, en perspectiva</h1>
    <p>Un resumen claro de tus cuentas y movimientos.</p>
  </section>
  <section class="summary-grid" aria-label="Balance real y dinero disponible">
    <article class="summary-card primary-card"><div class="summary-label">Balance real <span class="summary-icon" aria-hidden="true">◉</span></div><div class="summary-value">${escapeHTML(formatMoney(position.realBalanceCents))}</div><div class="summary-change">Efectivo + banco − deuda de tarjetas${position.creditInFavorCents ? ` · Incluye ${escapeHTML(formatMoney(position.creditInFavorCents))} a favor` : ""}</div></article>
    <article class="summary-card"><div class="summary-label">Efectivo <span class="summary-icon" aria-hidden="true">▣</span></div><div class="summary-value ${cash < 0 ? "negative" : ""}">${escapeHTML(formatMoney(cash))}</div><div class="summary-change">${cashAccounts.length} cuenta${cashAccounts.length === 1 ? "" : "s"}</div></article>
    <article class="summary-card"><div class="summary-label">Banco <span class="summary-icon" aria-hidden="true">▤</span></div><div class="summary-value ${bank < 0 ? "negative" : ""}">${escapeHTML(formatMoney(bank))}</div><div class="summary-change">${bankAccounts.length} cuenta${bankAccounts.length === 1 ? "" : "s"}</div></article>
    <article class="summary-card"><div class="summary-label">Dinero disponible <span class="summary-icon" aria-hidden="true">▤</span></div><div class="summary-value ${position.availableMoneyCents < 0 ? "negative" : ""}">${escapeHTML(formatMoney(position.availableMoneyCents))}</div><div class="summary-change">Efectivo + banco, sin incluir tarjetas</div></article>
  </section>
  <section class="summary-grid" aria-label="Actividad del mes actual">
    <article class="summary-card"><div class="summary-label">Ingresos del mes <span class="summary-icon positive" aria-hidden="true">↙</span></div><div class="summary-value positive">${escapeHTML(formatMoney(summary.incomeCents))}</div><div class="summary-change">Solo ingresos, sin transferencias</div></article>
    <article class="summary-card"><div class="summary-label">Gastos del mes <span class="summary-icon negative" aria-hidden="true">↗</span></div><div class="summary-value ${summary.expenseCents ? "negative" : ""}">${escapeHTML(formatMoney(summary.expenseCents))}</div><div class="summary-change">Compras y otros gastos</div></article>
    <article class="summary-card"><div class="summary-label">Abonos a favor <span class="summary-icon" aria-hidden="true">＋</span></div><div class="summary-value ${position.creditInFavorCents ? "positive" : ""}">${escapeHTML(formatMoney(position.creditInFavorCents))}</div><div class="summary-change">${position.creditInFavorCents ? "Incluidos en el balance real; no son efectivo" : `${credits.length} tarjeta${credits.length === 1 ? "" : "s"} configurada${credits.length === 1 ? "" : "s"}`}</div></article>
    <article class="summary-card"><div class="summary-label">Balance del mes <span class="summary-icon" aria-hidden="true">↗</span></div><div class="summary-value ${summary.netCents < 0 ? "negative" : "positive"}">${escapeHTML(formatMoney(summary.netCents))}</div><div class="summary-change">${escapeHTML(formatMonth(today.slice(0, 7)))}</div></article>
  </section>
  <section class="content-grid">
    <article class="panel">
      <div class="panel-header"><h2>Tus cuentas</h2><button class="text-button" type="button" data-view="settings">Gestionar <span aria-hidden="true">→</span></button></div>
      <div class="panel-body">
        <div class="account-list">${money(cashAccounts)}${money(bankAccounts)}</div>
        <div class="section-heading"><h2>Tarjetas de crédito</h2></div>
        <div class="account-list">${creditRows}</div>
      </div>
    </article>
    <article class="panel">
      <div class="panel-header"><h2>Últimos movimientos <span class="muted">(${app.state.movements.length})</span></h2><button class="text-button" type="button" data-view="movements">Ver todos <span aria-hidden="true">→</span></button></div>
      <div class="panel-body">${recent.length ? `<div class="movement-list">${recent.map((movement) => movementRow(movement)).join("")}</div>` : emptyState("Empieza con un movimiento", "Registra un ingreso, gasto o transferencia para ver aquí la actividad de tus cuentas.")}</div>
    </article>
  </section>`;
}

function filteredMovements() {
  const filters = app.movementFilters;
  return [...app.state.movements]
    .filter((movement) => {
      const accountMatch = !filters.account
        || movement.sourceAccountId === filters.account || movement.destinationAccountId === filters.account;
      return (!filters.query || movement.description.toLocaleLowerCase().includes(filters.query.toLocaleLowerCase()))
        && (!filters.from || movement.date >= filters.from)
        && (!filters.to || movement.date <= filters.to)
        && (!filters.type || movement.type === filters.type)
        && (!filters.category || movement.category === filters.category)
        && accountMatch;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

function renderMovements() {
  const categories = [...new Set([...DEFAULT_CATEGORIES, ...app.state.movements.map((movement) => movement.category)])].sort();
  const filters = app.movementFilters;
  const movements = filteredMovements();
  return `<section class="page-intro">
    <div class="eyebrow">Libro de operaciones</div><h1>Movimientos</h1>
    <p>Busca, filtra y revisa cómo afecta cada operación a tus cuentas.</p>
  </section>
  <article class="panel">
    <div class="panel-header"><h2>${movements.length} movimiento${movements.length === 1 ? "" : "s"}</h2><button type="button" class="button button-primary button-small" data-action="new-movement">＋ Añadir movimiento</button></div>
    <div class="filter-bar" role="search">
      <div class="field search-field"><label for="filter-query">Buscar</label><input id="filter-query" name="query" type="search" placeholder="Descripción..." value="${escapeHTML(filters.query)}" data-filter="query"></div>
      <div class="field"><label for="filter-from">Desde</label><input id="filter-from" name="from" type="date" value="${escapeHTML(filters.from)}" data-filter="from"></div>
      <div class="field"><label for="filter-to">Hasta</label><input id="filter-to" name="to" type="date" value="${escapeHTML(filters.to)}" data-filter="to"></div>
      <div class="field"><label for="filter-type">Tipo</label><select id="filter-type" data-filter="type"><option value="">Todos</option>${Object.entries(movementTypeLabels).map(([key, label]) => `<option value="${key}" ${filters.type === key ? "selected" : ""}>${label}</option>`).join("")}</select></div>
      <div class="field"><label for="filter-category">Categoría</label><select id="filter-category" data-filter="category"><option value="">Todas</option>${categories.map((category) => `<option value="${escapeHTML(category)}" ${filters.category === category ? "selected" : ""}>${escapeHTML(category)}</option>`).join("")}</select></div>
      <div class="field"><label for="filter-account">Cuenta</label><select id="filter-account" data-filter="account"><option value="">Todas</option>${app.state.accounts.map((account) => `<option value="${escapeHTML(account.id)}" ${filters.account === account.id ? "selected" : ""}>${escapeHTML(account.name)}</option>`).join("")}</select></div>
      <button class="button button-small" type="button" data-action="clear-filters">Limpiar filtros</button>
    </div>
    <div class="panel-body">${movements.length ? `<div class="movement-list">${movements.map((movement) => movementRow(movement, { actions: true })).join("")}</div>` : `<div class="empty-state"><span class="empty-state-icon" aria-hidden="true">⌕</span><h3>${app.state.movements.length ? "No hay resultados" : "Aún no hay movimientos"}</h3><p>${app.state.movements.length ? "Prueba otros filtros o limpia la búsqueda." : "Agrega una operación o importa un archivo CSV para comenzar."}</p>${app.state.movements.length ? `<button class="button button-small" type="button" data-action="clear-filters">Limpiar filtros</button>` : `<button class="button button-primary button-small" type="button" data-action="new-movement">Añadir movimiento</button>`}</div>`}</div>
  </article>`;
}

function renderReports() {
  const { from, to } = monthRange(app.reportMonth);
  const summary = calculatePeriodSummary(app.state.movements, from, to);
  const categoryTotals = calculateCategoryTotals(app.state.movements, from, to);
  const largestCategory = categoryTotals[0]?.amountCents ?? 0;
  const accountTotals = app.state.accounts.map((account) => ({
    account,
    amountCents: app.state.movements
      .filter((movement) => movement.type === "expense" && movement.sourceAccountId === account.id && movement.date >= from && movement.date <= to)
      .reduce((total, movement) => total + movement.amountCents, 0),
  })).filter((item) => item.amountCents > 0).sort((a, b) => b.amountCents - a.amountCents);
  const monthHistory = Array.from({ length: 6 }, (_, index) => {
    const [year, month] = app.reportMonth.split("-").map(Number);
    const date = new Date(year, month - 1 - (5 - index), 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const range = monthRange(key);
    return { key, ...calculatePeriodSummary(app.state.movements, range.from, range.to) };
  });
  const balanceHistory = monthHistory.map((month) => {
    const { to: endDate } = monthRange(month.key);
    const movements = app.state.movements.filter((movement) => movement.date <= endDate);
    const position = calculateFinancialPosition(app.state.accounts, movements);
    return { ...month, ...position };
  });
  const savingsTotals = monthHistory.reduce((total, month) => ({
    incomeCents: total.incomeCents + month.incomeCents,
    expenseCents: total.expenseCents + month.expenseCents,
    netCents: total.netCents + month.netCents,
  }), { incomeCents: 0, expenseCents: 0, netCents: 0 });
  const maxExpense = Math.max(1, ...monthHistory.map((month) => month.expenseCents));
  return `<section class="page-intro">
    <div class="eyebrow">Tus finanzas, con contexto</div><h1>Informes</h1>
    <p>Ingresos y gastos calculados directamente desde tu libro de movimientos.</p>
  </section>
  <article class="panel">
    <div class="panel-header"><div><h2>Resumen mensual</h2></div><label class="sr-only" for="report-month">Mes de informe</label><input id="report-month" class="settings-select" type="month" value="${escapeHTML(app.reportMonth)}"></div>
    <div class="panel-body">
      <section class="summary-grid report-summary-grid" aria-label="Resumen de ${escapeHTML(formatMonth(app.reportMonth))}">
        <article class="summary-card"><div class="summary-label">Ingresos</div><div class="summary-value positive">${escapeHTML(formatMoney(summary.incomeCents))}</div><div class="summary-change">Transferencias excluidas</div></article>
        <article class="summary-card"><div class="summary-label">Gastos</div><div class="summary-value ${summary.expenseCents ? "negative" : ""}">${escapeHTML(formatMoney(summary.expenseCents))}</div><div class="summary-change">Transferencias excluidas</div></article>
        <article class="summary-card"><div class="summary-label">Balance neto</div><div class="summary-value ${summary.netCents < 0 ? "negative" : "positive"}">${escapeHTML(formatMoney(summary.netCents))}</div><div class="summary-change">Ingresos menos gastos</div></article>
        <article class="summary-card"><div class="summary-label">Operaciones</div><div class="summary-value">${app.state.movements.filter((movement) => movement.date >= from && movement.date <= to).length}</div><div class="summary-change">Incluye transferencias</div></article>
      </section>
    </div>
  </article>
  <article class="panel" style="margin-top:16px">
    <div class="panel-header"><h2>Ahorro mensual</h2><span class="tag">Últimos 6 meses · total del período</span></div>
    <div class="panel-body report-table-wrap">
      <table class="report-table report-savings-table">
        <caption class="sr-only">Ingresos, gastos y ahorro neto de cada uno de los últimos seis meses</caption>
        <thead><tr><th scope="col">Mes</th><th scope="col" class="amount-cell">Ingresos</th><th scope="col" class="amount-cell">Gastos</th><th scope="col" class="amount-cell">Ahorro</th></tr></thead>
        <tbody>${monthHistory.map((month) => `<tr>
          <th scope="row">${escapeHTML(formatMonth(month.key))}</th>
          <td class="amount-cell positive">${escapeHTML(formatMoney(month.incomeCents))}</td>
          <td class="amount-cell ${month.expenseCents ? "negative" : ""}">${escapeHTML(formatMoney(month.expenseCents))}</td>
          <td class="amount-cell ${month.netCents < 0 ? "negative" : "positive"}">${escapeHTML(formatMoney(month.netCents))}</td>
        </tr>`).join("")}</tbody>
        <tfoot><tr>
          <th scope="row">Total del período</th>
          <td class="amount-cell positive">${escapeHTML(formatMoney(savingsTotals.incomeCents))}</td>
          <td class="amount-cell ${savingsTotals.expenseCents ? "negative" : ""}">${escapeHTML(formatMoney(savingsTotals.expenseCents))}</td>
          <td class="amount-cell ${savingsTotals.netCents < 0 ? "negative" : "positive"}">${escapeHTML(formatMoney(savingsTotals.netCents))}</td>
        </tr></tfoot>
      </table>
    </div>
  </article>
  <section class="content-grid" style="margin-top:16px">
    <article class="panel"><div class="panel-header"><h2>Gastos por categoría</h2></div><div class="panel-body">
      ${categoryTotals.length ? `<div class="report-bar-list">${categoryTotals.map(({ category, amountCents }) => `<div class="report-bar-row"><span>${escapeHTML(category)}</span><span class="bar-track" aria-label="${Math.round(amountCents / largestCategory * 100)}% del gasto"><span class="bar-fill" style="display:block;width:${Math.max(3, Math.round(amountCents / largestCategory * 100))}%"></span></span><strong>${escapeHTML(formatMoney(amountCents))}</strong></div>`).join("")}</div>` : `<div class="empty-inline">No hay gastos para este mes.</div>`}
    </div></article>
    <article class="panel"><div class="panel-header"><h2>Gastos por cuenta</h2></div><div class="panel-body">
      ${accountTotals.length ? `<div class="account-list">${accountTotals.map(({ account, amountCents }) => `<div class="account-row"><div class="account-name"><span class="account-icon ${account.type === "credit" ? "credit-card-icon" : ""}" aria-hidden="true">${account.type === "credit" ? "" : "▤"}</span><span><strong>${escapeHTML(account.name)}</strong><small>${escapeHTML(accountTypeLabels[account.type])}</small></span></div><span class="account-amount negative">${escapeHTML(formatMoney(amountCents))}</span></div>`).join("")}</div>` : `<div class="empty-inline">No hay gastos por cuenta para este mes.</div>`}
    </div></article>
  </section>
  <article class="panel" style="margin-top:16px"><div class="panel-header"><h2>Evolución de gastos</h2><span class="tag">Últimos 6 meses</span></div><div class="panel-body">
    <div class="report-bar-list">${monthHistory.map((month) => `<div class="report-bar-row"><span>${escapeHTML(formatMonth(month.key))}</span><span class="bar-track" aria-label="${Math.round(month.expenseCents / maxExpense * 100)}% del máximo"><span class="bar-fill" style="display:block;width:${Math.max(month.expenseCents ? 2 : 0, Math.round(month.expenseCents / maxExpense * 100))}%"></span></span><strong>${escapeHTML(formatMoney(month.expenseCents))}</strong></div>`).join("")}</div>
  </div></article>
  <article class="panel" style="margin-top:16px"><div class="panel-header"><h2>Evolución de saldos</h2><span class="tag">Al cierre de cada mes</span></div><div class="panel-body">
    <div class="account-list">${balanceHistory.map((month) => `<div class="account-row balance-history-row">
      <div class="account-name"><span class="account-icon" aria-hidden="true">▥</span><span><strong>${escapeHTML(formatMonth(month.key))}</strong><small>Dinero en efectivo y banco</small></span></div>
      <span class="account-amount ${month.realBalanceCents < 0 ? "negative" : ""}">${escapeHTML(formatMoney(month.realBalanceCents))}</span>
      <small class="balance-history-detail">Balance real · Efectivo y banco ${escapeHTML(formatMoney(month.availableMoneyCents))} · Deuda ${escapeHTML(formatMoney(month.cardDebtCents))}${month.creditInFavorCents ? ` · A favor ${escapeHTML(formatMoney(month.creditInFavorCents))}` : ""}</small>
    </div>`).join("")}</div>
  </div></article>`;
}

function renderAccountCard(account) {
  const isCredit = account.type === "credit";
  const amount = isCredit ? calculateCreditDebt(account.id, app.state.movements) : calculateAccountBalance(account.id, app.state.movements);
  const available = isCredit ? calculateAvailableCredit(account, app.state.movements) : null;
  const percentage = isCredit && account.creditLimitCents > 0 ? Math.min(100, Math.max(0, amount / account.creditLimitCents * 100)) : 0;
  return `<article class="account-setting-row">
    <div class="account-name"><span class="account-icon ${isCredit ? "credit-card-icon" : ""}" aria-hidden="true">${isCredit ? "" : account.type === "cash" ? "▣" : "▤"}</span><span><strong>${escapeHTML(account.name)} ${account.active ? "" : '<span class="tag">Inactiva</span>'}</strong><small>${escapeHTML(accountTypeLabels[account.type])}${account.institution ? ` · ${escapeHTML(account.institution)}` : ""}${account.last4 ? ` · •••• ${escapeHTML(account.last4)}` : ""} · ${isCredit ? `Deuda ${escapeHTML(formatMoney(Math.max(0, amount)))}${amount < 0 ? ` · A favor ${escapeHTML(formatMoney(-amount))}` : ""}${account.creditLimitCents === null ? " · Sin límite" : ` · Disponible ${escapeHTML(formatMoney(available))}`}` : `Saldo ${escapeHTML(formatMoney(amount))}`}</small>${isCredit && account.creditLimitCents > 0 ? `<span class="credit-progress ${percentage >= 90 ? "high" : ""}" aria-label="${Math.round(percentage)}% de crédito utilizado"><span style="width:${percentage}%"></span></span>` : ""}</span></div>
    <div class="account-setting-actions">
      <button type="button" class="button" data-action="edit-account" data-id="${escapeHTML(account.id)}">Editar</button>
      ${account.isBase ? "" : `<button type="button" class="button" data-action="toggle-account" data-id="${escapeHTML(account.id)}">${account.active ? "Desactivar" : "Activar"}</button>${accountIsReferenced(account.id, app.state.movements)
        ? `<button type="button" class="button button-danger" data-action="reassign-account" data-id="${escapeHTML(account.id)}">Reasignar</button>`
        : `<button type="button" class="button button-danger" data-action="delete-account" data-id="${escapeHTML(account.id)}">Eliminar</button>`}`}
    </div>
  </article>`;
}

function renderSettings() {
  return `<section class="page-intro">
    <div class="eyebrow">A tu manera</div><h1>Configuración</h1>
    <p>Administra cuentas, moneda, respaldos y preferencias.</p>
  </section>
  <div class="settings-stack">
    <article class="panel settings-section">
      <div class="section-heading" style="margin-top:0"><div><h2>Cuentas y tarjetas</h2><p>Los saldos se calculan a partir de los movimientos; no se guardan por separado.</p></div><button class="button button-primary button-small" type="button" data-action="new-account">＋ Añadir cuenta</button></div>
      ${app.state.accounts.map(renderAccountCard).join("")}
    </article>
    <article class="panel settings-section">
      <h2>Preferencias</h2><p>La moneda configurada se aplica a importes, informes y exportaciones.</p>
      <div class="setting-line"><div><strong>Moneda</strong><small>CAD es una sugerencia inicial, no una moneda detectada en tu hoja de cálculo.</small></div><label><span class="sr-only">Moneda</span><select id="setting-currency" class="settings-select">${["CAD", "USD", "EUR", "MXN", "CUP", "GBP"].map((currency) => `<option value="${currency}" ${app.state.settings.currency === currency ? "selected" : ""}>${currency}</option>`).join("")}</select></label></div>
      <div class="setting-line"><div><strong>Apariencia</strong><small>Elige un tema o sigue la preferencia del dispositivo.</small></div><label><span class="sr-only">Apariencia</span><select id="setting-theme" class="settings-select"><option value="system" ${app.state.settings.theme === "system" ? "selected" : ""}>Sistema</option><option value="light" ${app.state.settings.theme === "light" ? "selected" : ""}>Claro</option><option value="dark" ${app.state.settings.theme === "dark" ? "selected" : ""}>Oscuro</option></select></label></div>
    </article>
    <article class="panel settings-section">
      <h2>Importar y exportar</h2><p>Guarda una copia en tus archivos. Los datos no se envían a ningún servidor.</p>
      <div class="filter-bar" style="padding:0 0 15px;border:0">
        <button class="button" type="button" data-action="export-movements">Exportar movimientos CSV</button>
        <button class="button" type="button" data-action="export-extended">Exportar CSV extendido</button>
        <button class="button" type="button" data-action="export-accounts">Exportar cuentas CSV</button>
        <button class="button" type="button" data-action="export-backup">Crear respaldo JSON</button>
        <button class="button button-primary button-small" type="button" data-action="import-csv">Importar CSV</button>
      </div>
      <div class="notice warning-notice"><span aria-hidden="true">!</span><span>Este navegador es el único lugar donde vive tu información. Borrar los datos del sitio o cambiar de dispositivo puede hacerte perderla. Conserva respaldos periódicos.</span></div>
    </article>
    <article class="panel settings-section">
      <h2>Sobre la importación</h2><p>La hoja Finanzas.ods no se carga automáticamente: revisa y exporta sus movimientos a CSV antes de importar. Filas como “hasta la fecha” se pueden incluir una sola vez como movimientos de apertura; no se crean saldos inventados ni se duplican si ya están en tu registro.</p>
      <p>Al importar movimientos, las transferencias (incluidos pagos de tarjeta) no se cuentan como ingreso ni gasto. Una compra con tarjeta sí cuenta como gasto y aumenta la deuda.</p>
    </article>
  </div>`;
}

function render() {
  if (app.storageError) {
    viewRoot.innerHTML = `<section class="page-intro"><div class="eyebrow">Recuperación de datos</div><h1>No se pudieron cargar tus datos</h1><p>${escapeHTML(app.storageError.message)}</p></section>
      <article class="panel"><div class="panel-body"><div class="notice warning-notice"><span aria-hidden="true">!</span><span>No se ha eliminado ni sobrescrito el contenido del navegador. Descárgalo antes de intentar recuperarlo.</span></div><div class="form-actions"><button class="button button-primary" type="button" data-action="export-corrupt">Descargar datos locales</button></div></div></article>`;
    return;
  }
  if (!app.state) return;
  const views = { home: renderDashboard, movements: renderMovements, reports: renderReports, settings: renderSettings };
  viewRoot.innerHTML = views[app.view]();
}

function dialog(title, subtitle, content, { wide = false } = {}) {
  dialogRoot.innerHTML = `<div class="dialog-backdrop" data-action="backdrop-close">
    <section class="dialog-card ${wide ? "wide-dialog" : ""}" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <header class="dialog-header"><div><h2 id="dialog-title">${escapeHTML(title)}</h2>${subtitle ? `<p>${escapeHTML(subtitle)}</p>` : ""}</div><button class="dialog-close" type="button" data-action="close-dialog" aria-label="Cerrar">×</button></header>
      <div class="dialog-body">${content}</div>
    </section>
  </div>`;
  dialogRoot.querySelector(".dialog-card").querySelector("input, select, button")?.focus({ preventScroll: true });
}

function closeDialog() {
  dialogRoot.replaceChildren();
  app.pendingImport = null;
}

function amountInputValue(cents) {
  return cents === null || cents === undefined ? "" : `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

function openMovementForm(movement = null) {
  const selectedType = movement?.type ?? "expense";
  const selectedCategory = movement?.category ?? "Otros";
  const categories = [...new Set([...DEFAULT_CATEGORIES, ...app.state.movements.map((item) => item.category), selectedCategory])].sort();
  dialog(movement ? "Editar movimiento" : "Añadir movimiento", "Los saldos se actualizan automáticamente desde el libro.", `
    <form id="movement-form" novalidate>
      <input type="hidden" name="id" value="${escapeHTML(movement?.id ?? "")}">
      <div class="form-grid">
        <div class="field"><label for="movement-date">Fecha</label><input id="movement-date" name="date" type="date" required value="${escapeHTML(movement?.date ?? localDateString())}" aria-describedby="date-error"><span id="date-error" class="form-error"></span></div>
        <div class="field"><label for="movement-type">Tipo</label><select id="movement-type" name="type" required><option value="income" ${selectedType === "income" ? "selected" : ""}>Ingreso</option><option value="expense" ${selectedType === "expense" ? "selected" : ""}>Gasto</option><option value="transfer" ${selectedType === "transfer" ? "selected" : ""}>Transferencia</option></select><span id="type-error" class="form-error"></span></div>
        <div class="field full-width"><label for="movement-description">Descripción</label><input id="movement-description" name="description" maxlength="160" required value="${escapeHTML(movement?.description ?? "")}" placeholder="Ej. Compra de alimentos" aria-describedby="description-error"><span id="description-error" class="form-error"></span></div>
        <div class="field" data-source-field><label for="movement-source">Cuenta origen</label><select id="movement-source" name="sourceAccountId"><option value="">Selecciona cuenta</option>${movementOptions(selectedType === "income" ? "" : selectedType === "transfer" ? "transfer" : "expense", movement?.sourceAccountId)}</select><span id="source-error" class="form-error"></span></div>
        <div class="field hidden" data-destination-field><label for="movement-destination">Cuenta destino</label><select id="movement-destination" name="destinationAccountId"><option value="">Selecciona cuenta</option>${movementOptions("income", movement?.destinationAccountId)}</select><span id="destination-error" class="form-error"></span></div>
        <div class="field"><label for="movement-category">Categoría</label><select id="movement-category" name="category" required>${categories.map((category) => `<option value="${escapeHTML(category)}" ${category === selectedCategory ? "selected" : ""}>${escapeHTML(category)}</option>`).join("")}</select><span id="category-error" class="form-error"></span></div>
        <div class="field"><label for="movement-amount">Importe (${escapeHTML(app.state.settings.currency)})</label><input id="movement-amount" name="amount" type="number" inputmode="decimal" min="0.01" step="0.01" required value="${escapeHTML(amountInputValue(movement?.amountCents))}" placeholder="0.00" aria-describedby="amount-error"><span id="amount-error" class="form-error"></span></div>
      </div>
      <div id="movement-form-error" class="form-error" role="alert"></div>
      <div class="form-actions"><button class="button" type="button" data-action="close-dialog">Cancelar</button><button class="button button-primary" type="submit">Guardar movimiento</button></div>
    </form>`);
  const form = dialogRoot.querySelector("#movement-form");
  updateMovementFields(form);
  form.querySelector("#movement-type").addEventListener("change", () => updateMovementFields(form));
}

function updateMovementFields(form) {
  const type = form.elements.type.value;
  const sourceWrap = form.querySelector("[data-source-field]");
  const destinationWrap = form.querySelector("[data-destination-field]");
  sourceWrap.classList.toggle("hidden", type === "income");
  destinationWrap.classList.toggle("hidden", type === "expense");
  form.elements.sourceAccountId.required = type !== "income";
  form.elements.destinationAccountId.required = type !== "expense";
  if (type === "income") form.elements.sourceAccountId.value = "";
  if (type === "expense") form.elements.destinationAccountId.value = "";
}

function openAccountForm(account = null) {
  const type = account?.type ?? "credit";
  const typeLocked = Boolean(account && (account.isBase || accountIsReferenced(account.id, app.state.movements)));
  dialog(account ? "Editar cuenta" : "Añadir cuenta", "No añadas números de tarjeta completos ni datos de autenticación.", `
    <form id="account-form" novalidate>
      <input type="hidden" name="id" value="${escapeHTML(account?.id ?? "")}">
      <div class="form-grid">
        <div class="field full-width"><label for="account-name">Nombre visible</label><input id="account-name" name="name" maxlength="80" required value="${escapeHTML(account?.name ?? "")}" placeholder="Ej. Tarjeta principal" ${account?.isBase ? "readonly" : ""} aria-describedby="account-name-error"><span id="account-name-error" class="form-error"></span></div>
        <div class="field"><label for="account-type">Tipo de cuenta</label><select id="account-type" name="type" ${typeLocked ? "disabled" : ""}><option value="cash" ${type === "cash" ? "selected" : ""}>Efectivo</option><option value="bank" ${type === "bank" ? "selected" : ""}>Banco</option><option value="credit" ${type === "credit" ? "selected" : ""}>Tarjeta de crédito</option></select>${typeLocked ? `<input type="hidden" name="type" value="${escapeHTML(type)}"><span class="field-hint">No se puede cambiar el tipo de una cuenta base o con movimientos asociados.</span>` : ""}</div>
        <div class="field" data-credit-field><label for="account-limit">Límite de crédito (${escapeHTML(app.state.settings.currency)})</label><input id="account-limit" name="limit" type="number" min="0" step="0.01" value="${account?.creditLimitCents === null || account?.creditLimitCents === undefined ? "" : escapeHTML(amountInputValue(account.creditLimitCents))}" placeholder="No configurado"><span class="field-hint">No se modifica el historial de movimientos.</span><span id="account-limit-error" class="form-error"></span></div>
        <div class="field"><label for="account-institution">Entidad (opcional)</label><input id="account-institution" name="institution" maxlength="80" value="${escapeHTML(account?.institution ?? "")}"></div>
        <div class="field" data-credit-field><label for="account-last4">Últimos cuatro dígitos (opcional)</label><input id="account-last4" name="last4" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" value="${escapeHTML(account?.last4 ?? "")}" aria-describedby="account-last4-error"><span id="account-last4-error" class="form-error"></span></div>
      </div>
      <div id="account-form-error" class="form-error" role="alert"></div>
      <div class="form-actions"><button class="button" type="button" data-action="close-dialog">Cancelar</button><button class="button button-primary" type="submit">Guardar cuenta</button></div>
    </form>`);
  const form = dialogRoot.querySelector("#account-form");
  const typeSelect = form.querySelector("#account-type");
  const syncFields = () => {
    form.querySelectorAll("[data-credit-field]").forEach((field) => field.classList.toggle("hidden", typeSelect.value !== "credit"));
  };
  typeSelect.addEventListener("change", syncFields);
  syncFields();
}

function openReassignDialog(account) {
  const targets = app.state.accounts.filter((item) => item.id !== account.id && item.active);
  if (!targets.length) {
    showToast("Añade o activa otra cuenta antes de reasignar estos movimientos.", true);
    return;
  }
  dialog(`Reasignar ${account.name}`, "Se actualizarán todas sus operaciones. Comprueba los efectos antes de guardar.", `
    <form id="reassign-form">
      <p>Cuenta de destino para reemplazar <strong>${escapeHTML(account.name)}</strong>:</p>
      <div class="field"><label for="reassign-target">Nueva cuenta</label><select id="reassign-target" name="target" required>${targets.map((target) => `<option value="${escapeHTML(target.id)}">${escapeHTML(target.name)} · ${escapeHTML(accountTypeLabels[target.type])}</option>`).join("")}</select></div>
      <div id="reassign-error" class="form-error" role="alert"></div>
      <div class="form-actions"><button class="button" type="button" data-action="close-dialog">Cancelar</button><button class="button button-primary" type="submit">Reasignar y eliminar</button></div>
    </form>`);
  dialogRoot.querySelector("#reassign-form").dataset.accountId = account.id;
}

function importDialog() {
  dialog("Importar archivo CSV", "Revisa las filas y sus errores antes de confirmar. Los datos no se suben a Internet.", `
    <form id="import-form" novalidate>
      <div class="form-grid">
        <div class="field"><label for="import-type">Tipo de archivo</label><select id="import-type" name="type"><option value="movements">Movimientos</option><option value="accounts">Cuentas</option></select></div>
        <div class="field"><label for="import-mode">Qué hacer con los datos actuales</label><select id="import-mode" name="mode"><option value="append">Añadir / actualizar</option><option value="replace">Reemplazar (requiere confirmación)</option></select></div>
        <div class="field full-width"><label for="import-file">Archivo CSV</label><input id="import-file" name="file" type="file" accept=".csv,text/csv" required><span class="field-hint">UTF-8 con o sin BOM. Usa los encabezados de la hoja de cálculo o exportaciones de esta aplicación.</span></div>
      </div>
      <div id="import-preview"></div>
      <div id="import-error" class="form-error" role="alert"></div>
      <div class="form-actions"><button class="button" type="button" data-action="close-dialog">Cancelar</button><button id="confirm-import" class="button button-primary" type="submit" disabled>Confirmar importación</button></div>
    </form>`, { wide: true });
  const form = dialogRoot.querySelector("#import-form");
  form.querySelector("#import-file").addEventListener("change", previewSelectedFile);
  form.querySelector("#import-type").addEventListener("change", previewSelectedFile);
}

async function previewSelectedFile() {
  const form = dialogRoot.querySelector("#import-form");
  const file = form?.elements.file.files[0];
  if (!file) return;
  const previewRoot = form.querySelector("#import-preview");
  const errorRoot = form.querySelector("#import-error");
  const confirmButton = form.querySelector("#confirm-import");
  confirmButton.disabled = true;
  previewRoot.innerHTML = `<p class="muted" role="status">Leyendo archivo…</p>`;
  errorRoot.textContent = "";
  try {
    const source = await file.text();
    const type = form.elements.type.value;
    const preview = type === "movements" ? previewMovementImport(source, app.state) : previewAccountImport(source, app.state);
    app.pendingImport = { preview, type, filename: file.name };
    const openingChoice = type === "movements" && preview.openings > 0
      ? `<fieldset class="field" style="margin-top:12px"><legend class="field-label">Filas de apertura detectadas (${preview.openings})</legend><label><input type="radio" name="opening-mode" value="skip"> Excluirlas; ya están representadas en mis saldos o no quiero importarlas.</label><label><input type="radio" name="opening-mode" value="include"> Incluirlas una sola vez como movimientos históricos.</label></fieldset>`
      : "";
    const rows = preview.entries.map((entry) => {
      const amount = entry.movement?.amountCents ?? entry.amountCents ?? 0;
      const summary = entry.movement
        ? `${entry.movement.date} · ${entry.movement.category} · ${formatMoney(amount)}`
        : entry.account ? `${entry.account.type} · ${entry.account.name}` : entry.errors.join(", ");
      const status = entry.errors.length ? `<span class="negative">Revisar</span>` : entry.opening ? `<span class="warning">Apertura</span>` : `<span class="positive">Lista</span>`;
      return `<div class="preview-row"><span>${entry.rowNumber}</span><div><strong>${escapeHTML(entry.description ?? entry.account?.name ?? "Fila")}</strong><p>${escapeHTML(summary)}</p>${entry.errors.length ? `<p class="negative">${escapeHTML(entry.errors.join("; "))}</p>` : ""}</div>${status}</div>`;
    }).join("");
    previewRoot.innerHTML = `<div class="preview-counts"><span>Válidas: ${preview.valid}</span>${preview.openings ? `<span>Apertura: ${preview.openings}</span>` : ""}<span>Rechazadas: ${preview.rejected}</span></div>
      ${rows ? `<div class="preview-list">${rows}</div>` : ""}
      ${openingChoice}
      ${form.elements.mode.value === "replace" ? `<div class="notice warning-notice" style="margin-top:12px"><span aria-hidden="true">!</span><span>Reemplazar elimina los movimientos actuales de este tipo. La operación será completa y requiere confirmación.</span></div>` : ""}`;
    const hasValid = preview.valid + (type === "movements" ? preview.openings : 0) > 0;
    confirmButton.disabled = !hasValid || (type === "movements" && preview.openings > 0);
    if (type === "movements" && preview.openings > 0) {
      previewRoot.querySelectorAll("[name=opening-mode]").forEach((choice) => {
        choice.addEventListener("change", () => { confirmButton.disabled = !hasValid || !previewRoot.querySelector("[name=opening-mode]:checked"); });
      });
    }
    form.elements.mode.addEventListener("change", () => {
      const notice = previewRoot.querySelector(".notice");
      if (form.elements.mode.value === "replace" && !notice) {
        previewRoot.insertAdjacentHTML("beforeend", `<div class="notice warning-notice" style="margin-top:12px"><span aria-hidden="true">!</span><span>Reemplazar elimina los movimientos actuales de este tipo. La operación será completa y requiere confirmación.</span></div>`);
      } else if (form.elements.mode.value !== "replace") notice?.remove();
    }, { once: true });
  } catch (error) {
    app.pendingImport = null;
    previewRoot.replaceChildren();
    errorRoot.textContent = error.message || "No se pudo leer el archivo.";
  }
}

function confirmImport(form) {
  const pending = app.pendingImport;
  if (!pending) return;
  const mode = form.elements.mode.value;
  if (mode === "replace" && !confirm("¿Confirmas reemplazar los datos actuales? Esta acción no se puede deshacer. Exporta un respaldo si lo necesitas.")) return;
  try {
    let nextState;
    if (pending.type === "movements") {
      const openingMode = form.querySelector("[name=opening-mode]:checked")?.value;
      if (pending.preview.openings > 0 && !openingMode) throw new Error("Confirma qué deseas hacer con las filas de apertura.");
      const includeOpenings = openingMode === "include";
      nextState = commitMovementImport(pending.preview, app.state, mode, includeOpenings);
      const count = nextState.movements.length;
      if (persist(nextState, `${count} movimiento${count === 1 ? "" : "s"} guardado${count === 1 ? "" : "s"}.`)) closeDialog();
    } else {
      nextState = commitAccountImport(pending.preview, app.state, mode);
      if (persist(nextState, "Cuentas importadas correctamente.")) closeDialog();
    }
  } catch (error) {
    form.querySelector("#import-error").textContent = error.message;
  }
}

function exportBackup() {
  const content = JSON.stringify({ ...app.state, exportedAt: new Date().toISOString() }, null, 2);
  downloadFile(`finanzas-respaldo-${localDateString()}.json`, content, "application/json;charset=utf-8");
  showToast("Respaldo descargado. Guárdalo en un lugar seguro.");
}

function exportCorruptData() {
  if (!app.storageError?.rawData) {
    showToast("No hay datos recuperables para descargar.", true);
    return;
  }
  downloadFile("finanzas-datos-locales-danados.json", app.storageError.rawData, "application/json;charset=utf-8");
}

function parseAmountInput(value) {
  const text = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

function fieldError(form, id, message) {
  const node = form.querySelector(`#${id}`);
  if (node) node.textContent = message ?? "";
}

function saveMovementForm(form) {
  const data = new FormData(form);
  const id = String(data.get("id") || "");
  const amountCents = parseAmountInput(String(data.get("amount") ?? ""));
  const input = {
    id: id || undefined,
    date: String(data.get("date") ?? ""),
    description: String(data.get("description") ?? ""),
    sourceAccountId: String(data.get("sourceAccountId") ?? "") || null,
    destinationAccountId: String(data.get("destinationAccountId") ?? "") || null,
    category: String(data.get("category") ?? ""),
    type: String(data.get("type") ?? ""),
    amountCents,
  };
  const errors = validateMovement(input, app.state.accounts, id || null);
  fieldError(form, "date-error", errors.date);
  fieldError(form, "description-error", errors.description);
  fieldError(form, "category-error", errors.category);
  fieldError(form, "amount-error", errors.amount);
  fieldError(form, "source-error", errors.sourceAccountId);
  fieldError(form, "destination-error", errors.destinationAccountId);
  fieldError(form, "movement-form-error", errors.type || errors.account);
  if (Object.keys(errors).length) return;

  const movement = createMovement(input);
  const movements = id
    ? app.state.movements.map((item) => item.id === id ? { ...item, ...movement, id, createdAt: item.createdAt } : item)
    : [...app.state.movements, movement];
  if (persist({ ...app.state, movements }, id ? "Movimiento actualizado." : "Movimiento guardado.")) closeDialog();
}

function saveAccountForm(form) {
  const data = new FormData(form);
  const id = String(data.get("id") || "");
  const existing = id ? accountById(id) : null;
  const type = existing && (existing.isBase || accountIsReferenced(existing.id, app.state.movements))
    ? existing.type : String(data.get("type") ?? "");
  const creditLimitCents = String(data.get("limit") ?? "").trim() ? parseAmountInput(String(data.get("limit"))) : null;
  const input = {
    id: id || undefined,
    name: String(data.get("name") ?? ""),
    type,
    institution: String(data.get("institution") ?? ""),
    last4: String(data.get("last4") ?? ""),
    creditLimitCents: type === "credit" ? creditLimitCents : null,
  };
  const errors = validateAccount(input, app.state.accounts, id || null);
  fieldError(form, "account-name-error", errors.name);
  fieldError(form, "account-limit-error", errors.creditLimitCents);
  fieldError(form, "account-last4-error", errors.last4);
  if (Object.keys(errors).length) return;
  const account = createAccount({ ...existing, ...input, active: existing?.active ?? true, isBase: existing?.isBase ?? false });
  const accounts = existing ? app.state.accounts.map((item) => item.id === id ? account : item) : [...app.state.accounts, account];
  if (persist({ ...app.state, accounts }, existing ? "Cuenta actualizada." : "Cuenta añadida.")) closeDialog();
}

function reassignAccountForm(form) {
  const accountId = form.dataset.accountId;
  const targetId = form.elements.target.value;
  const target = accountById(targetId);
  if (!target || target.id === accountId) {
    form.querySelector("#reassign-error").textContent = "Selecciona una cuenta distinta.";
    return;
  }
  const movements = app.state.movements.map((movement) => {
    const updated = {
      ...movement,
      sourceAccountId: movement.sourceAccountId === accountId ? targetId : movement.sourceAccountId,
      destinationAccountId: movement.destinationAccountId === accountId ? targetId : movement.destinationAccountId,
    };
    const errors = validateMovement(updated, app.state.accounts, movement.id);
    if (Object.keys(errors).length) throw new Error(`No se puede reasignar la operación «${movement.description}»: el cambio haría inválido su origen o destino.`);
    return updated;
  });
  const accounts = app.state.accounts.filter((account) => account.id !== accountId);
  if (persist({ ...app.state, accounts, movements }, "Movimientos reasignados y cuenta eliminada.")) closeDialog();
}

function deleteMovement(id) {
  const movement = app.state.movements.find((item) => item.id === id);
  if (!movement || !confirm(`¿Eliminar «${movement.description}»? Los saldos se volverán a calcular.`)) return;
  persist({ ...app.state, movements: app.state.movements.filter((item) => item.id !== id) }, "Movimiento eliminado.");
}

function deleteAccount(id) {
  const account = accountById(id);
  if (!account || account.isBase) return;
  if (accountIsReferenced(id, app.state.movements)) {
    showToast("La cuenta tiene movimientos. Reasígnalos o desactívala.", true);
    return;
  }
  if (!confirm(`¿Eliminar la cuenta «${account.name}»?`)) return;
  persist({ ...app.state, accounts: app.state.accounts.filter((item) => item.id !== id) }, "Cuenta eliminada.");
}

function toggleAccount(id) {
  const account = accountById(id);
  if (!account || account.isBase) return;
  const accounts = app.state.accounts.map((item) => item.id === id ? { ...item, active: !item.active } : item);
  persist({ ...app.state, accounts }, account.active ? "Cuenta desactivada." : "Cuenta activada.");
}

function filterChanged(event) {
  const input = event.target.closest("[data-filter]");
  if (!input) return;
  app.movementFilters[input.dataset.filter] = input.value;
  const selectionStart = input.dataset.filter === "query" ? input.selectionStart : null;
  render();
  if (input.dataset.filter === "query") {
    const updated = viewRoot.querySelector("#filter-query");
    updated?.focus();
    if (selectionStart !== null) updated?.setSelectionRange(selectionStart, selectionStart);
  }
}

function updateSetting(event) {
  const target = event.target;
  if (target.id === "report-month") {
    if (target.value) {
      app.reportMonth = target.value;
      render();
    }
  }
  if (target.id === "setting-currency" || target.id === "setting-theme") {
    const key = target.id === "setting-currency" ? "currency" : "theme";
    persist({ ...app.state, settings: { ...app.state.settings, [key]: target.value } }, key === "currency" ? "Moneda actualizada." : "Apariencia actualizada.");
  }
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) {
    if (event.target.matches(".dialog-backdrop")) closeDialog();
    return;
  }
  if (button.dataset.view) {
    setView(button.dataset.view);
    return;
  }
  const action = button.dataset.action;
  const id = button.dataset.id;
  if (action === "new-movement") openMovementForm();
  else if (action === "edit-movement") openMovementForm(app.state.movements.find((movement) => movement.id === id));
  else if (action === "delete-movement") deleteMovement(id);
  else if (action === "clear-filters") {
    app.movementFilters = { query: "", from: "", to: "", type: "", category: "", account: "" };
    render();
  } else if (action === "new-account") openAccountForm();
  else if (action === "edit-account") openAccountForm(accountById(id));
  else if (action === "toggle-account") toggleAccount(id);
  else if (action === "delete-account") deleteAccount(id);
  else if (action === "reassign-account") openReassignDialog(accountById(id));
  else if (action === "close-dialog") closeDialog();
  else if (action === "import-csv") importDialog();
  else if (action === "export-movements") {
    downloadFile(`finanzas-movimientos-${localDateString()}.csv`, movementCSVRows(app.state.movements, app.state.accounts));
    showToast("Movimientos exportados.");
  } else if (action === "export-extended") {
    downloadFile(`finanzas-movimientos-extendido-${localDateString()}.csv`, movementCSVRows(app.state.movements, app.state.accounts, true));
    showToast("CSV extendido exportado.");
  } else if (action === "export-accounts") {
    downloadFile(`finanzas-cuentas-${localDateString()}.csv`, accountCSVRows(app.state.accounts, app.state.settings.currency));
    showToast("Cuentas exportadas.");
  } else if (action === "export-backup") exportBackup();
  else if (action === "export-corrupt") exportCorruptData();
  else if (action === "backdrop-close" && event.target === button) closeDialog();
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!form.matches("form")) return;
  event.preventDefault();
  const formId = form.getAttribute("id");
  if (formId === "movement-form") saveMovementForm(form);
  else if (formId === "account-form") saveAccountForm(form);
  else if (formId === "reassign-form") {
    try { reassignAccountForm(form); }
    catch (error) { form.querySelector("#reassign-error").textContent = error.message; }
  } else if (formId === "import-form") confirmImport(form);
});

document.addEventListener("input", filterChanged);
document.addEventListener("change", (event) => {
  if (event.target.matches("[data-filter]")) filterChanged(event);
  else updateSetting(event);
});

try {
  app.state = loadState();
  applyTheme();
} catch (error) {
  if (error instanceof StorageError) app.storageError = error;
  else app.storageError = new StorageError("No fue posible iniciar la aplicación.");
}
render();

if (typeof matchMedia === "function") {
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => {
    if (app.state?.settings.theme === "system") applyTheme();
  });
}

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    showToast("No se pudo preparar el acceso sin conexión. La aplicación sigue disponible mientras esta página permanezca abierta.", true);
  });
}

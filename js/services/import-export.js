import { createAccount } from "../domain/accounts.js";
import { createMovement, movementDuplicateKey, validateMovement } from "../domain/movements.js";
import { parseCSV, serializeCSV } from "./csv.js";

const MOVEMENT_HEADERS = ["Fecha", "Descripcion", "Cuenta origen", "Cuenta destino", "Categoría", "Tipo", "Monto"];
const ACCOUNT_HEADERS = ["id", "nombre", "tipo", "institución", "últimos4", "límite_centavos", "moneda", "activo"];

function normalizeHeader(value) {
  return value.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase();
}

function headerMap(headers, aliases) {
  const map = new Map();
  for (const [index, header] of headers.entries()) {
    const key = normalizeHeader(header);
    for (const [field, names] of Object.entries(aliases)) {
      if (names.includes(key)) map.set(field, index);
    }
  }
  return map;
}

function parseDate(value) {
  const text = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const parts = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : null;
  if (!parts) return null;
  const [year, month, day] = parts.map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseAmountCents(value) {
  let text = value.trim().replace(/[\s$]/g, "");
  if (!text || text.startsWith("-") || text.startsWith("+")) return null;
  if (text.includes(",") && !text.includes(".")) {
    if (!/^\d+,\d{1,2}$/.test(text)) return null;
    text = text.replace(",", ".");
  } else if (text.includes(",")) {
    text = text.replaceAll(",", "");
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function movementCSVRows(movements, accounts, extended = false) {
  const names = new Map(accounts.map((account) => [account.id, account.name]));
  const headers = extended ? ["id", ...MOVEMENT_HEADERS, "sourceAccountId", "destinationAccountId", "createdAt"] : MOVEMENT_HEADERS;
  const rows = movements.map((movement) => {
    const row = [
      movement.date,
      movement.description,
      names.get(movement.sourceAccountId) ?? "",
      names.get(movement.destinationAccountId) ?? "",
      movement.category,
      { income: "Ingreso", expense: "Gasto", transfer: "Transferencia" }[movement.type],
      `${Math.floor(movement.amountCents / 100)}.${String(movement.amountCents % 100).padStart(2, "0")}`,
    ];
    return extended ? [movement.id, ...row, movement.sourceAccountId ?? "", movement.destinationAccountId ?? "", movement.createdAt] : row;
  });
  return serializeCSV([headers, ...rows]);
}

export function accountCSVRows(accounts, currency) {
  const rows = accounts.map((account) => [
    account.id,
    account.name,
    account.type,
    account.institution ?? "",
    account.last4 ?? "",
    account.creditLimitCents ?? "",
    currency,
    account.active ? "true" : "false",
  ]);
  return serializeCSV([ACCOUNT_HEADERS, ...rows]);
}

export function previewMovementImport(source, state) {
  const rows = parseCSV(source);
  if (!rows.length) throw new Error("El archivo CSV no contiene filas con datos.");
  const headers = headerMap(rows[0], {
    date: ["fecha", "date"],
    description: ["descripcion", "description"],
    source: ["cuenta origen", "cuenta de origen", "source", "source account"],
    destination: ["cuenta destino", "cuenta de destino", "destination", "destination account"],
    category: ["categoria", "category"],
    type: ["tipo", "type"],
    amount: ["monto", "importe", "amount"],
    id: ["id"],
    sourceId: ["sourceaccountid"],
    destinationId: ["destinationaccountid"],
    createdAt: ["createdat"],
  });
  const required = ["date", "description", "source", "destination", "category", "type", "amount"];
  const missing = required.filter((field) => !headers.has(field));
  if (missing.length) throw new Error(`Faltan columnas requeridas: ${missing.join(", ")}.`);
  const accountByName = new Map(state.accounts.map((account) => [account.name.trim().toLocaleLowerCase(), account.id]));
  const accountIds = new Set(state.accounts.map((account) => account.id));
  const seen = new Set();
  const existing = new Set(state.movements.map(movementDuplicateKey));
  const entries = [];

  for (const [index, row] of rows.slice(1).entries()) {
    const value = (field) => row[headers.get(field)]?.trim() ?? "";
    if (required.filter((field) => field !== "type").every((field) => !value(field))) continue;
    const date = parseDate(value("date"));
    const typeLabel = normalizeHeader(value("type"));
    const type = ({ ingreso: "income", income: "income", gasto: "expense", expense: "expense", transferencia: "transfer", transfer: "transfer" })[typeLabel];
    const amountCents = parseAmountCents(value("amount"));
    const sourceAccountId = headers.has("sourceId") && accountIds.has(value("sourceId"))
      ? value("sourceId") : accountByName.get(value("source").toLocaleLowerCase()) ?? null;
    const destinationAccountId = headers.has("destinationId") && accountIds.has(value("destinationId"))
      ? value("destinationId") : accountByName.get(value("destination").toLocaleLowerCase()) ?? null;
    const candidate = {
      id: headers.has("id") && value("id") ? value("id") : undefined,
      date,
      description: value("description"),
      sourceAccountId: type === "income" ? null : sourceAccountId,
      destinationAccountId: type === "expense" ? null : destinationAccountId,
      category: value("category"),
      type,
      amountCents,
    };
    const errors = [];
    if (!date) errors.push("fecha inválida");
    if (!type) errors.push("tipo inválido");
    if (amountCents === null || amountCents <= 0) errors.push("importe debe ser mayor que cero");
    if (type && (type !== "income" && !sourceAccountId || type !== "expense" && !destinationAccountId)) errors.push("cuenta desconocida o vacía");
    if (!candidate.description) errors.push("descripción vacía");
    if (!candidate.category) errors.push("categoría vacía");
    if (!errors.length) {
      errors.push(...Object.values(validateMovement(candidate, state.accounts)).filter(Boolean));
    }

    const opening = /(?:hasta la fecha|saldo inicial|apertura)/i.test(candidate.description);
    const duplicateKey = errors.length ? null : movementDuplicateKey(candidate);
    const duplicate = duplicateKey !== null && (existing.has(duplicateKey) || seen.has(duplicateKey));
    if (duplicate) errors.push("posible duplicado");
    if (!errors.length) seen.add(duplicateKey);
    entries.push({
      rowNumber: index + 2,
      movement: errors.length ? null : createMovement(candidate),
      description: candidate.description,
      amountCents,
      errors,
      opening,
    });
  }

  return {
    entries,
    valid: entries.filter((entry) => entry.movement && !entry.opening).length,
    openings: entries.filter((entry) => entry.movement && entry.opening).length,
    rejected: entries.filter((entry) => !entry.movement).length,
  };
}

export function previewAccountImport(source, state) {
  const rows = parseCSV(source);
  if (!rows.length) throw new Error("El archivo CSV no contiene filas con datos.");
  const headers = headerMap(rows[0], {
    id: ["id"],
    name: ["nombre", "name"],
    type: ["tipo", "type"],
    institution: ["institucion", "institution"],
    last4: ["ultimos4", "last4"],
    limit: ["limite_centavos", "limitecentavos", "creditlimitcents"],
    currency: ["moneda", "currency"],
    active: ["activo", "active"],
  });
  const missing = ["name", "type"].filter((field) => !headers.has(field));
  if (missing.length) throw new Error("El CSV de cuentas debe incluir las columnas nombre y tipo.");
  const entries = [];
  const ids = new Set();
  const names = new Set();
  for (const [index, row] of rows.slice(1).entries()) {
    const value = (field) => row[headers.get(field)]?.trim() ?? "";
    const type = value("type");
    const creditLimitCents = value("limit") ? Number(value("limit")) : null;
    const id = value("id") || null;
    const account = createAccount({
      id,
      name: value("name"),
      type,
      institution: value("institution"),
      last4: value("last4"),
      creditLimitCents,
      active: value("active") ? value("active").toLocaleLowerCase() === "true" : true,
    });
    const errors = [];
    if (!account.name) errors.push("nombre vacío");
    if (!["cash", "bank", "credit"].includes(type)) errors.push("tipo inválido");
    if (type === "credit" && (!Number.isSafeInteger(creditLimitCents) || creditLimitCents < 0)) errors.push("límite inválido");
    if (account.last4 && !/^\d{4}$/.test(account.last4)) errors.push("últimos cuatro dígitos inválidos");
    if (id === "cash" && type !== "cash" || id === "bank" && type !== "bank") errors.push("el tipo no coincide con la cuenta base");
    if (value("active") && !["true", "false", "1", "0"].includes(value("active").toLocaleLowerCase())) errors.push("estado activo inválido");
    const normalizedName = account.name.toLocaleLowerCase();
    if (names.has(normalizedName)) errors.push("nombre duplicado en el archivo");
    if (id && ids.has(id)) errors.push("ID duplicado en el archivo");
    if (!errors.length) {
      names.add(normalizedName);
      if (id) ids.add(id);
      if (account.type !== "credit") account.creditLimitCents = null;
    }
    entries.push({ rowNumber: index + 2, account: errors.length ? null : account, errors, currency: value("currency") });
  }
  const valid = entries.filter((entry) => entry.account).length;
  if (!valid) throw new Error("No hay cuentas válidas para importar.");
  const currencies = [...new Set(entries.filter((entry) => entry.account && entry.currency).map((entry) => entry.currency.toUpperCase()))];
  if (currencies.some((currency) => !/^[A-Z]{3}$/.test(currency))) {
    throw new Error("La columna Moneda debe contener un código de tres letras, como CAD o USD.");
  }
  if (currencies.length > 1) throw new Error("Todas las cuentas del archivo deben usar la misma moneda.");
  const currency = currencies[0] ?? state.settings.currency;
  return { entries, valid, rejected: entries.filter((entry) => !entry.account).length, currency };
}

export function commitAccountImport(preview, state, mode) {
  const imported = preview.entries.flatMap((entry) => entry.account ? [entry.account] : []);
  let accounts;
  if (mode === "replace") {
    const importedCash = imported.find((account) => account.id === "cash" && account.type === "cash");
    const importedBank = imported.find((account) => account.id === "bank" && account.type === "bank");
    if (importedCash && importedCash.name !== "Efectivo" || importedBank && importedBank.name !== "Banco") {
      throw new Error("Las cuentas base deben conservar los nombres Efectivo y Banco.");
    }
    const cash = importedCash ? { ...importedCash, isBase: true } : null;
    const bank = importedBank ? { ...importedBank, isBase: true } : null;
    const replacements = imported.filter((account) => account.id !== "cash" && account.id !== "bank");
    accounts = [
      cash ?? state.accounts.find((account) => account.id === "cash"),
      bank ?? state.accounts.find((account) => account.id === "bank"),
      ...replacements,
    ];
    const retainedIds = new Set(accounts.map((account) => account.id));
    const missingUsed = state.movements.some((movement) =>
      [movement.sourceAccountId, movement.destinationAccountId].some((id) => id && !retainedIds.has(id)));
    if (missingUsed) throw new Error("No se puede reemplazar la configuración: algunos movimientos actuales usan cuentas que no están en el archivo.");
    for (const existing of state.accounts) {
      if (!state.movements.some((movement) => movement.sourceAccountId === existing.id || movement.destinationAccountId === existing.id)) continue;
      const replacement = accounts.find((account) => account.id === existing.id);
      if (replacement && replacement.type !== existing.type) {
        throw new Error(`No se puede cambiar el tipo de «${existing.name}»: tiene movimientos asociados.`);
      }
    }
  } else {
    accounts = [...state.accounts];
    for (const importedAccount of imported) {
      const byId = accounts.findIndex((account) => account.id === importedAccount.id);
      const byName = accounts.findIndex((account) => account.name.toLocaleLowerCase() === importedAccount.name.toLocaleLowerCase());
      if (byId >= 0 && byName >= 0 && byId !== byName) {
        throw new Error(`La cuenta «${importedAccount.name}» coincide con el nombre de otra cuenta, pero tiene un ID diferente.`);
      }
      const target = byId >= 0 ? byId : byName;
      if (target >= 0) {
        const referenced = state.movements.some((movement) => movement.sourceAccountId === accounts[target].id || movement.destinationAccountId === accounts[target].id);
        if ((accounts[target].isBase || referenced) && importedAccount.type !== accounts[target].type) {
          throw new Error(`No se puede cambiar el tipo de «${accounts[target].name}»: es una cuenta base o tiene movimientos asociados.`);
        }
        if (accounts[target].isBase && importedAccount.name !== accounts[target].name) {
          throw new Error(`La cuenta base «${accounts[target].name}» debe conservar su nombre.`);
        }
        if (accounts[target].id === "cash" && importedAccount.name !== "Efectivo"
          || accounts[target].id === "bank" && importedAccount.name !== "Banco") {
          throw new Error("Las cuentas base deben conservar los nombres Efectivo y Banco.");
        }
        accounts[target] = { ...importedAccount, id: accounts[target].id, isBase: accounts[target].isBase };
      }
      else accounts.push(importedAccount);
    }
  }
  const unique = new Set();
  const names = new Set();
  for (const account of accounts) {
    if (!account || unique.has(account.id)) throw new Error("El archivo contiene identificadores de cuenta duplicados o incompletos.");
    if (names.has(account.name.toLocaleLowerCase())) throw new Error(`Hay más de una cuenta llamada «${account.name}».`);
    unique.add(account.id);
    names.add(account.name.toLocaleLowerCase());
  }
  return { ...state, accounts, settings: { ...state.settings, currency: preview.currency } };
}

export function commitMovementImport(preview, state, mode, includeOpenings) {
  const imported = preview.entries.flatMap((entry) => entry.movement && (includeOpenings || !entry.opening) ? [entry.movement] : []);
  if (mode === "replace") {
    return { ...state, movements: imported };
  }
  const movements = [...state.movements];
  const keys = new Set(movements.map(movementDuplicateKey));
  for (const movement of imported) {
    const key = movementDuplicateKey(movement);
    if (!keys.has(key)) {
      movements.push(movement);
      keys.add(key);
    }
  }
  return { ...state, movements };
}

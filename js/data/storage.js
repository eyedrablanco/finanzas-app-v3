import { createInitialAccounts } from "../domain/accounts.js";
import { validateMovement } from "../domain/movements.js";

export const STORAGE_KEY = "personalFinance:v1";
const SCHEMA_VERSION = 1;

export class StorageError extends Error {
  constructor(message, rawData = null) {
    super(message);
    this.name = "StorageError";
    this.rawData = rawData;
  }
}

export function createInitialState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { currency: "CAD", locale: "es-CA", theme: "system" },
    accounts: createInitialAccounts(),
    movements: [],
  };
}

function validateState(state) {
  if (!state || state.schemaVersion !== SCHEMA_VERSION || !state.settings
    || !Array.isArray(state.accounts) || !Array.isArray(state.movements)) {
    throw new StorageError("Los datos guardados no tienen un formato compatible.");
  }
  if (!/^[A-Z]{3}$/.test(state.settings.currency ?? "")
    || !["system", "light", "dark"].includes(state.settings.theme)) {
    throw new StorageError("La configuración guardada no es válida.");
  }
  const ids = new Set();
  for (const account of state.accounts) {
    if (!account.id || ids.has(account.id) || !account.name || !["cash", "bank", "credit"].includes(account.type)) {
      throw new StorageError("Hay cuentas guardadas con datos inválidos.");
    }
    if (typeof account.active !== "boolean"
      || account.type === "credit" && account.creditLimitCents !== null
        && (!Number.isSafeInteger(account.creditLimitCents) || account.creditLimitCents < 0)
      || account.type !== "credit" && account.creditLimitCents !== null
      || account.type !== "credit" && account.last4 !== null && account.last4 !== undefined
      || account.last4 !== null && account.last4 !== undefined && !/^\d{4}$/.test(account.last4)) {
      throw new StorageError("Hay cuentas guardadas con datos inválidos.");
    }
    ids.add(account.id);
  }
  if (!state.accounts.some((account) => account.id === "cash" && account.type === "cash" && account.isBase)
    || !state.accounts.some((account) => account.id === "bank" && account.type === "bank" && account.isBase)) {
    throw new StorageError("Faltan las cuentas base de Efectivo o Banco.");
  }
  for (const movement of state.movements) {
    if (!movement.id || !Number.isSafeInteger(movement.amountCents) || movement.amountCents <= 0
      || Object.keys(validateMovement(movement, state.accounts, movement.id)).length) {
      throw new StorageError("Hay movimientos guardados con datos inválidos.");
    }
  }
  return state;
}

export function loadState(storage = globalThis.localStorage) {
  let raw;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    throw new StorageError("No se pudieron leer los datos locales. Comprueba los permisos y el espacio disponible.");
  }
  if (raw === null) return createInitialState();
  try {
    return validateState(JSON.parse(raw));
  } catch (error) {
    if (error instanceof StorageError) {
      error.rawData = raw;
      throw error;
    }
    throw new StorageError("Los datos locales están dañados. No se han borrado; puedes descargarlos para recuperarlos.", raw);
  }
}

export function saveState(state, storage = globalThis.localStorage) {
  validateState(state);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    if (error?.name === "QuotaExceededError") {
      throw new StorageError("No hay espacio suficiente para guardar. Exporta un respaldo y libera espacio del navegador.");
    }
    throw new StorageError("No se pudieron guardar los cambios locales. Comprueba la configuración de almacenamiento.");
  }
}

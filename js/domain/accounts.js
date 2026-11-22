import { createId } from "./ids.js";

export function createInitialAccounts() {
  const createdAt = new Date().toISOString();
  return [
    { id: "cash", name: "Efectivo", type: "cash", institution: null, last4: null, creditLimitCents: null, active: true, createdAt, isBase: true },
    { id: "bank", name: "Banco", type: "bank", institution: null, last4: null, creditLimitCents: null, active: true, createdAt, isBase: true },
  ];
}

export function createAccount(input) {
  return {
    id: input.id ?? createId(),
    name: input.name.trim(),
    type: input.type,
    institution: input.institution?.trim() || null,
    last4: input.type === "credit" ? input.last4?.trim() || null : null,
    creditLimitCents: input.type === "credit" ? input.creditLimitCents ?? null : null,
    active: input.active ?? true,
    createdAt: input.createdAt ?? new Date().toISOString(),
    isBase: input.isBase ?? false,
  };
}

export function validateAccount(input, accounts, editingId = null) {
  const errors = {};
  const name = input.name?.trim();
  if (!name) errors.name = "Escribe un nombre para la cuenta.";
  if (!["cash", "bank", "credit"].includes(input.type)) errors.type = "Selecciona un tipo de cuenta válido.";
  if (input.last4 && !/^\d{4}$/.test(input.last4)) errors.last4 = "Escribe solo los últimos cuatro dígitos.";
  if (input.type === "credit" && (!Number.isSafeInteger(input.creditLimitCents) || input.creditLimitCents < 0)) {
    errors.creditLimitCents = "El límite debe ser un importe válido igual o mayor que cero.";
  }
  const duplicate = accounts.some((account) => account.id !== editingId
    && account.name.trim().toLocaleLowerCase() === name?.toLocaleLowerCase());
  if (duplicate) errors.name = "Ya existe una cuenta con ese nombre.";
  return errors;
}

export function accountIsReferenced(accountId, movements) {
  return movements.some((movement) => movement.sourceAccountId === accountId || movement.destinationAccountId === accountId);
}

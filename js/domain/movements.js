import { createId } from "./ids.js";

export const MOVEMENT_TYPES = Object.freeze(["income", "expense", "transfer"]);
export const DEFAULT_CATEGORIES = Object.freeze([
  "Alimentacion", "Deposito", "Entretenimiento", "Hogar", "Otros",
  "Pago Tarjeta", "Ropa o zapatos", "Salario", "Salud", "Reembolso",
]);

export function createMovement(input) {
  const now = new Date().toISOString();
  return {
    id: input.id ?? createId(),
    date: input.date,
    description: input.description.trim(),
    sourceAccountId: input.sourceAccountId || null,
    destinationAccountId: input.destinationAccountId || null,
    category: input.category.trim(),
    type: input.type,
    amountCents: input.amountCents,
    createdAt: input.createdAt ?? now,
    updatedAt: now,
  };
}

export function validateMovement(input, accounts, editingId = null) {
  const errors = {};
  const accountIds = new Set(accounts.map((account) => account.id));
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.date ?? "");
  const parsedDate = dateParts ? new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3])) : null;
  if (!dateParts || parsedDate.getFullYear() !== Number(dateParts[1])
    || parsedDate.getMonth() !== Number(dateParts[2]) - 1 || parsedDate.getDate() !== Number(dateParts[3])) {
    errors.date = "Selecciona una fecha válida.";
  }
  if (!input.description?.trim()) errors.description = "Escribe una descripción.";
  if (!input.category?.trim()) errors.category = "Selecciona una categoría.";
  if (!MOVEMENT_TYPES.includes(input.type)) errors.type = "Selecciona un tipo de movimiento válido.";
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    errors.amount = "El importe debe ser mayor que cero y tener como máximo dos decimales.";
  }

  if (input.type === "income") {
    if (!input.destinationAccountId || !accountIds.has(input.destinationAccountId)) errors.destinationAccountId = "Selecciona una cuenta de destino.";
    if (input.sourceAccountId) errors.sourceAccountId = "Un ingreso no lleva cuenta de origen.";
  } else if (input.type === "expense") {
    if (!input.sourceAccountId || !accountIds.has(input.sourceAccountId)) errors.sourceAccountId = "Selecciona una cuenta de origen.";
    if (input.destinationAccountId) errors.destinationAccountId = "Un gasto no lleva cuenta de destino.";
  } else if (input.type === "transfer") {
    if (!input.sourceAccountId || !accountIds.has(input.sourceAccountId)) errors.sourceAccountId = "Selecciona una cuenta de origen.";
    if (!input.destinationAccountId || !accountIds.has(input.destinationAccountId)) errors.destinationAccountId = "Selecciona una cuenta de destino.";
    if (input.sourceAccountId && input.sourceAccountId === input.destinationAccountId) errors.destinationAccountId = "El origen y el destino deben ser distintos.";
  }

  const inactive = accounts.find((account) => !account.active
    && (account.id === input.sourceAccountId || account.id === input.destinationAccountId));
  if (inactive && !editingId) errors.account = `La cuenta «${inactive.name}» está inactiva.`;
  return errors;
}

export function movementDuplicateKey(movement) {
  return [
    movement.date,
    movement.description.trim().toLocaleLowerCase(),
    movement.sourceAccountId ?? "",
    movement.destinationAccountId ?? "",
    movement.category.trim().toLocaleLowerCase(),
    movement.type,
    movement.amountCents,
  ].join("|");
}

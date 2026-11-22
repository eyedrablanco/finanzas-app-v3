import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateAccountBalance,
  calculateAvailableCredit,
  calculateCategoryTotals,
  calculateCreditDebt,
  calculateFinancialPosition,
  calculatePeriodSummary,
} from "../js/domain/calculations.js";
import { validateMovement } from "../js/domain/movements.js";

const accounts = [
  { id: "cash", type: "cash", active: true },
  { id: "bank", type: "bank", active: true },
  { id: "card", type: "credit", creditLimitCents: 100_000, active: true },
];

function movement(id, type, amountCents, sourceAccountId, destinationAccountId, date = "2026-10-10", category = "Otros") {
  return { id, type, amountCents, sourceAccountId, destinationAccountId, date, category, description: id };
}

test("calcula ingresos y gastos de efectivo usando centavos enteros", () => {
  const movements = [
    movement("income", "income", 10_000, null, "cash"),
    movement("expense", "expense", 2_000, "cash", null),
  ];
  assert.equal(calculateAccountBalance("cash", movements), 8_000);
});

test("una transferencia mueve dinero y no altera los totales globales", () => {
  const transfer = movement("transfer", "transfer", 3_000, "cash", "bank");
  assert.equal(calculateAccountBalance("cash", [transfer]), -3_000);
  assert.equal(calculateAccountBalance("bank", [transfer]), 3_000);
  assert.deepEqual(calculatePeriodSummary([transfer], "2026-10-01", "2026-10-31"), {
    incomeCents: 0, expenseCents: 0, netCents: 0,
  });
});

test("compra con tarjeta aumenta deuda y reduce crédito disponible", () => {
  const movements = [movement("purchase", "expense", 5_000, "card", null)];
  assert.equal(calculateCreditDebt("card", movements), 5_000);
  assert.equal(calculateAvailableCredit(accounts[2], movements), 95_000);
});

test("pago de tarjeta reduce deuda sin volver a contar el gasto", () => {
  const movements = [
    movement("purchase", "expense", 5_000, "card", null),
    movement("payment", "transfer", 4_000, "bank", "card"),
  ];
  assert.equal(calculateCreditDebt("card", movements), 1_000);
  assert.equal(calculateAccountBalance("bank", movements), -4_000);
  assert.deepEqual(calculatePeriodSummary(movements, "2026-10-01", "2026-10-31"), {
    incomeCents: 0, expenseCents: 5_000, netCents: -5_000,
  });
});

test("pago superior a la deuda deja un saldo a favor visible", () => {
  const debt = calculateCreditDebt("card", [
    movement("purchase", "expense", 2_000, "card", null),
    movement("payment", "transfer", 2_500, "bank", "card"),
  ]);
  assert.equal(debt, -500);
  assert.equal(calculateAvailableCredit(accounts[2], [
    movement("purchase", "expense", 2_000, "card", null),
    movement("payment", "transfer", 2_500, "bank", "card"),
  ]), 100_500);
});

test("balance real suma efectivo y banco y resta deuda de tarjetas", () => {
  const movements = [
    movement("cash-opening", "income", 456_195, null, "cash"),
    movement("bank-opening", "income", 2_007, null, "bank"),
    movement("cibc-debt", "expense", 47_558, "cibc", null),
    movement("enrique-debt", "expense", 15_511, "enrique", null),
  ];
  const position = calculateFinancialPosition([
    ...accounts.slice(0, 2),
    { id: "cibc", type: "credit" },
    { id: "enrique", type: "credit" },
  ], movements);
  assert.deepEqual(position, {
    availableMoneyCents: 458_202,
    cardDebtCents: 63_069,
    creditInFavorCents: 0,
    realBalanceCents: 395_133,
  });
});

test("balance real incluye abonos a favor como activo pero no como dinero disponible", () => {
  const position = calculateFinancialPosition(
    [{ id: "cash", type: "cash" }, { id: "card", type: "credit" }],
    [
      movement("cash-opening", "income", 10_000, null, "cash"),
      movement("card-refund", "income", 1_500, null, "card"),
    ],
  );
  assert.deepEqual(position, {
    availableMoneyCents: 10_000,
    cardDebtCents: 0,
    creditInFavorCents: 1_500,
    realBalanceCents: 11_500,
  });
});

test("resumen mensual incluye los límites y excluye operaciones fuera del periodo", () => {
  const movements = [
    movement("start", "income", 10_000, null, "cash", "2026-10-01"),
    movement("end", "expense", 2_500, "cash", null, "2026-10-31", "Hogar"),
    movement("outside", "expense", 99_999, "cash", null, "2026-11-01"),
  ];
  assert.deepEqual(calculatePeriodSummary(movements, "2026-10-01", "2026-10-31"), {
    incomeCents: 10_000, expenseCents: 2_500, netCents: 7_500,
  });
  assert.deepEqual(calculateCategoryTotals(movements, "2026-10-01", "2026-10-31"), [
    { category: "Hogar", amountCents: 2_500 },
  ]);
});

test("valida transferencias entre cuentas distintas y rechaza importes no positivos", () => {
  const valid = {
    date: "2026-10-10", description: "Pago", category: "Pago Tarjeta", type: "transfer",
    amountCents: 1, sourceAccountId: "bank", destinationAccountId: "card",
  };
  assert.deepEqual(validateMovement(valid, accounts), {});
  assert.match(validateMovement({ ...valid, destinationAccountId: "bank" }, accounts).destinationAccountId, /distintos/);
  assert.match(validateMovement({ ...valid, amountCents: 0 }, accounts).amount, /mayor que cero/);
  assert.match(validateMovement({ ...valid, date: "2026-02-31" }, accounts).date, /fecha válida/);
});

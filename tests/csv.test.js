import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { parseCSV, serializeCSV } from "../js/services/csv.js";
import { createInitialState } from "../js/data/storage.js";
import {
  accountCSVRows,
  commitAccountImport,
  commitMovementImport,
  movementCSVRows,
  previewAccountImport,
  previewMovementImport,
} from "../js/services/import-export.js";

globalThis.crypto ??= webcrypto;

test("CSV preserva comas, comillas, tildes y saltos de línea con BOM", () => {
  const rows = [
    ["Fecha", "Descripción", "Monto"],
    ["2026-10-01", 'Compra, "especial"\nsegunda línea', "10.25"],
    ["2026-10-02", "Café", "1.20"],
  ];
  assert.deepEqual(parseCSV(`\ufeff${serializeCSV(rows)}`), rows);
});

test("importa encabezados españoles, ignora columna extra y omite plantilla vacía", () => {
  const state = createInitialState();
  const source = [
    "Fecha,Descripcion,Cuenta origen,Cuenta destino,Categoría,Tipo,Monto,Columna extra",
    "01/10/2026,Salario,,Efectivo,Salario,Ingreso,123.45,no importar",
    ",,,,,Ingreso,,",
  ].join("\r\n");
  const preview = previewMovementImport(source, state);
  assert.equal(preview.valid, 1);
  assert.equal(preview.rejected, 0);
  assert.equal(preview.entries.length, 1);
  assert.equal(preview.entries[0].movement.amountCents, 12_345);
});

test("vista previa marca duplicados y filas inválidas sin crear movimientos", () => {
  const state = createInitialState();
  const source = [
    "Fecha,Descripcion,Cuenta origen,Cuenta destino,Categoría,Tipo,Monto",
    "2026-10-01,Salario,,Efectivo,Salario,Ingreso,100.00",
    "2026-10-01,Salario,,Efectivo,Salario,Ingreso,100.00",
    "2026-10-02,Gasto,Efectivo,,Otros,Gasto,0",
  ].join("\n");
  const preview = previewMovementImport(source, state);
  assert.equal(preview.valid, 1);
  assert.equal(preview.rejected, 2);
  assert.match(preview.entries[1].errors.join(" "), /duplicado/);
  assert.match(preview.entries[2].errors.join(" "), /mayor que cero/);
  assert.equal(commitMovementImport(preview, state, "append", false).movements.length, 1);
});

test("las filas de apertura requieren una decisión explícita en la importación", () => {
  const state = createInitialState();
  const source = [
    "Fecha,Descripcion,Cuenta origen,Cuenta destino,Categoría,Tipo,Monto",
    "19/09/2026,Efectivo hasta la fecha.,,Efectivo,Otros,Ingreso,5295",
    "20/09/2026,Compra,Efectivo,,Alimentacion,Gasto,5",
  ].join("\n");
  const preview = previewMovementImport(source, state);
  assert.equal(preview.openings, 1);
  assert.equal(commitMovementImport(preview, state, "append", false).movements.length, 1);
  assert.equal(commitMovementImport(preview, state, "append", true).movements.length, 2);
});

test("exportación compatible e importación redonda preservan descripción y centavos", () => {
  const state = createInitialState();
  const movement = {
    id: "stable-id", date: "2026-10-01", description: 'Cena, "familia"\nviernes',
    sourceAccountId: "cash", destinationAccountId: null, category: "Otros",
    type: "expense", amountCents: 1_234, createdAt: "2026-10-01T12:00:00.000Z",
  };
  state.movements = [movement];
  const csv = movementCSVRows(state.movements, state.accounts, true);
  const preview = previewMovementImport(csv, state);
  assert.equal(preview.valid, 0);
  assert.equal(preview.rejected, 1);
  const emptyState = createInitialState();
  const roundTrip = previewMovementImport(csv, emptyState);
  assert.equal(roundTrip.valid, 1);
  assert.equal(roundTrip.entries[0].movement.description, movement.description);
  assert.equal(roundTrip.entries[0].movement.amountCents, 1_234);
  assert.equal(roundTrip.entries[0].movement.id, "stable-id");
});

test("CSV mal formado falla de forma explícita", () => {
  assert.throws(() => parseCSV('a,b\n"sin cierre,1'), /sin cerrar/);
});

test("importar cuentas conserva cuentas base y no cambia el tipo con movimientos asociados", () => {
  const state = createInitialState();
  const exported = accountCSVRows(state.accounts, "CAD");
  const preview = previewAccountImport(exported, state);
  const replaced = commitAccountImport(preview, state, "replace");
  assert.equal(replaced.accounts.find((account) => account.id === "cash").isBase, true);
  assert.equal(replaced.accounts.find((account) => account.id === "bank").isBase, true);

  state.accounts.push({
    id: "card", name: "Tarjeta prueba", type: "credit", creditLimitCents: 100_000,
    institution: null, last4: null, active: true, isBase: false,
  });
  state.movements.push({
    id: "purchase", date: "2026-10-01", description: "Compra", sourceAccountId: "card",
    destinationAccountId: null, category: "Otros", type: "expense", amountCents: 1_000,
    createdAt: "2026-10-01T12:00:00.000Z", updatedAt: "2026-10-01T12:00:00.000Z",
  });
  const changedType = previewAccountImport([
    "id,nombre,tipo,institución,últimos4,límite_centavos,moneda,activo",
    "card,Tarjeta prueba,bank,,,,CAD,true",
  ].join("\n"), state);
  assert.throws(() => commitAccountImport(changedType, state, "append"), /movimientos asociados/);
});

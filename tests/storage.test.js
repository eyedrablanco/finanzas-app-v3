import test from "node:test";
import assert from "node:assert/strict";
import { createInitialState, loadState, saveState, StorageError, STORAGE_KEY } from "../js/data/storage.js";

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    data,
  };
}

test("persistencia guarda y vuelve a cargar movimientos sin conversión monetaria", () => {
  const storage = memoryStorage();
  const state = createInitialState();
  state.movements.push({
    id: "movement-1", date: "2026-10-01", description: "Café", sourceAccountId: null,
    destinationAccountId: "cash", category: "Salario", type: "income", amountCents: 1_201,
    createdAt: "2026-10-01T12:00:00.000Z", updatedAt: "2026-10-01T12:00:00.000Z",
  });
  saveState(state, storage);
  const restored = loadState(storage);
  assert.equal(restored.movements[0].amountCents, 1_201);
  assert.equal(storage.data.has(STORAGE_KEY), true);
});

test("datos corruptos se conservan y se ofrecen para recuperación", () => {
  const raw = "{dato roto";
  const storage = memoryStorage({ [STORAGE_KEY]: raw });
  assert.throws(() => loadState(storage), (error) => {
    assert.ok(error instanceof StorageError);
    assert.equal(error.rawData, raw);
    return true;
  });
  assert.equal(storage.getItem(STORAGE_KEY), raw);
});

test("errores de cuota se comunican con una acción de recuperación", () => {
  const storage = {
    getItem: () => null,
    setItem: () => { const error = new Error("quota"); error.name = "QuotaExceededError"; throw error; },
  };
  assert.throws(() => saveState(createInitialState(), storage), /Exporta un respaldo/);
});

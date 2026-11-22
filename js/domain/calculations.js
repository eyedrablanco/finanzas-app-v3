function inRange(date, from, to) {
  return (!from || date >= from) && (!to || date <= to);
}

export function calculateAccountBalance(accountId, movements) {
  let balance = 0;
  for (const movement of movements) {
    if (movement.type === "income" && movement.destinationAccountId === accountId) balance += movement.amountCents;
    if (movement.type === "expense" && movement.sourceAccountId === accountId) balance -= movement.amountCents;
    if (movement.type === "transfer") {
      if (movement.sourceAccountId === accountId) balance -= movement.amountCents;
      if (movement.destinationAccountId === accountId) balance += movement.amountCents;
    }
  }
  return balance;
}

export function calculateCreditDebt(accountId, movements) {
  let debt = 0;
  for (const movement of movements) {
    if (movement.type === "expense" && movement.sourceAccountId === accountId) debt += movement.amountCents;
    if (movement.type === "income" && movement.destinationAccountId === accountId) debt -= movement.amountCents;
    if (movement.type === "transfer") {
      if (movement.sourceAccountId === accountId) debt += movement.amountCents;
      if (movement.destinationAccountId === accountId) debt -= movement.amountCents;
    }
  }
  return debt;
}

export function calculateAvailableCredit(account, movements) {
  if (!Number.isSafeInteger(account.creditLimitCents)) return null;
  return account.creditLimitCents - calculateCreditDebt(account.id, movements);
}

export function calculateFinancialPosition(accounts, movements) {
  let availableMoneyCents = 0;
  let cardDebtCents = 0;
  let creditInFavorCents = 0;

  for (const account of accounts) {
    if (account.type === "credit") {
      const debt = calculateCreditDebt(account.id, movements);
      cardDebtCents += Math.max(0, debt);
      creditInFavorCents += Math.max(0, -debt);
    } else {
      availableMoneyCents += calculateAccountBalance(account.id, movements);
    }
  }

  return {
    availableMoneyCents,
    cardDebtCents,
    creditInFavorCents,
    realBalanceCents: availableMoneyCents - cardDebtCents + creditInFavorCents,
  };
}

export function calculatePeriodSummary(movements, from, to) {
  let incomeCents = 0;
  let expenseCents = 0;
  for (const movement of movements) {
    if (!inRange(movement.date, from, to)) continue;
    if (movement.type === "income") incomeCents += movement.amountCents;
    if (movement.type === "expense") expenseCents += movement.amountCents;
  }
  return { incomeCents, expenseCents, netCents: incomeCents - expenseCents };
}

export function calculateCategoryTotals(movements, from, to) {
  const totals = new Map();
  for (const movement of movements) {
    if (movement.type !== "expense" || !inRange(movement.date, from, to)) continue;
    totals.set(movement.category, (totals.get(movement.category) ?? 0) + movement.amountCents);
  }
  return [...totals.entries()]
    .map(([category, amountCents]) => ({ category, amountCents }))
    .sort((a, b) => b.amountCents - a.amountCents);
}

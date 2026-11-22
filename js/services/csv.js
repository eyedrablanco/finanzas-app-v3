export function parseCSV(source) {
  const input = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"') {
        if (input[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else {
        cell += character;
      }
      continue;
    }

    if (closedQuote && character !== "," && character !== "\r" && character !== "\n") {
      if (!/\s/.test(character)) throw new Error(`CSV inválido: carácter inesperado cerca de la posición ${index + 1}.`);
    }
    if (character === '"') {
      if (cell.length) throw new Error(`CSV inválido: comillas sin escapar cerca de la posición ${index + 1}.`);
      quoted = true;
      closedQuote = false;
    } else if (character === ",") {
      row.push(cell);
      cell = "";
      closedQuote = false;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && input[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      closedQuote = false;
    } else {
      cell += character;
      closedQuote = false;
    }
  }
  if (quoted) throw new Error("CSV inválido: hay un campo entre comillas sin cerrar.");
  if (cell.length || row.length || input.endsWith(",")) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((values) => values.some((value) => value.trim() !== ""));
}

export function serializeCSV(rows) {
  return rows.map((row) => row.map((value) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }).join(",")).join("\r\n");
}

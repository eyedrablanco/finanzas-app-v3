# AGENT.md — Aplicación personal de finanzas

## 1. Rol y objetivo

Actúa como **arquitecto y desarrollador full-stack senior**, especializado en JavaScript vanilla, aplicaciones web móviles-first, accesibilidad, seguridad en el navegador y diseño de interfaces financieras.

Construye una aplicación web para registrar ingresos, gastos y transferencias entre medios de pago, y calcular en todo momento el saldo de cada cuenta y la deuda/disponibilidad de las tarjetas de crédito.

La aplicación es de uso personal, funciona localmente en el navegador y **no requiere servidor, backend, cuenta de usuario ni conexión a Internet para sus funciones principales**.

Antes de implementar:
1. Inspecciona el proyecto existente y conserva cualquier estructura útil.
2. Si no existe proyecto, crea una estructura sencilla y mantenible.
3. Usa este documento como especificación funcional y técnica.
4. No inventes saldos iniciales ni límites de crédito: deben configurarse o importarse.
5. Si una decisión afecta a la exactitud contable y no está definida, documenta la decisión y solicita confirmación antes de codificarla.

## 2. Fuente funcional: `Finanzas.ods`

El archivo de referencia contiene tres hojas:

- **Balance**: resumen de balance real, efectivo, banco y tarjetas.
- **Meses**: resumen mensual de ingresos, gastos y balance.
- **Movimientos**: libro de operaciones con estas columnas:
  - `Fecha`
  - `Descripcion`
  - `Cuenta origen`
  - `Cuenta destino`
  - `Categoría`
  - `Tipo`
  - `Monto`

En los movimientos existentes aparecen estos medios de pago/cuentas:

- Efectivo
- Banco
- Tarjeta CIBC Yamari 0806
- Tarjeta MC Enrique 9323
- Tarjeta MC Yamari 2070

Categorías observadas: `Alimentacion`, `Deposito`, `Entretenimiento`, `Hogar`, `Otros`, `Pago Tarjeta`, `Ropa o zapatos`, `Salario`, `Salud`.

Tipos observados: `Ingreso`, `Gasto`, `Transferencia`.
Ingreso, solo tiene cuenta de destino.
Gasto, solo tiene cuenta de origen.
Transferencia, tiene cuenta de origen y cuenta de destino.

La hoja `Movimientos` contiene registros históricos y filas vacías de plantilla. Importar únicamente filas que tengan datos válidos. La celda adicional que aparece fuera de las siete columnas de movimientos no forma parte del esquema y debe ignorarse.

### Interpretación contable que debe respetarse

La aplicación debe mantener un libro de movimientos y derivar los saldos de él; no debe mantener cifras independientes que puedan quedar desincronizadas.

- **Ingreso**: incrementa la cuenta receptora (`Cuenta destino`).
- **Gasto**: reduce la cuenta de cargo (`Cuenta origen`). Si el origen es una tarjeta de crédito, incrementa la deuda de esa tarjeta.
- **Transferencia**: reduce la cuenta origen e incrementa la cuenta destino por el mismo importe. No se contabiliza como ingreso ni como gasto global.
- **Pago de tarjeta**: es una transferencia desde Banco/Efectivo hacia la tarjeta correspondiente; reduce el saldo de la cuenta de dinero y reduce la deuda de la tarjeta. No debe duplicar el gasto de las compras previamente registradas.
- **Depósito bancario**: si el dinero pasa de Efectivo a Banco, es una transferencia; si es dinero recibido desde fuera del sistema, es un ingreso en Banco.
- **Compras con tarjeta**: registrarlas como Gasto con la tarjeta como cuenta origen. No crear además un gasto al pagar el estado de cuenta.

Para las cuentas de dinero (Efectivo y Banco), el saldo aumenta con ingresos y transferencias recibidas y disminuye con gastos y transferencias enviadas.

Para las tarjetas de crédito, manejar una **deuda positiva** como magnitud: las compras aumentan la deuda; pagos y abonos la disminuyen. Mostrar también el crédito disponible:

`crédito disponible = límite de crédito - deuda actual`

No permitir que la deuda o el crédito disponible se interpreten como dinero disponible en efectivo. Si un pago supera la deuda, mostrar un saldo a favor/abono a favor y no ocultarlo.

Los movimientos de apertura del archivo parecen representar saldos existentes al inicio del registro: ingresos iniciales para Efectivo/Banco y gastos iniciales para tarjetas. Deben poder importarse como movimientos de apertura, o convertirse en saldos iniciales explícitos durante la importación, pero nunca duplicarse. Ofrecer una revisión previa de importación para que el usuario confirme la interpretación.

**Moneda:** la hoja no declara explícitamente moneda. No asumirla silenciosamente. Permitir seleccionar moneda en Configuración (valor inicial sugerido: CAD, editable) y usarla en toda la interfaz y exportación.

## 3. Requisitos funcionales

### 3.1 Panel principal / Dashboard

Diseñar una pantalla de inicio compacta y legible en móvil que muestre:

- Dinero total disponible en cuentas de dinero: Efectivo + Banco.
- Saldo de Efectivo.
- Saldo de Banco.
- Por cada tarjeta: deuda actual, límite y crédito disponible.
- Gastos del mes actual.
- Ingresos del mes actual.
- Balance neto del mes (ingresos menos gastos, excluyendo transferencias).
- Últimos movimientos.
- Indicadores visuales claros para saldos negativos, deuda alta o crédito disponible bajo.

No sumar el crédito disponible al dinero disponible. No sumar los saldos de tarjetas al balance de efectivo/banco.

### 3.2 Registro de movimientos

Formulario para crear y editar movimientos con:

- Fecha (por defecto, hoy en hora local).
- Descripción.
- Tipo: Ingreso, Gasto o Transferencia.
- Cuenta origen.
- Cuenta destino.
- Categoría.
- Importe positivo.
- Nota opcional, si se implementa sin alterar la importación del formato base.

Comportamiento dinámico:
- Ingreso: solicitar cuenta destino; origen puede quedar vacío.
- Gasto: solicitar cuenta origen; destino queda vacío.
- Transferencia: exigir cuenta origen y destino distintas.
- Nunca permitir importes cero, negativos, `NaN` o infinitos.
- Validar campos requeridos y mostrar errores junto al campo.
- En transferencias, usar un único movimiento con el mismo importe para ambas cuentas.
- Permitir editar y eliminar movimientos con confirmación.
- Al editar/eliminar, recalcular todos los saldos y resúmenes desde los movimientos.

### 3.3 Cuentas y tarjetas de crédito

Crear una sección **Configuración > Cuentas y tarjetas**.

Permitir:
- Añadir, editar, activar/desactivar y eliminar cuentas, con protección si tienen movimientos asociados.
- Mantener las cuentas base Efectivo y Banco.
- Añadir tarjetas de crédito con nombre visible, entidad opcional, últimos cuatro dígitos opcionales, límite de crédito, color/ícono opcional y estado activo.
- Editar el límite de crédito sin modificar los movimientos históricos.
- Evitar duplicados por identificador interno; no usar el número completo de tarjeta ni almacenar datos sensibles.
- No almacenar PAN completo, CVV, PIN, credenciales bancarias ni información de autenticación.

Al eliminar una cuenta con movimientos, impedir el borrado directo y ofrecer desactivarla o reasignar sus movimientos mediante un flujo explícito.

### 3.4 Historial, búsqueda y filtros

- Listado cronológico de movimientos, más recientes primero.
- Buscar por descripción.
- Filtrar por rango de fechas, tipo, categoría y cuenta.
- Mostrar importe y efecto en la cuenta de forma inequívoca.
- Agrupar por día o mes cuando mejore la lectura móvil.
- Permitir limpiar filtros con una acción visible.

### 3.5 Informes

- Resumen por mes: ingresos, gastos y balance neto.
- Gastos por categoría.
- Gastos por cuenta/medio de pago.
- Evolución de saldos.
- Los informes deben excluir transferencias de los totales de ingresos y gastos.
- Todos los importes se calculan a partir del libro de movimientos.

### 3.6 Importar y exportar CSV

La información debe poder respaldarse y restaurarse mediante archivos CSV.

Implementar:
- Exportación de movimientos CSV con columnas compatibles con la hoja `Movimientos`: `Fecha,Descripcion,Cuenta origen,Cuenta destino,Categoría,Tipo,Monto`.
- Exportación de cuentas CSV para preservar configuración, tipos de cuenta, límites de crédito, moneda y estado.
- Importación de movimientos CSV y de cuentas CSV.
- Vista previa antes de confirmar importación: cantidad de filas válidas, filas rechazadas, errores y posibles duplicados.
- Validar encabezados, fechas, tipos, cuentas e importes.
- Soportar UTF-8 y BOM; preservar acentos y caracteres internacionales.
- Escapar correctamente comas, comillas dobles y saltos de línea según RFC 4180.
- No depender de `split(',')` para analizar CSV: implementar un parser correcto o usar una librería pequeña y local, justificando su inclusión.
- Permitir elegir entre reemplazar los datos actuales o añadir registros. Nunca reemplazar sin confirmación explícita.
- Para evitar duplicados, definir una estrategia: ID estable incluido en exportación extendida, o detección asistida por coincidencia de fecha, descripción, cuentas, tipo e importe. No descartar registros silenciosamente.
- Exportar un CSV de movimientos compatible con el formato de la hoja y, además, permitir un formato extendido con `id` y metadatos.
- Incluir un mecanismo para exportar/importar la configuración de cuentas. Un CSV de movimientos por sí solo no contiene límites de tarjetas ni todos los ajustes.

## 4. Persistencia y funcionamiento local

Usar `localStorage` como almacenamiento principal, tal como requiere el producto.

- Centralizar el acceso a almacenamiento en un módulo `storage`.
- Usar claves versionadas, por ejemplo `personalFinance:v1`.
- Guardar un objeto raíz con `schemaVersion`, `settings`, `accounts`, `movements` y metadatos.
- Guardar cambios de forma inmediata después de cada operación válida.
- Manejar `QuotaExceededError`, JSON corrupto y errores de lectura/escritura con mensajes comprensibles.
- Validar y migrar datos al iniciar según `schemaVersion`.
- No borrar datos corruptos automáticamente: ofrecer exportación/recuperación cuando sea posible y explicar el problema.
- Añadir una acción visible para exportar respaldo.
- Mostrar una advertencia discreta indicando que los datos viven únicamente en ese navegador/dispositivo y que borrar datos del sitio o cambiar de dispositivo puede perderlos.
- No enviar datos financieros a servidores, analítica, telemetría ni servicios externos.

Aunque el requisito exige `localStorage`, encapsular la persistencia para que una migración futura a IndexedDB sea posible si el volumen de datos lo requiere.

## 5. Modelo de datos recomendado

Usar identificadores únicos estables (`crypto.randomUUID()` con fallback seguro).

### Account
```js
{
  id: "uuid",
  name: "Banco",
  type: "cash" | "bank" | "credit",
  institution: null,
  last4: null,
  creditLimit: null, // solo para crédito
  active: true,
  createdAt: "ISO-8601"
}
```

### Movement
```js
{
  id: "uuid",
  date: "YYYY-MM-DD",
  description: "Compra supermercado",
  sourceAccountId: "uuid | null",
  destinationAccountId: "uuid | null",
  category: "Alimentacion",
  type: "income" | "expense" | "transfer",
  amount: 25.50,
  createdAt: "ISO-8601",
  updatedAt: "ISO-8601"
}
```

### Settings
```js
{
  currency: "CAD",
  locale: "es-CA",
  theme: "system" | "light" | "dark"
}
```

Usar nombres internos normalizados en inglés si ayudan a mantener consistencia, pero mostrar textos en español. El CSV de intercambio debe conservar los encabezados españoles del archivo de referencia y ofrecer mapeo de encabezados si el usuario importa variantes.

### Reglas de cálculo

Crear funciones puras y probadas, sin manipular el DOM:

- `calculateAccountBalance(accountId, movements)`
- `calculateCreditDebt(accountId, movements)`
- `calculateAvailableCredit(account, movements)`
- `calculatePeriodSummary(movements, from, to)`
- `calculateCategoryTotals(movements, from, to)`

Reglas:
- Importe siempre positivo.
- Ingreso: suma en destino.
- Gasto: resta en origen para cuentas de dinero; aumenta deuda en tarjeta.
- Transferencia entre cuentas de dinero: resta origen y suma destino.
- Pago hacia tarjeta: resta cuenta de dinero y reduce deuda de tarjeta.
- Compra desde tarjeta: aumenta deuda.
- Los totales globales de ingresos/gastos no incluyen transferencias.
- Evitar errores de precisión monetaria: almacenar importes como unidades menores enteras (centavos) o usar una estrategia decimal consistente. No realizar cálculos financieros acumulando floats binarios sin control.
- Definir el tratamiento de reembolsos: preferiblemente como ingreso/abono en la cuenta correspondiente, con categoría Reembolso, o como tipo específico si se documenta y se mantiene coherente.

## 6. Diseño UX/UI

Estética minimalista, moderna y clara, orientada a finanzas personales.

Principios:
- **Mobile-first**: diseñar primero para pantallas de 320–430 px y ampliar después.
- Navegación móvil inferior con secciones: Inicio, Movimientos, Informes y Configuración.
- Acción primaria prominente “Añadir movimiento”, accesible con una mano.
- Formularios en una columna en móvil.
- Tarjetas/resúmenes con jerarquía tipográfica clara y espacio suficiente.
- Paleta sobria; reservar colores de estado para positivo, negativo y advertencia.
- Evitar tablas anchas en móvil; usar tarjetas o filas apiladas.
- Iconos accesibles con etiqueta textual o `aria-label`.
- Estados vacíos útiles, skeletons solo si son necesarios y mensajes de confirmación/error no intrusivos.
- Tema claro/oscuro opcional, con preferencia del sistema.
- No usar animaciones excesivas ni elementos decorativos que dificulten registrar un gasto rápidamente.

Accesibilidad:
- HTML semántico.
- Navegación completa por teclado.
- Foco visible.
- Contraste WCAG AA.
- Etiquetas explícitas en todos los campos.
- Errores asociados con `aria-describedby`.
- No comunicar estados únicamente mediante color.
- Respetar `prefers-reduced-motion`.

## 7. Stack y arquitectura

Tecnologías obligatorias:
- HTML5
- CSS3
- JavaScript moderno (ES Modules)
- Web APIs nativas
- Sin framework obligatorio. Preferir JavaScript vanilla para mantener la aplicación ligera y desplegable como sitio estático.

Estructura sugerida:
```text
/
├── index.html
├── manifest.webmanifest
├── README.md
├── AGENT.md
├── assets/
│   ├── icons/
│   └── fonts/
├── css/
│   ├── tokens.css
│   ├── base.css
│   ├── layout.css
│   ├── components.css
│   └── responsive.css
├── js/
│   ├── app.js
│   ├── router.js
│   ├── state/
│   │   └── store.js
│   ├── data/
│   │   ├── storage.js
│   │   ├── migrations.js
│   │   └── seed.js
│   ├── domain/
│   │   ├── accounts.js
│   │   ├── movements.js
│   │   ├── calculations.js
│   │   └── validation.js
│   ├── services/
│   │   ├── csv.js
│   │   └── import-export.js
│   ├── components/
│   └── views/
└── tests/
    ├── calculations.test.js
    ├── movements.test.js
    ├── csv.test.js
    └── storage.test.js
```

Se puede adaptar la estructura, pero separar como mínimo:
- presentación/UI,
- reglas de negocio y cálculos,
- validación,
- persistencia,
- importación/exportación.

No colocar toda la aplicación en un único archivo JavaScript.

## 8. Calidad, seguridad y buenas prácticas

- Código legible, modular y con responsabilidades únicas.
- Funciones pequeñas y nombres descriptivos.
- Evitar variables globales y duplicación de lógica.
- No usar `eval()` ni insertar contenido de usuario mediante `innerHTML` sin sanitización. Preferir `textContent` y creación segura de nodos.
- Validar todos los datos tanto en formularios como en importaciones.
- No incluir secretos ni datos bancarios sensibles.
- No registrar descripciones financieras en consola.
- Manejar errores de forma explícita.
- Mantener dependencias externas al mínimo; la aplicación debe poder funcionar sin CDN.
- Añadir comentarios donde expliquen decisiones de dominio, no comentarios obvios.
- Usar `Intl.NumberFormat` para moneda y `Intl.DateTimeFormat` para fechas.
- Usar fechas locales `YYYY-MM-DD` para los movimientos y evitar desfases por conversión UTC.
- No utilizar `parseFloat` como única validación de importes.
- No modificar ni eliminar datos del usuario durante una migración sin respaldo y confirmación.

## 9. Pruebas obligatorias

Escribir pruebas unitarias para reglas contables y pruebas de importación/exportación.

Casos mínimos:
1. Ingreso de 100 a Efectivo aumenta Efectivo en 100.
2. Gasto de 20 desde Efectivo reduce Efectivo en 20.
3. Transferencia de 30 de Efectivo a Banco reduce Efectivo y aumenta Banco, sin cambiar ingresos/gastos globales.
4. Compra de 50 con tarjeta aumenta deuda en 50 y reduce crédito disponible en 50.
5. Pago de 40 desde Banco a una tarjeta reduce Banco y deuda de tarjeta en 40.
6. Un pago de tarjeta no vuelve a contar como gasto.
7. Una compra con tarjeta sí cuenta como gasto una sola vez.
8. El resumen mensual respeta el intervalo de fechas y excluye transferencias.
9. Una tarjeta con límite 1.000 y deuda 250 muestra crédito disponible 750.
10. Un abono superior a la deuda muestra saldo a favor correctamente.
11. CSV con comas, comillas, tildes y saltos de línea se exporta e importa sin corrupción.
12. Importar filas vacías o inválidas no crea movimientos.
13. Importar en modo reemplazo exige confirmación y no deja datos parcialmente escritos si falla la validación.
14. Los cálculos monetarios no presentan errores de redondeo.

Usar un conjunto de datos de prueba inspirado en `Finanzas.ods`, pero no incrustar los datos personales reales como datos de demostración por defecto.

## 10. Criterios de aceptación

La aplicación se considera lista cuando:

- Se puede abrir y utilizar en un móvil y en escritorio.
- Se pueden registrar ingresos, gastos y transferencias.
- Los saldos de Efectivo y Banco se actualizan correctamente.
- Se pueden crear tarjetas, configurar límites y ver deuda/crédito disponible.
- El pago de una tarjeta no duplica el gasto.
- Se puede consultar el historial y filtrar movimientos.
- Los resúmenes mensuales y por categoría cuadran con el libro de movimientos.
- Los datos sobreviven al cierre y reapertura del navegador en el mismo dispositivo/perfil.
- Se pueden exportar e importar movimientos y configuración en CSV.
- La importación ofrece vista previa, validación y confirmación.
- La interfaz es accesible, rápida y usable con una mano.
- Las pruebas contables y CSV pasan.
- La documentación explica cómo ejecutar, respaldar, restaurar y desplegar la aplicación.

## 11. Orden recomendado de implementación

1. Crear estructura, diseño base y navegación responsive.
2. Definir modelo de datos, validaciones y almacenamiento local.
3. Implementar funciones contables puras y pruebas.
4. Implementar cuentas y configuración de tarjetas.
5. Implementar alta/edición/eliminación de movimientos.
6. Implementar dashboard y saldos.
7. Implementar historial, filtros e informes.
8. Implementar CSV de movimientos y cuentas, con vista previa.
9. Añadir accesibilidad, manejo de errores y pruebas de regresión.
10. Documentar y verificar todos los criterios de aceptación.

**Prioridad absoluta:** exactitud de los saldos y ausencia de doble contabilización. La interfaz atractiva nunca debe prevalecer sobre la consistencia de los datos financieros.

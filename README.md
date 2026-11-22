# Finanzas personales

Aplicación web estática en español para registrar ingresos, gastos y transferencias, consultar saldos calculados y gestionar tarjetas. Funciona sin backend: los datos permanecen en `localStorage` del navegador y no se envían a servicios externos.

## Ejecutar

Sirve esta carpeta como sitio estático (los módulos ES y el modo sin conexión requieren `localhost` o HTTPS). Para desarrollo local con Python:

```sh
python3 -m http.server 8000
```

Luego abre `http://localhost:8000`. En la primera carga se almacena el contenido de la aplicación para abrirla sin conexión en visitas posteriores. No se recomienda abrir el archivo como `file://`.

## Publicar en GitHub Pages

El workflow `.github/workflows/deploy-pages.yml` publica solo los archivos de la aplicación (HTML, CSS, JavaScript, manifiesto y service worker). Para activarlo:

1. Crea un repositorio **privado** en GitHub y sube esta versión a la rama `main`.
2. En **Settings → Pages**, elige **GitHub Actions** como fuente de publicación.
3. Espera a que termine el workflow `Deploy static app to GitHub Pages` y abre la URL indicada en el entorno `github-pages`.

El sitio publicado será accesible públicamente. Mantener el repositorio privado no vuelve privado el sitio de Pages; GitHub requiere Enterprise Cloud para restringir el acceso al sitio. La aplicación almacena los movimientos en el `localStorage` del navegador y no los sincroniza con GitHub ni con otros dispositivos. Los visitantes de GitHub Pages pueden generar registros de acceso que incluyen su dirección IP.

No subas `Finanzas.ods`, `cuentas.csv`, `movimientos.csv` ni respaldos personales. El `.gitignore` los excluye y el workflow copia únicamente los archivos necesarios para ejecutar la aplicación.

## Uso y contabilidad

- Efectivo y Banco comienzan en cero; las tarjetas y sus límites se configuran o importan. La moneda inicial sugerida es CAD y se puede cambiar en Configuración.
- El libro de movimientos es la fuente de todos los saldos. Los importes se guardan como centavos enteros.
- Los ingresos aumentan su cuenta destino; los gastos reducen su cuenta origen.
- Las transferencias mueven dinero entre cuentas sin sumarse a ingresos o gastos. Los pagos a tarjeta reducen tanto la cuenta de origen como la deuda.
- Las compras con tarjeta son gastos y aumentan deuda. Los pagos superiores a la deuda se muestran como saldo a favor.
- El panel distingue **Dinero disponible** (efectivo + banco) de **Balance real** (dinero disponible − deudas de tarjetas + abonos a favor). Los abonos a favor se muestran aparte: cuentan como activo en el balance real, pero no como efectivo disponible.
- Las filas históricas de apertura pueden importarse una sola vez como movimientos. La vista previa las identifica y exige confirmación; si sus importes ya están representados, se deben excluir para evitar duplicados.
- No se cargan automáticamente datos personales de `Finanzas.ods`. Exporta la hoja Movimientos a CSV para revisar filas y decidir cuáles importar.

## Importar, exportar y respaldar

En Configuración puedes importar CSV de movimientos o de cuentas. La vista previa informa filas válidas, rechazadas y posibles duplicados. Puedes añadir datos o reemplazar movimientos después de una confirmación explícita. Los CSV de movimientos usan los encabezados `Fecha,Descripcion,Cuenta origen,Cuenta destino,Categoría,Tipo,Monto`; el CSV extendido incluye identificadores estables. El CSV de cuentas conserva IDs, tipos, límites, moneda y estado.

Exporta CSV por separado para interoperar y crea respaldos JSON para guardar una copia íntegra. Descarga y conserva respaldos fuera del navegador: borrar los datos del sitio o cambiar de dispositivo puede perder la información local.

## Pruebas

```sh
npm test
```

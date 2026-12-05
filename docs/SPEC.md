# Documento de diseño — FLIP

**FLIP:** Finanzas y Liderazgo Inteligente con un Propósito.
**Usuario:** José Leandro (uso personal, un solo usuario)
**Versión:** 1.15 — 5 de diciembre de 2026 (quincenas de Luz del Sur y pago el día hábil anterior, gratificación con el sueldo del 5, movimientos de regularización, saldos reales del 5 dic). 1.14 — 21 de noviembre de 2026 (sueldo y AFP reales, pausa de la lectura de correos, plantilla nueva del yapeo de servicio). 1.13 — 2 de noviembre de 2026 (yapeo Yape→Yape, Plin rechazado, gráfico por categoría). 1.12 — 2 de noviembre de 2026 (backfill real: cuenta ****8175, crédito Yape de 9 cuotas, formatos 15–16, tipo de cambio de SUNAT). 1.11 — 2 de noviembre de 2026 (Fase 3: la empresa sale del proyecto; orden de deudas, fechas de pago, AFP, meta 30%). 1.10 — 2 de noviembre de 2026 (formatos 13–14 y correos ignorados vistos en la ingesta real; "Por revisar" incluye lo que llega sin categoría; tarea diaria). 1.9: sueldo recurrente, formato 7 y US$, hilos de Gmail. 1.8: correos reales, cuentas ****2046/****6060, formatos 10–12. 1.7: saldos de las cuentas. 1.6: nombre FLIP, cuentas reales, Yape en débito, reglas de efectivo y reembolsos
**Para:** construirla con Claude Code. Este documento tiene todo el contexto; los puntos que aún faltan confirmar están en la sección 17.

---

## 1. Objetivo

Una web personal **100% responsive** (se abre en el navegador y se acomoda al celular y a la computadora; **no es una app instalable**) que:

1. **Registre sola** cada gasto de BCP y Yape leyendo las notificaciones de Gmail.
2. **Calcule el sueldo de Luz del Sur** (neto, AFP, impuesto, gratificaciones, CTS) y lo proyecte en el tiempo.
3. **Ayude a salir de las deudas** con un plan y una fecha estimada.
4. **Proyecte el ahorro para un departamento** en ~3 años (meta: noviembre 2029).
5. ~~Ingresos de la empresa~~: **fuera del proyecto** (el usuario la maneja aparte; posible fase final opcional).
6. Más adelante, use **machine learning** para clasificar gastos, predecir el gasto del mes y detectar gastos raros.

**Principios**
- Primero el celular. Registrar un gasto a mano debe tomar menos de 5 segundos.
- Todo se muestra en soles; los montos en dólares se convierten con el tipo de cambio del día y se guarda también el monto original.
- **No contar nada dos veces:** pagar la tarjeta, mover plata entre cuentas propias o recibir el reembolso de un gasto compartido **no son gastos ni ingresos**.
- Si la app no entiende un movimiento, va a una **bandeja "Por revisar"**; nunca se pierde ni se adivina. La bandeja muestra: los movimientos por_revisar, los gastos/ingresos que llegaron **sin categoría** (sí cuentan en los totales: el monto es seguro) y los correos que no se pudieron leer.

---

## 2. Stack técnico (todo gratis)

| Pieza | Herramienta |
|---|---|
| Web | Next.js (App Router) + TypeScript + Tailwind + shadcn/ui |
| Gráficos | Recharts |
| Base de datos y login | Supabase (Postgres + Auth + Row Level Security) |
| Hosting | Vercel (plan gratis) + Vercel Cron para tareas diarias |
| Lectura de Gmail | Google Apps Script en la cuenta de Gmail del usuario |
| Diseño | Responsive, primero el celular (Tailwind breakpoints). **Sin PWA ni service worker** |
| Identidad visual | Nombre **FLIP**. Estilo tecnológico, **tema oscuro**: fondos casi negros y **verde** como color principal (inspirado en la paleta de Supabase) |
| Tipo de cambio | **SUNAT** (`/a/txt/tipoCambio.txt`, venta del día; responde desde Vercel), luego BCRP (bloquea a servidores con una página antibots) y respaldo manual. Para fechas sin dato se usa el más cercano guardado. Si un día no hay dato (fin de semana o feriado), usar el último disponible |
| IA para clasificar (opcional) | API de Claude (Haiku) solo para correos que no se entienden; costo de centavos al mes |

**Login:** solo con Google, y solo se permite el correo del usuario (lista de permitidos). RLS activado en todas las tablas.

---

## 3. Arquitectura

```
Gmail ──(Apps Script, cada 5 min)──► POST /api/ingest  (firma con secreto compartido)
                                          │
                                          ▼
                              Guarda raw_emails (idempotente por gmail_message_id)
                                          │
                                 Parser según el asunto
                          ┌───────────────┴───────────────┐
                    Formato conocido               Formato desconocido
                          │                               │
                 transactions (confirmado)     transactions (por_revisar)
                          │                          (+ IA opcional)
                          ▼
            Reglas de comercio → categoría + etiquetas
                          │
                          ▼
            ¿Gasto en comida/salidas ≥ S/ 60? → preguntar "¿Gasto compartido?"
```

### 3.1 Apps Script (en Gmail del usuario)
- Trigger por tiempo cada 5 minutos.
- Búsqueda: `(from:"BCP Notificaciones" OR from:"YAPE Notificaciones") newer_than:3d -label:finanzas/procesado` (confirmar los correos exactos de los remitentes, ver sección 17).
- Por cada correo: manda `{gmail_message_id, from, subject, date, plain_body}` al endpoint con el header `X-Ingest-Signature` (HMAC-SHA256 del body con un secreto).
- Si responde 200, le pone la etiqueta `finanzas/procesado`. Si falla, reintenta en la siguiente vuelta.
- **Hilos de Gmail:** Gmail agrupa en una misma conversación correos con el mismo asunto (p. ej. dos consumos con la tarjeta de crédito), y las etiquetas se ponen por conversación. El script debe recorrer **cada mensaje** de cada conversación y mandarlos todos; el endpoint descarta los repetidos por `gmail_message_id`. Así no se pierde un consumo nuevo que llega a una conversación ya etiquetada.
- Función aparte `backfill(dias)` para cargar el historial la primera vez (por ejemplo, 90 días).

### 3.2 Endpoint `/api/ingest`
- Verifica la firma. Hace upsert en `raw_emails` por `gmail_message_id` (si llega dos veces, no pasa nada).
- Despacha al parser según el asunto (sección 5). Guarda la versión del parser para poder volver a leer correos viejos si se mejora.
- **Duplicados:** antes de crear un movimiento, busca uno existente con el mismo número de operación; si no hay número de operación, con el mismo monto, la misma cuenta y la hora ± 10 minutos.

---

## 4. Cuentas

Cuentas reales en la app del BCP: **Corriente soles**, **Ahorros soles**, **Dólares** y **CTS soles**, más la **Visa Oro LATAM**.

| Cuenta | Tipo | Identificador en correos | Notas |
|---|---|---|---|
| Cuenta corriente soles (sueldo) | Corriente | "Cuenta sueldo ****2046" (pago de tarjeta) o "Clasica ****2046" (transferencias) | Aquí entra el sueldo; desde aquí se paga la tarjeta |
| Cuenta de ahorros soles | Ahorros | "Clasica ****6060"; es la "Cuenta de cargo ****6060" de la tarjeta de débito | **Está asociada a Yape** y a la tarjeta de débito ****4039. Los Plin salen de aquí |
| Cuenta en dólares | Ahorros (US$) | "Cuenta digital ****8175" (Moneda Dólares) | También asociada a la tarjeta de débito ****4039, solo por si acaso |
| Visa Oro LATAM Pass ****6129 | Crédito (S/; los consumos en US$ se facturan en dólares) | "****6129" | Línea S/ 6,750. Pago el día 5 de cada mes |
| CTS soles | Activo (no líquido) | Manual | Depósitos en mayo y noviembre |
| Efectivo | Billetera | Retiros de cajero | Ver la regla de efectivo abajo |
| Fondo AFP | Activo (no líquido) | Manual / calculado | El 25% puede ir a la cuota inicial del depa. **~S/ 1,200 al 2 nov 2026** (usuario) |

- **Tarjeta de débito ****4039:** no es una cuenta aparte; es el medio de pago de la cuenta de ahorros soles. Los consumos con "****4039" se registran en esa cuenta.
- **Yape:** no es una cuenta aparte. Cobra de la cuenta de ahorros soles (débito ****4039), **no** de la tarjeta de crédito ****6129. Los Yapes que recibes también entran a la cuenta de ahorros soles.
- "Clasica" es el nombre del producto en los correos de transferencias: **"Clasica ****2046" = cuenta corriente (sueldo)** y **"Clasica ****6060" = cuenta de ahorros**. Confirmado con correos reales: el pago de la tarjeta sale de "Cuenta sueldo ****2046" y el retiro con la débito ****4039 tiene "Cuenta de cargo ****6060".
- Los consumos con débito ****4039 no dicen la cuenta: se asignan a la de ahorros por `card_last4`.

**Saldos al 2 nov 2026** (lo que muestra la app del BCP): cuenta corriente soles (sueldo) **S/ 298.57** · cuenta de ahorros soles (Yape) **S/ 422.53** · cuenta en dólares **US$ 0** · CTS **S/ 0** · Visa Oro: **S/ 6,568.52 usados** (al 1 nov). Fondo AFP: ~S/ 1,200. Efectivo: sin saldo registrado.

**Cómo se calcula el saldo:** saldo inicial + movimientos confirmados desde la fecha de ese saldo. Gastos, retiros y pagos de deuda restan; ingresos y reembolsos suman; transferencias y pagos de tarjeta salen de la cuenta de origen y entran a la de destino (pagar la tarjeta baja lo usado). En la tarjeta el saldo es negativo (lo usado de la línea).

**Regularización:** si el saldo no cuadra con el banco, se escribe el saldo real en Ajustes ("Saldo hoy") y FLIP registra la diferencia como un movimiento de **regularización** (`ajuste_entrada` sube el saldo, `ajuste_salida` lo baja), con fecha de hoy. Queda en Movimientos (se puede anular) y **no es gasto ni ingreso**. Solo si la cuenta no tenía saldo, lo escrito pasa a ser su saldo inicial. *5 dic 2026: ahorros +S/ 79.65 y tarjeta −S/ 13.74 para cuadrar con la app del BCP (ahorros S/ 380.29, corriente S/ 300.45, tarjeta S/ 5,780.49 usados).*

**Regla de efectivo (no contar dos veces):**
- Un retiro de cajero se cuenta como gasto en la categoría "Efectivo" (efectivo sin detallar).
- Si registras a mano un gasto pagado en efectivo, ese gasto aparece en su categoría (Comida, Transporte…) y **se descuenta del "Efectivo" sin detallar**: el total gastado no cambia, solo ganas detalle.
- Si los gastos en efectivo superan lo retirado (por ejemplo, plata en efectivo que te dieron), el excedente sí cuenta como gasto nuevo.

## 5. Formatos de correo (parsers)

Todos los de BCP vienen de **"BCP Notificaciones"** y los de Yape de **"YAPE Notificaciones"**. Se identifican por el **asunto**.

| # | Asunto (contiene) | Tipo de movimiento | Campos a extraer |
|---|---|---|---|
| 1 | `Realizaste un consumo con tu Tarjeta de Crédito BCP` | **gasto** (cuenta TC 6129) | Total del consumo (S/ o $), Empresa, Fecha y hora, Número de tarjeta, Número de operación |
| 2 | `Realizaste un consumo con tu Tarjeta de Débito BCP` | **gasto** (débito 4039). Si la Empresa empieza con `PLIN-` → **pago a persona** (por_revisar) | Igual que el 1 |
| 3 | `Constancia de Transferencia a Otros Bancos` | **por_revisar** (puede ser a otra persona o a una cuenta propia en otro banco) | Monto enviado, Comisión, Total cobrado, cuenta de origen, Fecha y hora |
| 4 | `Constancia de Transferencia Entre mis Cuentas` | **transferencia interna** (no es gasto) | Monto transferido, Desde (cuenta ****), Enviado a (cuenta ****), Fecha y hora |
| 5 | `Constancia de Pago de Tarjeta de Crédito Propia` | **pago de tarjeta** (no es gasto; baja la deuda de la TC) | Monto pagado, Pagado a (VISA Oro ****6129), Tipo de pago (Pago total / mínimo), cuenta de origen (Cuenta corriente / sueldo), Fecha y hora |
| 6 | `CONSTANCIA DE PAGO DE SERVICIO - BANCA MOVIL BCP` | **gasto** de servicio fijo | Empresa (p. ej. CLARO), Servicio, Cuenta de origen (puede ser la TC ****6129), Monto total, Vencimiento, Número de operación, Fecha |
| 7 | `Tu yapeo de servicio ha sido confirmado` | **gasto** (Yape) | Monto total, Fecha y hora, Nº de operación Yape, Empresa (p. ej. Metropolitano y Corredores), Servicio |
| 8 | `Realizaste un retiro en un Agente BCP` (y probablemente uno parecido para cajero) | **retiro_efectivo** → gasto "Efectivo" | Monto retirado, Comisión por operación ("GRATIS" = 0), Fecha y hora, Número de Tarjeta de Débito |
| 9 | `Realizamos una devolución de una operación a tu Tarjeta de Débito BCP` | **devolución**: busca el movimiento original (mismo comercio y monto, últimos 30 días) y lo anula. Si no lo encuentra → ingreso por_revisar | Total devuelto, Fecha y hora, Número de Tarjeta, Nombre del Comercio (p. ej. `PLIN-NOMBRE`) |
| 10 | `Constancia de Transferencia a Terceros BCP` | **por_revisar** (a otra persona en el BCP: puede ser pago a persona o pago de deuda; si el nombre coincide con una persona, sugerirla) | Monto transferido, Enviado a (nombre + ****), Desde (Clasica ****), Mensaje, Fecha y hora, Número de operación |
| 11 | `CONSTANCIA DE PASE A CUOTAS - BANCA MOVIL BCP` | **no es gasto nuevo** (el consumo ya se contó): crea una deuda en cuotas de la TC con sus intereses | Monto original, Monto de cuota aprox., Movimiento (comercio), Número de cuotas, TEA, Fecha y hora, Número de operación, tarjeta (****6129) |
| 12 | `Constancia de Transferencia - Yape` con "¡Tu pago en Yape Promos fue exitoso!" | **gasto** (cuenta de ahorros, comercio "Yape Promos"); categoría por_revisar | Monto total, Fecha y hora, Número de operación Yape (no trae comercio) |
| 13 | `Tu compra de … fue exitosa` (Yape) | **gasto** en la cuenta de Yape. Llega junto con el formato 12 por la misma compra: se fusionan y se queda el comercio real (p. ej. Norky's) | Comercio, Monto total, Fecha y hora `01/11/2026 a las 20:15` |
| 14 | `Hola, te compartimos el comprobante de tu depósito recibido` (Yape) | **ingreso por_revisar** (puede ser un reembolso, un retiro de otra billetera o un ingreso) en la cuenta "**** 060" (= ****6060) | De, Monto `S/50`, Fecha `1 nov. 2026, 9:55 p. m.`, N° de cuenta, N° de operación, Mensajes |
| 17 | `Por tu seguridad, te notificaremos por cada yapeo que realices` (Yape → Yape) | **gasto** en la cuenta de Yape, **por_revisar** como pago a persona | Monto de yapeo, Fecha y Hora de la operación, Nombre del Beneficiario, Nº de operación (todo en una línea, sin asteriscos) |
| 15 | `Constancia de Pago con QR` (yapeo a celular desde la app BCP) | **por_revisar** como pago a persona (igual que el formato 3) | Monto enviado, Enviado a, Destino, Desde (****), Número de operación |
| 16 | `Constancia de Adelanto de Sueldo` | **ingreso** categoría Sueldo (es el próximo sueldo pagado antes); el sueldo siguiente llega reducido en adelanto + comisión | Monto de adelanto, Comisión, Total a cobrar, Desde (****2046) |
| — | `Constancia de envío de Estado de Cuenta`, `Tu crédito ya está disponible en tu cuenta Yape` (desembolso: la deuda está en la sección 11), `Tu fecha de pago está cerca` | **se ignoran** | — |
| — | `Se rechazó tu compra por fondos insuficientes` | **se ignora** (no hubo cobro; el cobro real llega después como formato 1) | — |
| — | `Constancia de Configuración de Tarjeta en Banca Móvil BCP` | **se ignora** (no es un movimiento) | — |
| ? | Cualquier otro de BCP o Yape | **por_revisar** + IA opcional | Texto completo |

**Remitentes confirmados:** BCP = `notificaciones@notificacionesbcp.com.pe`; Yape = `notificaciones@yape.pe`. El asunto de BCP termina en " - Servicio de Notificaciones BCP" o empieza con "ENVIO AUTOMATICO - "; buscar por "contiene".

**Detalles vistos en los correos reales (2 nov 2026):**
- Formato 3 trae además: Enviado a (nombre + ****), Banco destino, Moneda, Tipo de envío, Canal y Número de operación.
- Formato 5 puede ser **en dólares**: Monto pagado `$ 188.41`, Tipo de cambio `S/ 3.4990`, Total cobrado al tipo de cambio `S/ 659.25` (sale de la cuenta en soles). Guardar el monto en US$ con su tipo de cambio y el total en soles.
- Formato 6 trae un detalle por documento (Doc. pago, Vencimiento `05/11/2026`, Importe, Cargo fijo, Mora) y "Código de usuario" (dato personal: no guardarlo en fixtures).
- Formato 8 trae "Cuenta de cargo ****6060", Canal y Código de agente.
- Formato 9 (devolución) coincide con lo descrito: Total devuelto, Número de Tarjeta, Nombre del Comercio (`PLIN-…`), Número de operación.
- En los correos de débito, el nombre después de `PLIN-` viene **recortado** (p. ej. "PLIN-ADDERLY ARMANDO DA"): cruzar personas por "empieza con".

**Yape está asociado a la cuenta de ahorros soles (tarjeta de débito ****4039), no a la tarjeta de crédito.** Un Yape enviado a una persona llega como **consumo con tarjeta** (según el usuario; se asume formato 2, débito ****4039; confirmar con el primer correo real). Si llegan dos correos por la misma operación (uno del BCP y otro de Yape), se fusionan en un solo movimiento (mismo monto, ± 10 minutos): se queda el del BCP y se le agrega el detalle de Yape (destinatario, servicio).

**Abono de sueldo:** el BCP no lo notifica por correo (según el usuario). El sueldo **no** espera un correo ni va a "Por revisar": se registra solo como ingreso recurrente (sección 9.5). Si algún día llega un correo de abono, se cruza con ese ingreso (monto parecido, mismo día) en vez de crear otro.

**Yape a una persona:** un yapeo a Plin, BIM u otra entidad llega como **consumo con tarjeta de débito** (formato 2, `PLIN-NOMBRE`). Un yapeo **de Yape a Yape** llega con el formato 17, y el usuario lo tiene configurado para avisar **desde S/ 10**: los yapeos menores a S/ 10 se registran a mano en FLIP.

**Plin rechazado:** el consumo con débito y su devolución llegan en el mismo minuto con el **mismo número de operación**. No son duplicados (son de distinto tipo): se crea el gasto y la devolución lo anula.

**Plantilla nueva del formato 7 (nov 2026):** el monto viene como `Monto pagado` (antes `Monto total`); ambos se aceptan.

**Confirmado con correos reales:** formato 7 (`Tu yapeo de servicio ha sido confirmado`: Monto total, Yapero(a), Fecha y hora `02 Nov, 2026 - 01:58 pm`, Nº de operación Yape, Empresa `Metropolitano y Corredores`, Servicio `Recarga de Tarjetas`, Código de usuario; sale de la cuenta de ahorros → Transporte por la regla "Metropolitano") y consumo en dólares con la tarjeta de crédito (formato 1 con `$ 0.45` en `APPLE.COM/BILL`).

**Formatos de fecha encontrados (cada parser debe aceptar el suyo):**
- `01 de noviembre de 2026 - 02:31 PM`
- `22 de Octubre de 2026 - 11:50 AM` (mes con mayúscula)
- `Lunes, 26 Octubre 2026 - 08:22 A. M.`
- `30 Oct, 2026 - 07:37 am`
- `01 nov. 2026 - 08:15 p. m.` (Yape: mes abreviado con punto y "p. m.")
- `02/11/2026 09:44` (pase a cuotas: dd/mm/aaaa y 24 horas)
- `27 de octubre de 2026 - 19:40 PM` ⚠️ **hora de 24 horas con "PM"**: si la hora es mayor que 12, ignorar AM/PM.

**Montos:** `S/ 1,234.56`, `S/1,060.00` (sin espacio) o `$ 3.84`. Quitar las comas de miles y guardar la moneda. "GRATIS" = 0.

**Duplicado conocido a revisar:** un pago de servicio con la TC (formato 6) puede generar también un correo de consumo (formato 1). Se resuelve con la regla de duplicados de la sección 3.2.

**Tests:** crear fixtures en texto plano por cada formato (con montos y comercios de ejemplo) y tests unitarios por parser antes de conectarlo a Gmail.

---

## 6. Modelo de datos (Supabase)

```
accounts            id, name, type(corriente|ahorros|debito|credito|billetera|activo), last4, card_last4, currency, credit_limit, payment_day, closing_day,
                    opening_balance, opening_balance_at (saldo inicial y su fecha; ver sección 4)
categories          id, name, icon, color, parent_id, kind(gasto|ingreso)
tags                id, name
merchant_rules      id, pattern (regex o "empieza con"), category_id, tags[], tx_type, priority
transactions        id, occurred_at, amount, currency, fx_rate, amount_pen,
                    account_id, counterpart_account_id (para transferencias),
                    type(gasto|ingreso|transferencia|pago_tarjeta|pago_deuda|reembolso|retiro_efectivo|ajuste_entrada|ajuste_salida),
                    category_id, merchant, note, tags[],
                    source(gmail|manual|recurrente), external_op_id, raw_email_id,
                    status(confirmado|por_revisar|anulado), shared_expense_id, person_id (quién te yapeó o a quién pagaste),
                    reversal_of (id del movimiento que una devolución anula), created_at
raw_emails          id, gmail_message_id (unique), from, subject, received_at, body, parser, parser_version, parse_status, error
shared_expenses     id, transaction_id, total, my_share, note
shared_participants id, shared_expense_id, person_id, amount_owed, amount_paid
people              id, name, alias (para cruzar "PLIN-NOMBRE")
debts               id, name, kind(tarjeta|cuotas|personal), creditor_person_id, currency, original_amount, balance,
                    installment_amount, installments_total, installments_paid, next_due_date, tcea, notes
debt_payments       id, debt_id, transaction_id, amount, currency, paid_at
income_profile      id, employer, start_date, end_date, monthly_gross, grat_days_base, eps(bool), afp_name, afp_fund, afp_commission_type(flujo|mixta),
                    pay_schedule (json, p. ej. [{"day":20,"share":0.5},{"day":5,"share":0.5,"month_offset":1}]),
                    profit_sharing_salaries (4.5), bonus_salaries_max (2.0)
income_events       id, kind(sueldo|gratificacion|cts|utilidades|bono|asignacion_vacacional|otro), expected_date, expected_amount, actual_transaction_id
goals               id, name, target_amount, target_date, priority
budgets             id, category_id, month, amount
fx_rates            date, usd_pen
settings            uit, afp_rates, shared_prompt_threshold, etc.
```

---

## 7. Categorías y etiquetas

**Categorías de gasto:** Comida · Delivery · Salidas · Snacks · Transporte · Servicios (celular, internet) · Suscripciones · Compras · Salud (copagos EPS, farmacia) · Educación · Regalos · Pareja · Efectivo · Pago a persona · Comisiones bancarias · Intereses · Otros.

**Etiquetas:** `#hormiga` (gastos chicos y repetidos), `#suscripcion`, `#fijo`, `#compartido`, `#impulsivo`, `#deducible` (restaurantes con boleta electrónica a tu DNI, ver sección 9.4), `#usd`, `#pareja`, `#viaje`.

**Reglas de comercio iniciales:**

| Comercio (contiene / empieza con) | Categoría | Etiquetas |
|---|---|---|
| `APPLE.COM/BILL` | Suscripciones | #suscripcion #usd |
| `VENDOMATICA` | Snacks | #hormiga |
| `Metropolitano` | Transporte | #fijo |
| `CLARO` | Servicios | #fijo |
| `PLIN-` | Pago a persona | → preguntar |
| `RAPPI`, `PEDIDOSYA` | Delivery | |
| Retiro de cajero | Efectivo | |

Cuando el usuario cambia la categoría de un movimiento, la app ofrece "¿Aplicar siempre a este comercio?" y crea la regla.

---

## 8. Gastos compartidos y "Te deben"

Caso típico: José paga con tarjeta una comida en grupo y sus amigos le van yapeando de a pocos. Los Yapes recibidos **no llegan por correo**.

- **Pregunta automática:** cuando entra un gasto de Comida, Delivery o Salidas ≥ S/ 60 (se puede cambiar en ajustes), la app muestra una tarjeta: *"S/ 180 en [comercio]. ¿Fue compartido?"* → Sí / No.
- **Formulario rápido:** total, mi parte (o dividir en partes iguales), personas (con autocompletado) y cuánto debe cada una.
- **"Me yapearon":** botón fijo en la pantalla de inicio → elegir persona → monto → se marca como pagado. Se registra como **reembolso**, no como ingreso, y entra a la cuenta de ahorros soles (la de Yape). Hoy no llega ningún correo cuando te yapean, así que siempre es manual.
- **Fase 1 (antes de tener gastos compartidos):** el reembolso se guarda con la persona y el monto, sin enlazarlo a un gasto, y **resta del gastado del mes** (porque solo cuenta como gasto tu parte). En la Fase 3 se podrá enlazar al gasto compartido.
- **Contabilidad:** en los reportes cuenta como gasto solo **mi parte**; lo demás queda como "por cobrar" hasta que paguen.
- **Inicio:** tarjeta "Te deben S/ X" con la lista de personas y días desde el gasto.

---

## 9. Ingresos — Luz del Sur

**Puesto:** Analista de Inteligencia Artificial Junior. **Ingreso:** 26 de octubre de 2026.
**AFP:** Prima, Fondo 2. **Confirmado con las boletas de nov 2026: el descuento del sueldo es 11.37%** (10% aporte + 1.37% prima de seguro); la comisión no sale del sueldo (comisión mixta, sobre el fondo). Solo el 10% va a tu fondo. *(Antes se asumía 12.97% con comisión sobre flujo.)*
**Días de pago (real, desde dic 2026):** dos quincenas. **El 5** paga del 21 al 5 y **el 20** del 6 al 20. La primera es el 50% de (bruto − AFP) = **S/ 2,120.48** (4 dic 2026); la segunda, el resto del mes con el impuesto (S/ 2,120.47 si no hay impuesto). Neto de un mes: **S/ 4,240.95**. *(En nov 2026 llegaron S/ 2,394.63 y S/ 1,846.32.)* **Si el 5 o el 20 cae sábado, domingo o feriado, Luz del Sur paga el día hábil ANTERIOR** (sábado 5 dic 2026 → viernes 4). Los feriados están en `settings.holidays` (feriados nacionales 2026–2029, editables). Los 6 días de octubre 2026 no se pagaron. Los estimados aplican la diferencia del último pago real de cada tipo (quincena / resto). `pay_schedule` editable en ajustes.

| Concepto | Regla | Monto estimado |
|---|---|---|
| Sueldo bruto | Mensual | S/ 4,785 |
| AFP | 12.97% (10% + 1.37% + 1.60%) | **S/ 620.61** |
| Impuesto a la renta (quinta) | Escala anual; deducción de 7 UIT | 2027: ~S/ 340/mes (incluye utilidades de Prima) · 2028: ~S/ 530/mes (sube por las utilidades completas) |
| **Neto de un mes normal** (promedio; la retención real puede concentrarse en los meses con utilidades) | | **nov–dic 2026: ~S/ 4,164** · **2027: ~S/ 3,825** · 2028: ~S/ 3,635 |
| Gratificación (jul y dic) | Base de 35 días = S/ 5,582.50 + 6.75% (por tener EPS) | S/ 5,959 cada una. **Dic 2026: ~S/ 1,986** (2/6, solo noviembre y diciembre cuentan como meses completos) |
| CTS | Mayo y noviembre | May 2027 ~S/ 2,550 · desde Nov 2027 ~S/ 2,860 por depósito |
| Asignación vacacional | 1 sueldo al año, cuando sales de vacaciones | Desde oct 2027 (ya con 1 año) |
| **Utilidades Luz del Sur** | **4.5 sueldos al año (dato fijo)**, proporcional a los días trabajados; se pagan en abril | **Abr 2027: ~S/ 3,950** (67 días de 2026) · **Abr 2028 en adelante: ~S/ 21,530** brutos |
| **Bono por desempeño** | Bono + utilidades llegan hasta ~6.5 sueldos → bono de **0 a 2 sueldos** | Abr 2027: S/ 0 (todavía no cumples el año) · Abr 2028 en adelante: escenario de S/ 0 a ~S/ 9,570 |
| **Utilidades Prima AFP** (trabajo anterior, feb–23 oct 2026) | 3.5 sueldos al año, proporcional a lo ganado: feb–ago a S/ 2,200 y sep–23 oct a S/ 3,200 | **Marzo 2027: ~S/ 6,100 brutos** (~S/ 5,260 después de impuesto). Rango probable S/ 5,500–6,500 |
| Pago de los 6 días de octubre | Proporcional | ~S/ 833 neto (probablemente el 5 de noviembre) |

A las utilidades y al bono no les descuentan AFP, pero sí impuesto (a tu nivel, ~14% de cada sol adicional).

**Fechas de pago (usuario):** gratificación el **5**, junto con el sueldo (julio y diciembre; dic 2026: S/ 1,986.44 el viernes 4), CTS el **20** (mayo y noviembre), utilidades el **20 de abril**. Con la misma regla del día hábil anterior. Editables en Ajustes. Las utilidades de Prima AFP (marzo) y la asignación vacacional no tienen día fijo: se registran a mano.

**Parámetros que se pueden cambiar en ajustes:** UIT (2026 = S/ 5,500), tasas de AFP, tipo de comisión, días de pago, sueldos de utilidades (4.5) y bono máximo (2.0).

### 9.1 Notas
- **Impuesto 2026:** sumando Prima AFP (~S/ 27,500: sueldos, gratificación de julio, gratificación trunca y vacaciones truncas) y Luz del Sur (~S/ 12,200), el total de 2026 queda en ~S/ 39,700, apenas encima de las 7 UIT (S/ 38,500). **Impuesto estimado: ~S/ 100 en todo el año.** Entrega a Luz del Sur el **certificado de rentas y retenciones** de Prima para que lo retengan en diciembre y no tengas que regularizar después. La app debe tener un campo "ingresos y retenciones de otros empleadores en el año".
- **Impuesto 2027:** las utilidades de Prima (marzo) suben el impuesto del año a ~S/ 4,080 (~S/ 340/mes). Prima retiene algo al pagarlas; el resto lo ajusta Luz del Sur si le informas.
- A la gratificación no le descuentan AFP, solo impuesto.
- Todo se ajusta solo cuando llega la primera boleta real (registrar el neto real y la app recalcula).

### 9.5 Registro automático del sueldo (ingreso recurrente)
Impuesto del mes usado en el cálculo: `settings.monthly_tax_estimate` = 2026: 0 (y S/ 100 en diciembre) · 2027: S/ 339.77 · 2028: S/ 530 (valores de la sección 9; se ajustan con la boleta). Si el usuario corrige un pago, los siguientes del mismo tipo (quincena/resto) usan el monto real.

El BCP no avisa el abono del sueldo, así que la app lo registra sola:
- Cada día de pago de `pay_schedule`, un proceso diario (Vercel Cron) crea el ingreso en la **cuenta corriente (sueldo)**, categoría Sueldo, `source = recurrente`, ya confirmado, y lo enlaza en `income_events.actual_transaction_id`.
- Monto: el estimado de esta sección hasta que llegue la primera boleta real (17.2). Si el monto real es otro, el usuario lo corrige con un toque y la app usa el neto real desde ahí.
- Fecha: el día de pago o, si cae fin de semana o feriado, el día hábil anterior. Nota: "Luz del Sur · sueldo del 21 nov al 5 dic".
- Montos (quincenas, `pay_schedule` sin `month_offset`):
  - **Cada 5:** 50% de (bruto − AFP 11.37%) = 50% × 4,240.95 = **S/ 2,120.48**.
  - **Cada 20:** el resto del mes = bruto − quincena − AFP − impuesto del mes (sin impuesto: **S/ 2,120.47**).
- Si `pay_schedule` tiene un pago del mes siguiente (`month_offset`), se usa el modelo anterior: adelanto (share × bruto, sin descuentos) y el resto con los descuentos.
- Gratificaciones, CTS y utilidades se registran igual en su fecha (calendario de la Fase 3).

### 9.2 Calculadora de impuesto (para el código)
Renta neta anual = bruto anual − 7 UIT. Tramos: 8% hasta 5 UIT · 14% de 5 a 20 · 17% de 20 a 35 · 20% de 35 a 45 · 30% más de 45 UIT.

### 9.3 AFP
- Guardar los aportes acumulados (10% del sueldo) como el activo "Fondo AFP".
- Para la meta del depa: hasta el 25% del fondo puede ir a la cuota inicial de la primera vivienda con un crédito hipotecario (Ley 30478).

### 9.4 Deducción adicional de 3 UIT (devolución de SUNAT)
Ciertos gastos con comprobante electrónico a tu DNI (restaurantes, hoteles, alquiler, honorarios) dan una deducción extra en la declaración anual, y SUNAT puede devolverte impuesto. La app marca esos gastos con `#deducible` y estima la devolución. *Verificar los porcentajes vigentes antes de implementarlo.*

---

## 10. Tarjeta de crédito (Visa Oro LATAM ****6129)

**Cómo funciona (como lo describió el usuario):** cada mes hay que pagar el día 5 lo consumido en el ciclo anterior. Fecha de corte: el usuario indica los días 5–7; confirmar con la "fecha de cierre" del estado de cuenta (`closing_day` editable; mientras tanto, el pago estimado suma los consumos entre un pago y el siguiente). Si pagas el **total del mes**, no hay intereses. Al pagar, la línea se libera.

**Corrección importante sobre el pago mínimo:** si pagas solo el mínimo, **lo que queda sí cobra intereses a la TEA de la tarjeta, que suele ser muy alta**, y además se acumula al mes siguiente. La app debe empujar siempre al **pago total**.

**Pantalla de tarjeta:**
- Usado vs línea (hoy: S/ 6,568.52 de S/ 6,750 → 97%).
- **"A pagar el 5/12: ~S/ X + US$ Y"**, estimado sumando los consumos del ciclo (por moneda).
- Alertas 5 días y 1 día antes del pago. Si el saldo de la cuenta sueldo no alcanza, avisar.
- Pagar la tarjeta (formato 5) no cuenta como gasto: el gasto ya se contó cuando se hizo cada consumo.
- Seguimiento de compras en cuotas (si las hay) y de millas LATAM Pass (opcional).
- Meta: usar menos del 30% de la línea (mejor para tu historial crediticio).

**Situación al 1 nov 2026:** usado S/ 6,568.52. Pago estimado del 5 de diciembre: ~S/ 2,000 + US$ 400. El resto vendría en el estado de cuenta de enero.

**Vencimiento corrido:** si el 5 cae fin de semana o feriado, el banco corre el vencimiento hacia adelante (5 dic 2026, sábado → **lunes 7**). La pantalla usa el vencimiento del estado de cuenta guardado mientras no haya pasado (hasta 7 días después del 5).

**Situación al 5 dic 2026:** pagó el mínimo del estado de cuenta que vence el 7 dic; falta S/ 1,702.58 + US$ 355. Consumido S/ 5,780.49 de S/ 6,750 (S/ 3,297.42 + US$ 699.85; disponible S/ 969.51).

---

## 11. Deudas

**Plan del usuario (2 nov 2026):** 1° **Daniela** (urgente, con el pago del 5 nov), 2° **Walter** (todo a fines de noviembre, después del pago del 20), 3° **prepagar el crédito Yape** (mientras tanto sigue su cuota automática del día 28). La tarjeta no entra en el plan: se paga el total cada día 5 y **las compras en cuotas se pagan dentro de ese pago**. El 5 nov 2026 no hay pago de tarjeta; el monto del 5 dic se conoce con el estado de cuenta (mientras tanto, el estimado de la sección 10).


| Deuda | Moneda | Saldo | Condiciones | Costo |
|---|---|---|---|---|
| Tarjeta Visa Oro (consumos por pagar) | S/ + US$ | S/ 6,568.52 | Pagar el total los días 5 | 0% si pagas el total |
| Crédito Yape | S/ | S/ 2,213.84 (8 cuotas × S/ 276.73). Préstamo de S/ 2,000 en **9 cuotas** (total S/ 2,490.55, según el correo del desembolso); 1 pagada (28 oct). **Prepagado por completo el 4 dic 2026 (S/ 1,660.38, desde la cuenta de ahorros)** | Cobro automático el día 28 (ya no aplica) | **TCEA 72.09%** (calculada con las 9 cuotas) |
| Daniela (novia) | **US$** | **US$ 489** (~S/ 1,687 a S/ 3.45) | Sin interés | 0% (pero el tipo de cambio puede variar) |
| Walter (compañero) | S/ | S/ 2,000 (**S/ 890** al 5 dic 2026: pagó S/ 1,000 y se descontaron S/ 110 que Walter le debía) | Sin interés | 0% |
| **Total** | | **~S/ 12,470** | | |

**Plan sugerido:**
1. Tarjeta: siempre **pago total** (obligatorio para no pagar intereses).
2. **Prepagar el crédito Yape** apenas se pueda: es lo más caro. Prepagar reduce los intereses.
3. Daniela y Walter: acordar montos fijos por mes. A Daniela conviene pagarle en dólares cuando el tipo de cambio esté bajo.

**Pantalla de deudas:** barra de progreso por deuda, **fecha estimada en que quedas sin deudas**, intereses ahorrados por prepagar y un botón "Registrar pago" (enlaza con Plin o transferencias detectadas: cuando aparece un `PLIN-NOMBRE` que coincide con un acreedor, preguntar "¿Es un pago de tu deuda con NOMBRE?").

---

## 12. Empresa — fuera del proyecto
El usuario la maneja aparte (2 nov 2026). No hay tablas, cuentas ni pantallas de la empresa en FLIP; si algún día se agrega, será una fase final opcional.

## 13. Pantallas

1. **Inicio:** gráfico de gasto por mes de la categoría elegida (últimos 6 meses), neto del mes (entró − gastado), gastado del mes vs presupuesto, "A pagar tarjeta el 5", "Te deben", progreso de deudas, progreso de la meta del depa, últimos 5 movimientos, botones rápidos (**+ Gasto efectivo**, **Me yapearon**, **+ Ingreso**).
2. **Movimientos:** lista con filtros (mes, cuenta, categoría, etiqueta), buscador y pestaña **"Por revisar"** con un contador.
3. **Tarjeta:** ciclo, pago estimado, cuotas y alertas.
4. **Deudas:** lista, plan y fecha de salida.
5. **Ingresos:** perfil del sueldo, calendario de pagos (sueldo, gratificaciones, CTS), boletas reales vs estimadas.
6. **Metas y proyección:** meta del depa con escenarios (ver sección 14) y simulador ("¿qué pasa si gasto S/ X al mes?").
8. **Análisis:** gasto por categoría, tendencia mensual, gastos hormiga, suscripciones detectadas, gastos raros.
9. **Ajustes:** cuentas, categorías, reglas, parámetros (UIT, AFP, tipo de cambio, umbral de gasto compartido).

**Responsive (requisito, no extra):**
- **Celular (< 768 px):** barra inferior fija (Inicio · Movimientos · **+** · Metas · Más), tarjetas en una columna, tablas convertidas en listas de tarjetas, formularios en hoja inferior (bottom sheet), botones de al menos 44 px.
- **Tablet (768–1024 px):** dos columnas en el inicio, barra lateral colapsable.
- **Computadora (> 1024 px):** barra lateral fija, inicio en grilla de 3–4 columnas, tablas completas con filtros a la vista, gráficos más grandes.
- Probar cada pantalla en 375 px (iPhone), 768 px y 1440 px antes de darla por terminada.

---

## 14. Proyección (cálculo inicial)

Supuestos: AFP con comisión sobre flujo (12.97%), sin aumentos de sueldo, utilidades de Luz del Sur de 4.5 sueldos, utilidades de Prima AFP en marzo 2027, impuesto calculado por año, tipo de cambio S/ 3.45, deudas como en la sección 11, Yape prepagado al terminar las otras deudas. **No incluye CTS ni el fondo AFP.**

| Gasto de vida al mes | Sin deudas desde | Ahorrado a nov 2029 (sin bono) | Con bono de 2 sueldos |
|---|---|---|---|
| S/ 1,500 | **febrero 2027** | **~S/ 168,000** | ~S/ 185,000 |
| S/ 2,000 | marzo 2027 | ~S/ 150,000 | ~S/ 166,000 |
| S/ 2,500 | marzo 2027 | ~S/ 131,000 | ~S/ 148,000 |

Las utilidades completas (~S/ 21,500 brutos cada abril desde 2028) son la mayor parte de la diferencia.

**Además para el depa:** CTS acumulada (~S/ 16,800 a nov 2029, contando el depósito de ese mes) + hasta el 25% del fondo AFP + Bono Mivivienda (si aplica).

La app hace este cálculo en vivo, mes a mes, con los datos reales. Los escenarios se muestran como un gráfico de líneas con bandas.

### 14.1 Meta: depa de S/ 400,000
**Meta elegida (usuario): inicial del 30%** → 30% + 2% de gastos de cierre = **S/ 128,000** (la tabla de abajo redondea a ~S/ 130,000). Gasto de vida proyectado: S/ 1,500.


Supuestos: Nuevo Crédito Mivivienda (S/ 400k está dentro del rango; verificar el tope 2026), Bono del Buen Pagador del tramo más alto (~S/ 7,900), gastos de cierre ~2% (~S/ 8,000; si es de segunda mano sumar alcabala), TEA ~8%, 25 años. El ahorro incluye sueldo, gratificaciones, utilidades, 50% de la CTS (retirable desde 2027) y 25% del fondo AFP (~S/ 2,000–3,000). Sin aumentos de sueldo.

| Inicial | Necesitas (inicial + gastos) | Gasto S/ 1,500/mes | Gasto S/ 2,000/mes | Cuota hipotecaria aprox. |
|---|---|---|---|---|
| 10% (S/ 40,000) | ~S/ 48,000 | **dic 2027** | ene 2028 | ~S/ 2,650 + seguros |
| **20% (S/ 80,000)** | **~S/ 88,000** | **may 2028** (abr 2028 con bono) | jul 2028 | **~S/ 2,350 + seguros** |
| 30% (S/ 120,000) | ~S/ 130,000 | abr 2029 (dic 2028 con bono) | abr 2029 | ~S/ 2,050 + seguros |

**El límite real es la cuota, no la inicial:** el neto mensual regular en 2028 es ~S/ 3,635, así que una cuota de ~S/ 2,400 sería ~65% del sueldo mensual (los bancos suelen pedir bastante menos). Si el banco considera gratificaciones y utilidades (promedio ~S/ 6,770/mes), baja a ~36%. Por eso:
- Meta recomendada: **20–30% de inicial**, comprando entre **mediados de 2028 y 2029**.
- Pedir una **precalificación al banco a inicios de 2028** para saber cuánto presta realmente.
- La app debe mostrar en la pantalla de metas: inicial acumulada vs meta, fecha estimada y "cuota estimada / ingreso neto".

---

## 15. Machine learning (por fases)

| Qué | Cuándo | Cómo |
|---|---|---|
| Clasificar gastos | Desde el día 1 | Reglas → si no hay regla, Claude Haiku sugiere la categoría → cuando haya ~300 movimientos etiquetados, un clasificador propio (TF-IDF del comercio + monto + hora → regresión logística). Siempre editable |
| Detectar suscripciones | Al mes 2 | Mismo comercio y monto parecido cada ~30 días → etiqueta `#suscripcion` y aviso |
| Gastos raros | Al mes 2 | z-score por categoría y comercio: "Gastaste 3 veces tu promedio en Delivery esta semana" |
| Predecir el gasto del mes | Al mes 3–6 | A mitad de mes: "Al ritmo actual cierras en S/ X (presupuesto S/ Y)". Primero un modelo simple (promedio por día de la semana + estacionalidad), después suavizamiento exponencial o Prophet |
| Gastos hormiga | Al mes 1 | Suma mensual de gastos < S/ 15 que se repiten |
| Simulador de metas | Desde la fase 3 | Monte Carlo con la variación real de tus gastos → "70% de probabilidad de llegar a la meta en nov 2029" |

---

## 15.1 Tarea diaria
Vercel Cron, todos los días a las 7:00 (Lima), `GET /api/cron/diario` con `Authorization: Bearer CRON_SECRET`: registra el sueldo (recupera hasta 7 días si se saltó alguno), reintenta los correos con error (p. ej. sin tipo de cambio) y borra el texto de los correos de más de 90 días.

## 15.2 Pausa de la lectura de correos
En **Configuración** (protegida con una clave numérica, `CONFIG_PIN`) el usuario puede **pausar** la lectura automática: los correos siguen llegando y se guardan, pero quedan **en cola** sin registrarse (ni por el Apps Script, ni por la tarea diaria, ni por "Volver a leer"). Al **reanudar**, la cola se procesa en orden. El sueldo automático y la cuota del crédito Yape no se pausan (no vienen del correo). Mientras está en pausa, toda la app muestra un aviso con los correos en cola.

## 16. Seguridad y privacidad
- Login solo con Google y solo con el correo permitido. RLS en todas las tablas.
- El endpoint de ingesta exige firma HMAC; el secreto vive en las variables de entorno de Vercel y en las propiedades del Apps Script (nunca en el código).
- No guardar números completos de tarjeta: solo los últimos 4 dígitos.
- El texto de los correos (`raw_emails.body`) se borra a los 90 días; los campos extraídos se quedan.
- Exportar todo a CSV desde ajustes (respaldo).

---

## 17. Pendientes por confirmar
1. ~~AFP~~: confirmado 11.37% (S/ 544.05), sección 9.
2. La **primera boleta real** (para ajustar el neto y confirmar cómo se reparte el pago entre el 20 y el 5).
3. Monto real de la **liquidación de Prima AFP** y del certificado de rentas y retenciones (para afinar el impuesto de 2026).
4. **Fecha de cierre** exacta de la tarjeta. Compras en cuotas: **sí hay** (2 nov 2026: S/ 1,060 en MUSIC ENTERTAINMENT pasado a 3 cuotas de ~S/ 408.23, TEA 91.89%); revisar si hay otras en el estado de cuenta.
5. Correo de ejemplo de **abono de sueldo** (si BCP lo notifica).
6. ~~Direcciones de los remitentes~~ (confirmadas, sección 5).
7. En la app BCP, confirmar que las notificaciones estén en **"desde cualquier monto"** para crédito y débito.
8. ~~Empresa~~ (fuera del proyecto).
9. Depa: precio objetivo **S/ 400,000** (definido). Falta: nuevo o de segunda mano (cambia los gastos de cierre) y confirmar el tope 2026 del Nuevo Crédito Mivivienda.
10. Gasto de vida mensual objetivo (para el presupuesto; por defecto S/ 1,500).
11. ~~Cuentas ****2046 y ****6060~~ (confirmadas, sección 4).
12. ~~Yape a una persona y formato 7~~ (confirmados, sección 5).
13. Día de pago de la **gratificación de diciembre** (y de julio).

---

## 18. Fases de construcción

**Fase 1 — Base (1–2 semanas)**
- Proyecto Next.js + Supabase + login. Tablas de la sección 6. Datos iniciales: cuentas, categorías, reglas, deudas, perfil de sueldo.
- Registro manual rápido (gasto, ingreso, "me yapearon"). Lista de movimientos. Inicio básico. Layout responsive (barra inferior en celular, barra lateral en computadora).
- *Listo cuando:* desde el navegador del celular registro un gasto en efectivo en menos de 5 segundos, lo veo en el inicio, y la misma pantalla se ve bien en la computadora.

**Fase 2 — Gmail automático (1–2 semanas)**
- Parsers 1–9 con tests usando fixtures. Endpoint de ingesta + Apps Script + backfill de 90 días.
- Duplicados, bandeja "Por revisar", reglas de comercio y conversión de dólares.
- *Listo cuando:* un consumo con la tarjeta aparece en la app en menos de 10 minutos, bien categorizado, y pagar la tarjeta no cuenta como gasto.

**Fase 3 — Dinero inteligente (1–2 semanas)**
- Gastos compartidos y "Te deben". Pantalla de tarjeta con el pago estimado. Deudas con su plan. Calendario de sueldo, gratificaciones y CTS. Meta del depa con escenarios.
- *Listo cuando:* la app me dice cuánto pago el 5, cuánto me deben y en qué mes salgo de las deudas.

**Fase 4 — ML y análisis (continuo, desde el mes 2–3 de datos)**
- Clasificación con IA, suscripciones, gastos raros, predicción del mes y Monte Carlo para la meta.
- *Listo cuando:* la app clasifica sola más del 90% de los gastos y avisa a mitad de mes si vas a pasarte del presupuesto.

**Fase 5 — Extras (opcional, cuando todo lo anterior funcione)**
- Resumen semanal (domingo) por correo o Telegram: gastado, ahorrado, te deben, próximo pago de la tarjeta.
- Bot de Telegram para registrar rápido ("25 almuerzo", "me yapeó Juan 30").
- Patrimonio neto mes a mes (cuentas + CTS + AFP − deudas).
- Ayuda para la declaración anual de SUNAT (gastos `#deducible`, devolución estimada).
- Módulo del depa: simulador de crédito hipotecario Mivivienda (cuota inicial, cuota mensual, AFP 25%).
- Inversiones (depósito a plazo, fondos mutuos) cuando haya ahorro.

---

## 19. Notas para Claude Code
- Usar este archivo como `docs/SPEC.md` en el repo y resumir lo esencial en `CLAUDE.md`.
- Estructura sugerida: `app/` (rutas), `lib/parsers/` (un archivo por formato + `index.ts` que decide por asunto), `lib/finance/` (impuesto, AFP, gratificación, proyección, deudas), `supabase/migrations/`, `apps-script/Code.gs`, `tests/fixtures/emails/`.
- Las funciones de `lib/finance/` deben ser puras y tener tests con tolerancia de ± S/ 0.05 (por ejemplo: gratificación de diciembre 2026 = 1,986.44; utilidades Luz del Sur de abril 2027 = 4.5 × 4,785 × 67/365 ≈ 3,952.54; utilidades Prima marzo 2027 = 3.5/12 × (7 × 2,200 + (1 + 23/31) × 3,200) ≈ 6,117.47; impuesto 2027 sin utilidades de Prima ≈ 3,220.74 y con ellas ≈ 4,077.19; AFP mensual = 4,785 × 12.97% = 620.61; neto mensual promedio 2027 ≈ 3,824.62).
- Montos en `numeric(12,2)`; fechas en `timestamptz` con zona America/Lima.
- Variables de entorno: `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `INGEST_SECRET`, `ALLOWED_EMAIL`, `ANTHROPIC_API_KEY` (opcional). Para Supabase local: `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` y `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET`.
- **Categorías de ingreso:** Sueldo · Gratificación · CTS · Utilidades · Bono · Asignación vacacional · Empresa · Otro (las mismas de `income_events.kind`).
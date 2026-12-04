# Plan: pestaña RRHH > Horas extras

**Para:** Facu (Sistemas) y su agente de código. **De:** Juan (RRHH), armado con Claude. **Fecha:** 01/12/2026.
**Formato:** el de la sección 7 de `Guia-nuevo-tab-RRHH-para-agente` (partes A a G).
**Objetivo:** liquidar las horas extras desde el tablero a partir de la **1Q de diciembre**.

**Insumos analizados:**
- `_HORAS_EXTRAS_QUINCENA_MES.xlsx`: el Excel actual de la 2Q nov. Juan aclara que es una versión rápida y puede tener errores.
- `Asistencia_hr.attendance.xlsx`: export de Odoo con 2.101 fichadas, del 02/11 al 01/12.
- `Modulo_horas_extras_Juan_para_Facu.md`: las reglas que definió Juan el 01/12.
- Los casos de la 1Q nov que se pagaron.

> **Prioridad entre documentos.** Si el punto 5.2 de `Estado_liquidacion_2Q_nov_para_Facu_01-12.md` choca con `Modulo_horas_extras_Juan_para_Facu.md`, **manda el segundo**, porque es posterior. La sección 8.2 de la guía sale del 5.2. Lo que ya quedó cerrado:
>
> | Tema (guía 8.2) | Decisión |
> |---|---|
> | Umbral | **Por día**, 30 min o más, sobre el valor sin redondear |
> | Redondeo | **Total de la quincena a la hora entera más cercana** (desde la media hora sube). No se trunca; los ajustes los hace Juan a mano |
> | Horas que debe el empleado | **No se descuentan en el cálculo.** El tablero **avisa** y Juan ajusta a mano el número a pagar |
> | "A pagar" | **Un número por persona y por quincena en Supabase.** No se carga en Odoo como `hr.leave` tipo 7 |
> | Utrera (706) y Pedernera (663) | **Cobran** |
> | Coronel (459), 4,25 contra 11,6 | No cambia nada: no cobra |
> | 11 legajos con 0,7 a 0,8 h en el CrossCheck | No se pagaban: los descarta el mínimo de 30 min por día (columna AI del Excel) |

---

## A. Lógica del Excel

### A.1 Hojas

| Hoja | Rol | Filas | Origen de los datos |
|---|---|---|---|
| TENER EN CUENTA | Instructivo del proceso | 20 | Texto |
| BASE DE DATOS | Una fila por persona y por día, del CrossCheck | 3.386 | **Pegado** del reporte "Asistencia > Detalle de asistencia". La columna AC tiene fórmula |
| SABADOS | Fichadas de sábado | 110 (vacía en la 2Q) | **Pegado** del reporte "Detalle de excepciones", filtrado por *Overtime*, en dos partes. F a K tienen fórmulas |
| PRUEBA - SABADOS | Versión de prueba de SABADOS, con datos de agosto | 110 | Pegado y fórmulas. **La matriz no la usa**, salvo la columna AH, que está rota |
| NOVIEMBRE 2026 | Matriz de persona por día y totales | 123 legajos | Fórmulas. A, B y C son la nómina, tipeada a mano |

### A.2 Columnas que intervienen

**BASE DE DATOS** (datos del CrossCheck):

| Col. | Nombre | Tipo | Uso |
|---|---|---|---|
| C | ID de usuario | Dato (legajo) | Clave del cruce |
| E | Fecha | Dato | Día |
| H | Horario de salida | Dato (14:18 fijo) | Cierre del turno |
| J | Entrada | Dato | Solo se mira si está vacía |
| K | Salida | Dato | Última salida del día |
| AC | diferencia | **Fórmula** `=IF(J2="",0,K2-H2)` | Si no hay entrada, 0. Si hay, salida − 14:18. **Puede dar negativo** cuando la salida es antes de las 14:18 |

**SABADOS:**

| Col. | Fórmula | En palabras |
|---|---|---|
| F | `=MID(E2,1,10)` | La fecha, sacada del texto de la entrada |
| H | `=MID(G2,11,10)` | La hora de salida |
| J | Constante 06:00 | La entrada **se toma siempre como 6:00**, no la real. En PRUEBA - SABADOS, J es la entrada real: `=TIME(HOUR(E2),…)`. Ver pregunta 66 |
| I | `=H2-J2` | Horas del sábado = salida − 6:00 |

**NOVIEMBRE 2026:**

| Col. | Nombre | Tipo | Fórmula | En palabras |
|---|---|---|---|---|
| A, B, C | ID, Nombre, Centro de costo | Manual | — | Nómina. Los encabezados de B y C están invertidos |
| D a R | 16/11 a 30/11 | Fórmula | `=SUMIFS('BASE DE DATOS'!$AC:$AC; …$C:$C; $A2; …$E:$E; D$1) + SUMIFS(SABADOS!$I:$I; SABADOS!$C:$C; $A2; SABADOS!$F:$F; D$1)` | Tiempo extra del día: lo del CrossCheck más lo del sábado |
| S a AG | Días 31 a 45 (sin fecha) | Fórmula | Igual | Quedan en 0 |
| AH | Columna suelta | Fórmula | `…$A$34; …#REF!` | **Rota** (`#REF!`). Hoy no suma porque da 0 o error. No se migra |
| AJ1 | Umbral | Constante | `0:30:00` | Mínimo por día |
| AI | TOTAL | **Fórmula matricial** | `=SUM(IF(D2:AH2>=$AJ$1; D2:AH2))` | Suma solo los días con 30 min o más. Los negativos y los menores a 30 min quedan afuera |
| AJ | Horas | Fórmula | `=AI2*24` | Pasa de tiempo a horas decimales |
| AK | "CRITERIO A DEFINIR" | Fórmula o manual | `=INT(AJ2)`, o 0 tipeado | **Trunca.** En las excepciones se tipea 0 |

### A.3 Lo que se pagaría con este Excel en la 2Q nov (AK)

60 h en total. Ceros tipeados a mano: Coronel 459, Girón 664, Angulo 573, Bischoff 366, Francone 629, Caamaño 713, **Ostertag 640** y Grande 740. Truncados (con la regla nueva cambian):

| Legajo | AJ | AK (INT) | Regla nueva |
|---|---|---|---|
| 482 Rossi | 11,92 | 11 | 12 |
| 74 Usandivares | 8,75 | 8 | 9 |
| 728 Pogolotti | 5,60 | 5 | 6 |
| 738 Monges | 1,51 | 1 | 2 |
| 701 Peyrano | 0,97 | 0 | 1 (ver pregunta 65) |

---

## B. Reglas a implementar (funciones puras)

Todo se calcula en **segundos enteros**. Recién al final se pasa a horas, para no caer en errores de coma flotante en los bordes (30:00 min y x,5 h). Las horas son de Argentina: `check_in` y `check_out` de Odoo están en UTC. Las 14:18 ART son las 17:18 UTC. El día de una fichada es la fecha **en Argentina** del `check_in`.

### B.1 `tipoDia(fecha, feriados): 'habil' | 'sabado' | 'domingo' | 'feriado'`

Feriado = `resource.calendar.leaves` global del calendario 3. En la 2Q nov: **23/11**.

### B.2 `tiempoExtraDia(fichadasDelDia, tipoDia): { segundos, motivo }`

| Caso | Regla |
|---|---|
| Hábil | `max(0, últimaSalida − 14:18)`. La entrada temprana no suma. **No se descuenta la llegada tarde** (la sección D lo marca con un aviso) |
| Sábado, domingo o feriado | Suma de `check_out − check_in` de todos los registros del día. Si la entrada es antes de las 6:00, ver la pregunta 66 |
| Varios registros en el día | Hábil: la **última** salida. Fin de semana o feriado: la suma de los tramos |
| Registro sin salida | 0 y error "fichada sin salida" |
| Salida exactamente a las **14:18:00** en sábado, domingo o feriado | 0 y error que bloquea (pregunta 67). En día hábil da 0 igual |
| Salida en otro día que la entrada | 0 y error |

**Difiere de lo que ya existe:** `horasExtraCrudasHs()` usa `min(salida − 14:18; fichado − 8,3 h)` y redondea al cuarto de hora. **No se reutiliza ni se toca.**

**Tests (fichadas reales de Odoo):**

| # | Legajo | Fecha | Entrada | Salida | Esperado | Qué prueba |
|---|---|---|---|---|---|---|
| T1 | 418 Dotta | 20/11 (vie) | 05:41:57 | 16:50:08 | 2:32:08 = **2,5356 h** | Regla base. Llegar antes no suma |
| T2 | 482 Rossi | 30/11 (lun) | 06:06:40 | 15:55:18 | **1,6217 h** y aviso "llegó 6,7 min tarde" | No descuenta la llegada tarde |
| T3 | 482 Rossi | 25/11 | 05:59:25 | 14:31:57 | 0,2325 h | Menos de 30 min (ver B.3) |
| T4 | 738 Monges | 16/11 | 05:50:07 | 14:48:09 | 30 min 9 s = 0,5025 h | Borde: pasa el mínimo |
| T5 | 740 Grande | 19/11 | 06:54:49 | 14:48:02 | 0,5006 h | Borde. En el CrossCheck da 0,47 y no pasa: diferencia esperada entre relojes |
| T6 | 459 Coronel | 25/11 | 06:02:45 (2 registros) | 15:38:41 | 1,3447 h | Varios registros: última salida |
| T7 | 459 Coronel | 30/11 | 15:30:16 | — | 0 y error | Sin salida |
| T8 | 74 Usandivares | 07/11 (sáb) | 05:56:07 | **14:18:00** | 0 y error | Salida cargada (el CrossCheck da 5,79 h ese sábado) |
| T9 | Sintético | 23/11 (feriado) | 06:00:00 | 12:00:00 | 6,0 h | Feriado: cuenta todo |
| T10 | Sintético | Sábado | 05:50:00 | 11:50:00 | 6,0 h si se cuenta desde la entrada real; 5,83 h si se cuenta desde las 6:00 | **Depende de la pregunta 66** |

### B.3 `cuentaDia(segundos): boolean`

`segundos >= 1800`. Incluye los 30:00 justos (el Excel usa `>=`). Un día que no llega **no suma nada**; uno que llega suma **todo**, no solo lo que pasa de 30 min. Tests: T3 → false; T4 → true.

### B.4 `totalQuincena(dias): { segundos, horasExactas, base }`

`base = floor(horasExactas + 0,5)`, con horasExactas = suma de los días que cuentan, pasada a horas.

| Legajo | Días que cuentan | Horas exactas | Base | Excel AK |
|---|---|---|---|---|
| 418 Dotta | 9 | 15,18 | **15** | 15 |
| 482 Rossi | 7 | 11,93 | **12** | 11 |
| 74 Usandivares | 9 | 8,75 | **9** | 8 |
| 738 Monges | 16/11 y 20/11 | 1,51 | **2** | 1 |
| 701 Peyrano | 20/11 | 0,98 | **1** | 0 |
| 604 Luque | 7 | 12,00 | **12** | 12 |

### B.5 `aplicarExcepcion(base, diasQueCuentan, excepcion, tipoLiquidacion): calculado`

| Excepción | Resultado | Test 2Q nov | Test 1Q nov (pagado) |
|---|---|---|---|
| Ninguna | base | Dotta → 15 | Dotta → 7 |
| `no_cobra` | 0 | Coronel 11,06 → 0; Angulo 3,28 → 0 | Coronel → 0 |
| `solo_sabados` | Se suman solo los sábados, domingos y feriados que cuentan, y se redondea igual | Girón 4,70 (todo hábil) → **0**; Bischoff 3,28 → 0 | Girón: sábado 07/11 con 5,79 h (CrossCheck) → **6** |
| Mensualizado (`tipoLiquidacion = Mensual`) | 0 | Ver pregunta 65 | — |

Las excepciones de hoy:
- `no_cobra`: 459, 268, 573, 713, 740 y 629;
- `solo_sabados`: 664 y 366.

### B.6 `aPagar(calculado, ajuste): { valor, origen }`

Si hay ajuste guardado: el ajuste, con origen `persona`. Si no: el calculado, con origen `calculo`.

Tests de la 1Q nov (ajustes reales de Juan):
- Usandivares: calculado 13, ajuste 12 → 12;
- Monges: calculado 8, ajuste 6 → 6.

Un ajuste mayor que el calculado se puede guardar, pero da aviso.

### B.7 `alertasPersona(...)`

| Código | Nivel | Cuándo | Detalle (texto) |
|---|---|---|---|
| `sin_salida` | **error** | Registro sin `check_out` en la quincena | "Fichada sin salida el dd/mm. Cargala en Horas antes de liquidar." |
| `salida_cargada_finde` | **error** | Salida exactamente a las 14:18:00 en sábado, domingo o feriado | "La salida del sábado dd/mm figura 14:18:00 exacto: no parece fichada real." |
| `cruza_dias` | **error** | `check_out` en otra fecha | "La fichada del dd/mm cierra el dd/mm." |
| `debe_horas` | aviso | La persona tiene llegadas tarde, salidas tempranas o permisos sin goce en la quincena (de `getRrhhQuincena`) **y** horas extras mayores que 0 | "Debe X h en la quincena (llegadas tarde: …). No se descontaron de las horas extras: revisá a pagar." |
| `tarde_y_extra` | aviso | El mismo día llegó tarde y pasó el mínimo | "El dd/mm llegó N min tarde y se quedó hasta las HH:MM." |
| `excepcion_con_horas` | aviso | `no_cobra` o `solo_sabados` con días hábiles que cuentan | "No cobra horas extras y tiene X h fichadas de más. Se descartan salvo que las acredites al banco." |
| `licencia_y_fichada` | aviso | Día con licencia de día completo (R6) y fichada | "Tiene licencia el dd/mm y fichó." |
| `ajuste_mayor` | aviso | a pagar > calculado | "A pagar es mayor que el cálculo." |

**Regla de bloqueo:** con un error sin resolver en la quincena, el botón de pasar a la Planilla (paso 2) queda deshabilitado.

**En la 2Q nov saldrían:**
- `tarde_y_extra`: Rossi (5 días), Pogolotti (5) y Juárez (1). Son de 0,1 a 6,7 min cada uno;
- `sin_salida`: Coronel 30/11;
- `cruza_dias`: Miranda Mario, del 20/11 al 23/11. No tiene legajo en el CrossCheck.

---

## C. Fuentes de datos

| Dato | Fuente | Detalle |
|---|---|---|
| Fichadas | Odoo `hr.attendance` | `employee_id`, `check_in`, `check_out`, `worked_hours`. `searchReadAll` con dominio por `check_in` en UTC, desde el primer día 03:00 UTC hasta el día siguiente al último a las 03:00 UTC. **No usar** `overtime_hours` ni el "Horas extra" nativo de Odoo: en la 2Q da **257,68 h**, porque lo calcula contra el horario e incluye la entrada temprana |
| Feriados | `resource.calendar.leaves` global (calendario 3) | Ya lo lee `getRrhhQuincena` |
| Licencias de día completo y banco acreditado (R6) | `hr.leave` aprobadas y `hr.leave.allocation` del banco (tipo 6) | Reutilizar lo que ya arma `getRrhhQuincena` para `extrasBaseHs` |
| Horas que debe (aviso `debe_horas`) | `getRrhhQuincena`: llegadas tarde, salidas tempranas y sin goce | Solo lectura |
| Convenio y tipo de liquidación | `leerNominaOdoo()` | Mensualizado → 0 |
| Legajo y nombre | `hr.employee` y `legajoNumero()` | Solo para mostrar. La clave es `hr.employee.id` |
| Excepciones | **Supabase** `rrhh_horas_extras_excepciones` (propuesta; la pregunta 62 sigue abierta) | Tabla 1 |
| A pagar | **Supabase** `rrhh_horas_extras_pago` | Tabla 2 |

**Tabla 1: `rrhh_horas_extras_excepciones`.** La carga RRHH desde la pestaña, cuando cambia.

| Columna | Tipo | Nota |
|---|---|---|
| `empleado_id` | int, PK | `hr.employee.id` |
| `tipo` | text | `'no_cobra'` o `'solo_sabados'` |
| `motivo` | text | Opcional ("administrativo", "por acuerdo"…) |
| `cargado_por`, `cargado_en` | text, timestamptz | — |

Carga inicial (la hace Juan desde la pantalla, no un script):
- `no_cobra`: 459, 268, 573, 713, 740 y 629;
- `solo_sabados`: 664 y 366.

**Tabla 2: `rrhh_horas_extras_pago`.** La carga RRHH en cada quincena, solo cuando ajusta.

| Columna | Tipo | Nota |
|---|---|---|
| `desde`, `hasta` | date | Quincena. PK junto con `empleado_id` |
| `empleado_id` | int | `hr.employee.id` |
| `a_pagar` | numeric(5,1) | El ajuste. Si no hay fila, a pagar = calculado |
| `calculado_al_guardar` | numeric(6,2) | Para ver después si el cálculo cambió |
| `motivo` | text | Obligatorio al ajustar ("cambió un permiso por horas extras") |
| `cargado_por`, `cargado_en` | — | — |

Las dos tablas llevan RLS default-deny, `revoke all from anon, authenticated` y `grant all to service_role`. La lectura es tolerante: si la tabla no existe, la pestaña muestra el cálculo sin excepciones y avisa arriba. **Nada se escribe en Odoo.** La acción "Acreditar al banco" que ya existe en Horas sigue siendo el único camino al banco.

---

## D. Pantalla

**Ubicación:** RRHH > **Horas extras** (`slug: 'horas-extras'`), entre Horas y Planilla. La ven todos los que tienen el área RRHH. **Editar** requiere `puedeAdministrarRrhh`.

**Arriba:**
- selector de quincena (`ultimasQuincenas()`);
- `LastUpdated` y "Sincronizar con Odoo";
- botón "Descargar Excel".

**KPIs:**

| KPI | Hover |
|---|---|
| Horas a pagar (quincena) | "Suma de 'a pagar' de todos. Es lo que va al código 15 de la EXPORTA." |
| Horas calculadas | "Suma de 'Calculado' (después de excepciones). Si difiere de 'a pagar', hay ajustes manuales." |
| Personas con horas extras | "Cantidad de personas con 'a pagar' mayor que 0." |
| Quincena anterior | "Horas a pagar de la quincena anterior, para comparar." |
| Errores / avisos | "Errores que bloquean el pase a la Planilla y avisos para revisar." Al hacer clic, filtra |

**Tabla (una fila por persona con alguna fichada de más, excepción o ajuste):**

| Columna | Edita | Hover |
|---|---|---|
| Legajo, Nombre, Sector | — | "Sale de Odoo." |
| Días que cuentan | — | "Días con 30 min o más de tiempo extra." |
| Horas exactas | — | "Suma de esos días. Hábil: salida − 14:18. Sábado, domingo y feriado: todo lo trabajado." |
| Base | — | "Horas exactas redondeadas a la hora más cercana (desde la media hora sube)." |
| Excepción | Sí (RRHH): desplegable "—" / "No cobra" / "Solo sábados" | "Atributo del legajo. Se guarda para las próximas quincenas." Si es mensualizado: "Mensualizado: no cobra (Odoo)", no editable |
| Calculado | — | "Base después de aplicar la excepción." |
| **A pagar** | **Sí (RRHH)** | "Lo que se liquida. Si no lo tocás, es igual a Calculado." Si fue ajustado: subrayado `brand-400`, y el hover dice "Ajustado por X el dd/mm hh:mm. Calculado al guardar: N. Motivo: …" |
| Diferencia | — | "A pagar − Calculado." |
| Alertas | — | Ícono por nivel, con el detalle en palabras |

**Detalle al hacer clic (la matriz de BASE HORAS EXTRAS para una persona):**
- una fila por día de la quincena: fecha, tipo de día, entrada, salida, cantidad de registros, tiempo extra en hh:mm y en horas, si cuenta (✓/✗) y el motivo cuando no cuenta ("menos de 30 min", "salida antes de 14:18", "licencia", "banco");
- pie: suma, redondeo, excepción y a pagar.

**Descarga a Excel (exceljs, import dinámico):**
- **hoja 1:** la matriz de persona por día en horas decimales, con TOTAL, Base, Calculado y A pagar, igual que NOVIEMBRE 2026, para comparar con el Excel mientras dure la transición;
- **hoja 2:** el detalle de las fichadas.

**Paso 2 (aparte y con aviso):** la columna I de la Planilla y el código 15 de la EXPORTA leen "a pagar" de esta pestaña. Mientras tanto, la Planilla sigue igual.

---

## E. Archivos

| Acción | Archivo | Qué contiene |
|---|---|---|
| Crear | `src/lib/rrhh-horas-extras-reglas.ts` | Funciones puras de B.1 a B.7 |
| Crear | `src/lib/rrhh-horas-extras-reglas.test.ts` | Tests T1 a T10 y las tablas de B.4 y B.5 |
| Crear | `src/lib/odoo/rrhh-horas-extras.ts` | `getRrhhHorasExtras(desde, hasta): HorasExtrasResult`. Lee `hr.attendance` y reutiliza `getRrhhQuincena` y `leerNominaOdoo` |
| Crear | `src/lib/supabase/rrhh-horas-extras.ts` + `docs/rrhh-horas-extras.sql` | Las dos tablas, con el patrón de `rrhh-planilla-parametros.ts` |
| Crear | `src/pages/api/rrhh-horas-extras.ts` | `GET ?desde&hasta[&refresh=1]` |
| Crear | `src/pages/api/rrhh-horas-extras-pago.ts` y `rrhh-horas-extras-excepciones.ts` | `POST` con zod y chequeo de `puedeAdministrarRrhh` en el servidor (403) |
| Crear | `src/components/rrhh/HorasExtrasTab.astro`, `HorasExtrasApp.tsx`, `horas-extras-excel.ts` | Pantalla y descarga |
| Modificar | `src/lib/areas.config.ts`, `src/pages/[area]/[tab].astro` | Registro y ruteo |
| Paso 2 | `src/lib/rrhh-planilla.ts` | Columna I = a pagar |
| **No tocar** | `rrhh-horas-extra.ts` (`extraRedondeadaHs`, `horasExtraCrudasHs`), `extrasBaseHs` y `TIPO_HORAS_EXTRA` | Novedades, historial y quincena siguen como están |

**Se reutiliza:**
- `getRrhhQuincena`, `leerNominaOdoo`, `legajoNumero` y `OFFSET_ARG_MS`;
- `ultimasQuincenas`, `Tip`, `ThOrden`/`useOrden`, `LastUpdated`;
- el patrón de `banco-excel.ts` y el de `rrhh-planilla-parametros.ts`.

---

## F. Cómo validar

**Período:** 2Q nov (16 al 30/11), con las fichadas de Odoo del export, contra la hoja NOVIEMBRE 2026 de `_HORAS_EXTRAS_QUINCENA_MES.xlsx`.

**Resultado de la verificación hecha con este plan** (reglas B.2 a B.4 sobre el export de Odoo):

| Control | Resultado |
|---|---|
| Horas exactas por persona (contra AJ) | **17 de 19** legajos iguales (± 0,02 h) |
| Diferencias esperadas | Coronel 459: falta el 27/11 en Odoo, el 30/11 no tiene salida y el 25/11 tiene dos registros (no cobra). Grande 740: 19/11, 0,50 contra 0,47 (no cobra) |
| Solo en Odoo | Ambrosino 744: 3,47 h. No está en el Excel (pregunta 65) |
| Total de horas exactas | 98,65 (tablero) contra 96,53 (Excel) |
| Total a pagar | **70 h** contra **60 h** del Excel. La diferencia: +5 por redondear en vez de truncar (482, 74, 728, 738 y 701), +2 de Ostertag 640 (en el Excel, 0 a mano) y +3 de Ambrosino 744. **Si en la pregunta 65 se define que 640, 701 y 744 no cobran, son 64 h** |

**Lo que tiene que cuadrar:**
1. Las horas exactas por persona, con una diferencia de ± 0,05 h, salvo los casos de arriba.
2. El calculado, igual a la columna "Regla nueva" de A.3.
3. Los tests de B en verde.

**1Q nov:** **no sirve para validar con Odoo.** El paralelo empezó en la 2Q: en la 1Q faltan días (Argüello 24 y Medina 733 dan 0 en Odoo; Juárez 703 da 1,98 contra 7,78 y Pogolotti 728, 1,02 contra 6,83) y el sábado 07/11 tiene seis salidas cargadas a las 14:18:00. Los casos de la 1Q quedan como tests de reglas sobre totales (B.5 y B.6), no de fichadas.

**1Q dic:** se valida en paralelo contra el reporte HS EXTRAS del CrossCheck (pregunta 64). Recién ahí se apaga el Excel.

---

## G. Preguntas abiertas

Siguen la numeración del pedido del módulo (60 a 64 abiertas).

| # | Pregunta | Contesta | Bloquea |
|---|---|---|---|
| 60 | (Sigue abierta) ¿El kiosco de Odoo registra bien los sábados? En la 1Q, el 07/11 las seis salidas figuran 14:18:00 y no coinciden con el CrossCheck (Usandivares 8,36 contra 5,79 h) | Sistemas | B.2 sábado y T8 |
| 61 | (Sigue abierta) "A pagar" en Supabase con el esquema de la tabla 2 | Sistemas | C, tabla 2 |
| 62 | (Sigue abierta) Excepciones en Supabase (tabla 1, recomendado) o en Odoo Studio | Sistemas | C, tabla 1 |
| 63 | (Sigue abierta) ¿Llega para la 1Q dic? | Sistemas | Todo |
| 64 | (Sigue abierta) Vista de comparación con el CrossCheck por persona en la transición | Sistemas | F |
| 65 | **Ostertag 640, Peyrano 701 y Ambrosino 744:** ¿cobran? En la 2Q, 640 tiene 0 tipeado a mano, 701 da 0 por truncar y 744 no figura en el Excel. ¿Son mensualizados o "no cobra"? Si es por mensualizado, ¿el criterio es `tipo de liquidación = Mensual` en Odoo? | Juan | B.5 y F (70 o 64 h) |
| 66 | **Sábados:** ¿se cuentan desde la entrada real o desde las 6:00? La hoja SABADOS usa 6:00 fijo y PRUEBA - SABADOS, la entrada real. En días hábiles, llegar antes no suma | Juan | B.2 sábado y T10 |
| 67 | **Salidas de 14:18:00 exacto:** ¿de dónde salen? ¿Cierre automático de Odoo, carga manual o corrección desde Horas? (2Q: 685 el 30/11, 482 el 26/11, 741 tres días; 1Q: los seis del sábado 07/11). En sábado se propone error que bloquea | Sistemas (origen) y Juan (criterio) | B.2 y B.7 |
| 68 | **Licencia por horas y horas extras el mismo día** (por ejemplo, un trámite a la mañana y quedarse a la tarde): ¿cuenta la salida − 14:18 o se descuenta la licencia? Hoy el plan lo cuenta | Juan | B.2 |
| 69 | **Cierre de la quincena:** una vez que se pasa a la Planilla y se sube la EXPORTA, ¿"a pagar" se bloquea o se puede seguir editando con aviso? | Juan y Sistemas | D y paso 2 |

**Lo que no se pudo verificar con el Excel:**
- los feriados trabajados (nadie fichó el 23/11);
- los domingos;
- los sábados con fichadas reales de Odoo (la 2Q no tiene ninguno).

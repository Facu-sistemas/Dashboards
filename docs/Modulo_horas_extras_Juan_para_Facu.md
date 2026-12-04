# Módulo de horas extras: pedido de RRHH

**Para:** Facu (Sistemas). **De:** Juan (RRHH). 01/12/2026.
**Objetivo:** que el tablero calcule las horas extras y se liquiden desde ahí a partir de la **1Q de diciembre**. Reemplaza los reportes del CrossCheck que hoy se pegan en la hoja BASE HORAS EXTRAS.
**Cómo seguimos:** respondé en `Modulo_horas_extras_respuesta_Facu.md`. Para cada punto, poné si está claro, si se puede y para cuándo. Las preguntas van numeradas desde la **60**.

> **Cambia lo que habíamos acordado:** "horas extras a pagar" **ya no se carga en Odoo** como ausencia tipo "Horas extra", una por persona y por día. Ahora es **un número por persona y por quincena**, editable en el tablero. El tablero no escribe nada en Odoo por las horas extras.

---

## 1. Cómo se hace hoy

1. Del CrossCheck se baja el reporte diario **HS EXTRAS**: una fila por persona y por día, con entrada, salida y "Tiempo extra", que ya se cuenta **desde las 14:18**.
2. Se pega en **BASE HORAS EXTRAS** como una matriz de persona por día de la quincena.
3. **TOTAL** suma solo los días con **30 minutos o más** de tiempo extra. Un día con menos no suma nada.
4. El total se **redondea a horas enteras, al más cercano** (12,6 → 13).
5. **"CRITERIO A DEFINIR"**: Juan revisa y pone el número final que se paga. Ese número va a la planilla y al código 15 de la EXPORTA.

---

## 2. Reglas del cálculo (base)

| # | Regla |
|---|---|
| R1 | **Días hábiles:** tiempo extra = salida − 14:18. Llegar antes de las 06:00 **no suma.** Quien llegó tarde y se quedó para compensar no genera horas extras: es una novedad de "Cambio de horario", como ya funciona |
| R2 | **Sábados, domingos y feriados:** **todo el tiempo trabajado** es hora extra |
| R3 | **Mínimo por día: 30 minutos.** Si un día no llega, ese día no suma nada. Si llega, suma **todo** el tiempo |
| R4 | **Total de la quincena:** se suman los días que pasan el mínimo y el total se **redondea a hora entera, al más cercano** (desde la media hora sube) |
| R5 | Todas las horas extras se pagan al 50% (código 15). No hay horas extras al 100% |
| R6 | Los días con licencia de día completo, o con las horas ya acreditadas al banco, no generan horas extras |

---

## 3. Excepciones (atributos del legajo, editables por RRHH)

| Excepción | Legajos hoy |
|---|---|
| **No cobran nunca** | Coronel (459), Bergero (268), Angulo (573), Caamaño (713), Grande (740), Francone (629) |
| **Solo los sábados:** los días hábiles no suman | Girón (664), Bischoff (366) |
| **Mensualizados no cobran** | Todo el personal fuera de convenio |

Que sean **atributos del legajo** que RRHH pueda cambiar, no una lista fija en el código.

**Cobran normalmente:** Utrera (706) y Pedernera (663).

---

## 4. "A pagar": un número por persona

- El tablero muestra la **base** de cada persona (R1 a R4 con las excepciones) y al lado un **número editable: "a pagar"**.
- Si Juan no lo toca, a pagar = base.
- Si lo cambia, queda **marcado** como en los parámetros de la Planilla (subrayado), con **quién y cuándo** lo cambió y el valor de la base, para comparar.
- **Ejemplos de ajuste manual** (por eso tiene que ser editable):
  - Usandivares: la base da 13 y se pagan 12;
  - alguien que **cambió un permiso por horas extras** (Monges en la 1Q nov: se le pagó solo el sábado).
- El **código 15 de la EXPORTA** y la columna de horas extras de la Planilla llevan **a pagar**.
- Guardado en **Supabase**, como los parámetros de la quincena.

## 5. Horas de más que no se pagan

- **Por defecto, se descartan:** no se pagan ni se acreditan.
- Si Juan quiere, las **acredita al banco** con la acción que ya existe ("Acreditar al banco"). No hay acreditación automática.

## 6. Qué tiene que mostrar la pantalla

1. **Por persona:**
   - base de la quincena;
   - a pagar;
   - excepción aplicada;
   - diferencia entre base y a pagar.
2. **Al hacer clic en una persona, el detalle por día:** fecha, entrada, salida, tiempo extra del día, si pasó el mínimo de 30 minutos y si es sábado, domingo o feriado. Es la matriz de BASE HORAS EXTRAS, para controlar.
3. **Avisos:**
   - excepción "no cobra" con horas fichadas de más;
   - a pagar mayor que la base;
   - días con licencia y fichada.
4. **Total de la quincena** y comparación con la quincena anterior.
5. **Descarga a Excel** con la matriz por día (para controlar mientras dure la transición).

---

## 7. Casos de prueba: 1Q nov 2026 (lo que se pagó)

| Legajo | Nombre | Total (h) | Redondeo R4 | Se pagó | Por qué |
|---|---|---|---|---|---|
| 74 | Usandivares | 12,61 (5,79 en sábado) | 13 | 12 | Ajuste manual |
| 730 | López C. A. | 8,12 | 8 | 8 | Regla |
| 418 | Dotta | 7,47 | 7 | 7 | Regla |
| 604 | Luque | 7,44 | 7 | 7 | Regla |
| 703 | Juárez | 7,78 | 8 | 7 | Ajuste manual |
| 728 | Pogolotti | 6,83 | 7 | 7 | Regla |
| 632 | Luna S. | 5,88 | 6 | 6 | Regla |
| 482 | Rossi | 5,87 | 6 | 6 | Regla |
| 664 | Girón | 8,41 (5,79 en sábado) | — | 6 | Solo sábados: round(5,79) = 6 |
| 366 | Bischoff | 7,46 (5,80 en sábado) | — | 6 | Solo sábados |
| 24 | Argüello G. | 5,80 | 6 | 6 | Regla |
| 738 | Monges | 7,82 | 8 | 6 | Ajuste manual (cambió un permiso por horas extras) |
| 733 | Medina | 5,00 | 5 | 5 | Regla |
| 675 | Viva | 4,81 | 5 | 5 | Regla |
| 406 / 432 | Zapata / Coll | 1,00 / 0,99 | 1 / 1 | 1 / 1 | Regla |
| 706 / 663 | Utrera / Pedernera | 0,56 / 0,51 | 1 / 1 | 0 / 0 | En la 1Q se les pagó 0; desde ahora cobran |
| 459, 573, 713, 629, 268, 740 | No cobran | — | — | 0 | Excepción |

La base del tablero tiene que dar la columna **"Redondeo R4"**, y con las excepciones aplicadas, la de **"Se pagó"**, salvo los ajustes manuales.

**Ojo con la base de hoy del tablero:** en la 2Q nov da 86,25 h contra 64,38 del CrossCheck. Hoy redondea por día al cuarto de hora y no aplica las excepciones. Con R3, R4 y las excepciones tendría que acercarse.

---

## 8. Preguntas

60. **Sábados:** ¿el kiosco de Odoo registra las fichadas de los sábados igual que las de los días hábiles? En el CrossCheck, el reporte diario de horas extras de la 2Q nov no trae ningún sábado, y en la 1Q nov sí había (por ejemplo, el 07/11).
61. ¿Podés guardar "a pagar" por persona y por quincena en Supabase, con el mismo esquema que los parámetros de la quincena?
62. ¿Las excepciones (no cobra, solo sábados) las ponés como atributo en Odoo (Studio) o en Supabase? Lo importante es que RRHH las pueda editar.
63. ¿Llegás para la **1Q dic** (liquidación a mediados de diciembre)? Si no llegás, esa quincena va otra vez con el CrossCheck.
64. Mientras dure la transición, ¿podés sumar una vista que compare la base del tablero con el reporte HS EXTRAS del CrossCheck, por persona?

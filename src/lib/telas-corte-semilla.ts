/**
 * Cortes de tela que hay en stock de modelos archivados, que hace mucho no salen o que no existen en Odoo: la lista que se llevaba en la
 * planilla «Sillones» (Producto · Tela · Cantidad · Estado), cargada tal cual. Es solo el punto de partida: lo que se edita en la web
 * (cantidades, altas, bajas) se guarda en Supabase y pisa esta lista. Una fila repetida en la planilla («PULLMAN … ALPHA 71») se unió sumando.
 *
 * estado: ok = el producto y la tela están en Odoo · tela = la tela no está en Odoo · producto = el producto no existe en Odoo (hay que crearlo) ·
 * configuracion = Odoo no encuentra esa configuración · confirmar = hay un producto parecido, falta confirmar que sea el mismo.
 */
export type EstadoCorte = 'ok' | 'tela' | 'producto' | 'configuracion' | 'confirmar';

export interface CorteTela {
  id: string;
  /** Nombre del producto como figura en Odoo: «MODELO - TELA». */
  producto: string;
  tela: string;
  /** Cortes (juegos de tela ya cortada) que hay en stock. */
  cantidad: number;
  estado: EstadoCorte;
  /** Lo que decía la planilla en la columna Estado, si no era «OK». */
  nota: string;
}

export const CORTES_SEMILLA: CorteTela[] = [
 {
  "id": "t001",
  "producto": "ALASKA POLTRONA 1 CPO - PANA RIFF NEGRA",
  "tela": "PANA RIFF NEGRA",
  "cantidad": 2,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t002",
  "producto": "AVRIL 1 CPO - CUEROTEX ELEFANTE",
  "tela": "Cuerotex Elefante",
  "cantidad": 2,
  "estado": "tela",
  "nota": "Tela no está en Odoo"
 },
 {
  "id": "t003",
  "producto": "AVRIL 1 CPO - TC SUNNY MASTIC",
  "tela": "TC Sunny Mastic",
  "cantidad": 2,
  "estado": "tela",
  "nota": "Tela no está en Odoo (TC Sunny Mastic no existe en Odoo; existe SHOT MASTIC)"
 },
 {
  "id": "t004",
  "producto": "AVRIL SOFA 1 CPO (STD) - FLOYD 21/39/024 STEEL",
  "tela": "FLOYD 21/39/024 STEEL",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t005",
  "producto": "AVRIL SOFA 1 CPO (STD) - MILANO 74",
  "tela": "MILANO 74",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t006",
  "producto": "AVRIL SOFA 1 CPO (STD) - PANA RIFF NEGRA",
  "tela": "PANA RIFF NEGRA",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t007",
  "producto": "AVRIL SOFA 1 CPO (STD) - PANA RIFF VISON",
  "tela": "PANA RIFF VISON",
  "cantidad": 2,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t008",
  "producto": "BENETON RINCONERO - CUERO SILK / STIK #1",
  "tela": "CUERO SILK / STIK #1",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t009",
  "producto": "BERLIN SOFA 1 CPO (STD) - MILANO 10",
  "tela": "MILANO 10",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t010",
  "producto": "DOMI SOFÁ 1 CPO - AMARILLO",
  "tela": "LIO AMARILLO",
  "cantidad": 4,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t011",
  "producto": "DOMI SOFÁ 1 CPO - BEIGE",
  "tela": "LIO BEIGE",
  "cantidad": 2,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t012",
  "producto": "DOMI SOFÁ 1 CPO - GRIS",
  "tela": "LIO GRIS",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t013",
  "producto": "DOMI SOFÁ 1 CPO - VERDE",
  "tela": "LIO VERDE",
  "cantidad": 3,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t014",
  "producto": "DONATO RINCONERO ALMOHADON FIJO - ALPHA 71",
  "tela": "ALPHA 71",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t015",
  "producto": "DONATO RINCONERO ALMOHADON FIJO - ALPHA 78",
  "tela": "ALPHA 78",
  "cantidad": 2,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t016",
  "producto": "DONATO RINCONERO ALMOHADON FIJO - CUERO SILK / STIK #7",
  "tela": "CUERO SILK / STIK #7",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t017",
  "producto": "DONATO RINCONERO ALMOHADON FIJO - FLOYD 21/39/023 BEIGE",
  "tela": "FLOYD 21/39/023 BEIGE",
  "cantidad": 1,
  "estado": "confirmar",
  "nota": "Confirmar: en Odoo también existe DONATO MODULAR RINCONERO - FLOYD 21/39/023 BEIGE (no es lo mismo)"
 },
 {
  "id": "t018",
  "producto": "DONATO RINCONERO ALMOHADON FIJO - MILANO 34",
  "tela": "MILANO 34",
  "cantidad": 2,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (ni Almohadón Fijo ni Modular con Milano 34)"
 },
 {
  "id": "t019",
  "producto": "DONATO RINCONERO ALMOHADON FIJO - MILANO 54",
  "tela": "Milano 54",
  "cantidad": 1,
  "estado": "tela",
  "nota": "Tela no está en Odoo (Milano 54 no existe en Odoo; existen 34, 50 y 51)"
 },
 {
  "id": "t020",
  "producto": "DONATO RINCONERO ALMOHADON FIJO - ORION 59",
  "tela": "Orion 59",
  "cantidad": 2,
  "estado": "tela",
  "nota": "Tela no está en Odoo (Orion 59 no existe en Odoo; existen Orion 51 y 54)"
 },
 {
  "id": "t021",
  "producto": "DUBAI RINCONERO - DENSE HERMES 18#",
  "tela": "DENSE HERMES 18#",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t022",
  "producto": "ECLIPSE SOFA 1/2 CPO (STD) - CUERO SILK / STIK #1",
  "tela": "CUERO SILK / STIK #1",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t023",
  "producto": "LEXUS RINCONERO 2 CPO (-29) - CUEROTEX GREY 21/20/026",
  "tela": "CUEROTEX GREY",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t024",
  "producto": "LIMAY SOFA 2 CPO (+74) - MILANO 73",
  "tela": "MILANO 73",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t025",
  "producto": "LIMAY SOFA 3 CPO (+97) - MILANO 51",
  "tela": "MILANO 51",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t026",
  "producto": "LIMAY SOFÁ 1/3 CPOS - FLOYD AZUL",
  "tela": "Floyd IVORY",
  "cantidad": 1,
  "estado": "configuracion",
  "nota": "Configuración no encontrada (Floyd Azul no existe en Odoo; existe FLOYD INDIGO)"
 },
 {
  "id": "t027",
  "producto": "LOAN PUFF - NASHVILLE 73",
  "tela": "Nashville 73",
  "cantidad": 1,
  "estado": "configuracion",
  "nota": "Configuración no encontrada (Nashville no existe en Odoo)"
 },
 {
  "id": "t028",
  "producto": "LOAN RINCONERO - CUERO SILK / STIK #5",
  "tela": "CUERO SILK / STIK #5",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t029",
  "producto": "LUXOR SOFA 1/3 CPO (STD) - PANA RIFF BEIGE",
  "tela": "PANA RIFF BEIGE",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t030",
  "producto": "LUXOR SOFÁ 1/3 CPOS - CAMBRIDGE PLATA",
  "tela": "Cambridge Plata",
  "cantidad": 2,
  "estado": "tela",
  "nota": "Tela no está en Odoo (Cambridge Plata no existe en Odoo)"
 },
 {
  "id": "t031",
  "producto": "MADRID SOFA 2 CPO (+51) - PANA RIFF GRIS OSCURO",
  "tela": "PANA RIFF GRIS OSCURO",
  "cantidad": 2,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t032",
  "producto": "MAREA HORIZONTAL 1 CPO - DENSE HERMES 13#",
  "tela": "DENSE HERMES 13#",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t033",
  "producto": "MAREA SOFA 2/3 CPO (2 MOD) - CUERO SILK / STIK #6",
  "tela": "CUERO SILK / STIK #6",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t034",
  "producto": "MISSANA RINCONERO - MILANO 52",
  "tela": "Milano 52",
  "cantidad": 1,
  "estado": "tela",
  "nota": "Tela no está en Odoo (Milano 52 no existe en Odoo; existen 50 y 51)"
 },
 {
  "id": "t035",
  "producto": "MISSANA SOFA 2 CPO (-20) - ALPHA 34",
  "tela": "ALPHA 34",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t036",
  "producto": "MISSANA SOFA 2/3 CPO (STD) - SHOT ANTIQUE",
  "tela": "SHOT ANTIQUE",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t037",
  "producto": "MISSANA SOFÁ 2/3 CPOS - ALPHA 58",
  "tela": "Alpha 58",
  "cantidad": 1,
  "estado": "tela",
  "nota": "Tela no está en Odoo (Alpha 58 no existe en Odoo; existen Alpha 51, 71, 78)"
 },
 {
  "id": "t038",
  "producto": "MOVEX SOFA 2/3 CPO (STD) - FLOYD 21/39/022 VISON",
  "tela": "FLOYD 21/39/022 VISON",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t039",
  "producto": "MOVEX SOFA 3/4 CPO (+33) - FLOYD 21/39/022 VISON",
  "tela": "FLOYD 21/39/022 VISON",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t040",
  "producto": "MUNICH SOFA 1/3 CPO (STD) - PANA RIFF SEPIA",
  "tela": "PANA RIFF SEPIA",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t041",
  "producto": "NINA PUFF - FLOYD BEIGE",
  "tela": "Floyd Beige",
  "cantidad": 5,
  "estado": "configuracion",
  "nota": "Configuración no encontrada"
 },
 {
  "id": "t042",
  "producto": "NINA PUFF - FLOYD GRAPHITE",
  "tela": "Floyd Graphite",
  "cantidad": 7,
  "estado": "configuracion",
  "nota": "Configuración no encontrada"
 },
 {
  "id": "t043",
  "producto": "NINA PUFF - FLOYD SKY",
  "tela": "Floyd Sky",
  "cantidad": 9,
  "estado": "configuracion",
  "nota": "Configuración no encontrada"
 },
 {
  "id": "t044",
  "producto": "ONIX BUTACON - CUEROTEX STONE",
  "tela": "CUEROTEX STONE",
  "cantidad": 4,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t045",
  "producto": "ONIX ESQUINA - CUEROTEX STONE",
  "tela": "CUEROTEX STONE",
  "cantidad": 2,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t046",
  "producto": "ONIX HORIZONTAL 1 CPO - FLOYD 21/39/021 GRAPHITE",
  "tela": "FLOYD 21/39/021 GRAPHITE",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t047",
  "producto": "ONIX HORIZONTAL 1 CPO - FLOYD 21/39/023 BEIGE",
  "tela": "FLOYD 21/39/023 BEIGE",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t048",
  "producto": "ONIX RINCONERO 2 CPO - BOUCLE LENNY CLOUDY",
  "tela": "BOUCLE LENNY CLOUDY",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t049",
  "producto": "ONIX RINCONERO 2 CPO - FLOYD 21/39/021 GRAPHITE",
  "tela": "FLOYD 21/39/021 GRAPHITE",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t050",
  "producto": "ONIX RINCONERO 2 CPO INV - FLOYD 21/39/023 BEIGE",
  "tela": "FLOYD 21/39/023 BEIGE",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t051",
  "producto": "ONIX RINCONERO 3 CPO - CUERO SILK / STIK #4",
  "tela": "CUERO SILK / STIK #4",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t052",
  "producto": "ONIX RINCONERO 3 CPO - CUEROTEX BEIGE 21/20/024",
  "tela": "CUEROTEX BEIGE",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t053",
  "producto": "ONIX RINCONERO 3 CPO - CUEROTEX STONE 21/20/030",
  "tela": "CUEROTEX STONE",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t054",
  "producto": "ONIX RINCONERO 3 CPO - SHOT ONYX",
  "tela": "SHOT ONYX",
  "cantidad": 2,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t055",
  "producto": "ONIX RINCONERO 3 CPO INV - CUERO SILK / STIK #8",
  "tela": "CUERO SILK / STIK #8",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t056",
  "producto": "ONIX RINCONERO 3 CPO INV - FLOYD 21/39/022 VISON",
  "tela": "FLOYD 21/39/022 VISON",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t057",
  "producto": "ONIX SOFA 1 CPO (-76) - CUEROTEX SAND 21/20/031",
  "tela": "CUEROTEX SAND 21/20/031",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t058",
  "producto": "ONIX SOFA 1 CPO (-76) - FORM / GIVENCHY 8#",
  "tela": "FORM / GIVENCHY 8#",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t059",
  "producto": "ONIX SOFA 2 CPO (-29) - MILANO 51",
  "tela": "MILANO 51",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t060",
  "producto": "ONIX SOFA 2 CPO (-29) - SHOT ONYX",
  "tela": "SHOT ONYX",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t061",
  "producto": "ONIX SOFA 2/3 CPO (STD) - ALPHA 34",
  "tela": "ALPHA 34",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t062",
  "producto": "ONIX SOFA 2/3 CPO (STD) - FLOYD 21/39/024 STEEL",
  "tela": "FLOYD 21/39/024 STEEL",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t063",
  "producto": "ONIX VERTICAL - CUEROTEX STONE",
  "tela": "CUEROTEX STONE",
  "cantidad": 3,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t064",
  "producto": "PALERMO NOVA RINCONERO - FLOYD 21/39/021 GRAPHITE",
  "tela": "FLOYD 21/39/021 GRAPHITE",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t065",
  "producto": "PARIS SOFÁ 2 CPOS - NASHVILLE 76",
  "tela": "Nashville 76",
  "cantidad": 2,
  "estado": "tela",
  "nota": "Tela no está en Odoo (Nashville no existe en Odoo)"
 },
 {
  "id": "t066",
  "producto": "PULLMAN SOFA CAMA 1 CPO (-73) - CUEROTEX SAND 21/20/031",
  "tela": "CUEROTEX SAND 21/20/031",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t067",
  "producto": "PULLMAN SOFA CAMA 1/3 CPO (STD) - ALPHA 71",
  "tela": "ALPHA 71",
  "cantidad": 2,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t068",
  "producto": "PULLMAN SOFA CAMA 1/3 CPO (STD) - CUERO SILK / STIK #5",
  "tela": "CUERO SILK / STIK #5",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t069",
  "producto": "PULLMAN SOFA CAMA 1/3 CPO (STD) - DENSE HERMES 10#",
  "tela": "DENSE HERMES 10#",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t070",
  "producto": "PULLMAN SOFA CAMA 1/3 CPO (STD) - FLOYD 21/39/022 VISON",
  "tela": "FLOYD 21/39/022 VISON",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t071",
  "producto": "PULLMAN SOFA CAMA 1/3 CPO (STD) - FLOYD 21/39/023 BEIGE",
  "tela": "FLOYD 21/39/023 BEIGE",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t072",
  "producto": "PULLMAN SOFÁ 1 CPO - ALPHA 58",
  "tela": "Alpha 58",
  "cantidad": 1,
  "estado": "tela",
  "nota": "Tela no está en Odoo (Alpha 58 no existe en Odoo; existen Alpha 51, 71, 78)"
 },
 {
  "id": "t073",
  "producto": "RENATA SOFA 1 CPO - FLOYD 21/39/029 FOREST",
  "tela": "FLOYD 21/39/029 FOREST",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t074",
  "producto": "SIMON SOFA 1 CPO (STD) - FORM / GIVENCHY 1#",
  "tela": "FORM / GIVENCHY 1#",
  "cantidad": 2,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t075",
  "producto": "SIMON SOFA 1 CPO (STD) - JAGUAR SEPIA 017",
  "tela": "JAGUAR SEPIA 017",
  "cantidad": 2,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t076",
  "producto": "SIMON SOFA 1 CPO (STD) - SHOT PINE",
  "tela": "SHOT PINE",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t077",
  "producto": "SIRIUS PUFF - BRUMA COCOA",
  "tela": "BRUMA COCOA",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t078",
  "producto": "SIRIUS PUFF - CUEROTEX BLACK",
  "tela": "CUEROTEX BLACK",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t079",
  "producto": "SIRIUS PUFF - FLOYD 21/39/022 VISON",
  "tela": "FLOYD 21/39/022 VISON",
  "cantidad": 2,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t080",
  "producto": "SIRIUS PUFF - FLOYD 21/39/023 BEIGE",
  "tela": "FLOYD 21/39/023 BEIGE",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t081",
  "producto": "SIRIUS PUFF - TC SUNNY LATTE",
  "tela": "TC Sunny Latte",
  "cantidad": 1,
  "estado": "tela",
  "nota": "Tela no está en Odoo (TC Sunny Latte no existe en Odoo; existe SHOT LATTE)"
 },
 {
  "id": "t082",
  "producto": "SIRIUS RINCONERO 4 CPOS - ORION 59",
  "tela": "Orion 59",
  "cantidad": 1,
  "estado": "tela",
  "nota": "Tela no está en Odoo (Orion 59 no existe en Odoo; existen Orion 51 y 54)"
 },
 {
  "id": "t083",
  "producto": "SIRIUS SOFA 1/3 CPO (STD) - CUERO SILK / STIK #4",
  "tela": "CUERO SILK / STIK #4",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t084",
  "producto": "SIRIUS SOFA 1/3 CPO (STD) - CUEROTEX STONE 21/20/030",
  "tela": "CUEROTEX STONE",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t085",
  "producto": "SIRIUS SOFA 1/3 CPO (STD) - SHOT NICKEL",
  "tela": "SHOT NICKEL",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t086",
  "producto": "SIRIUS SOFA 1/3 CPO (STD) - ALPHA 71",
  "tela": "ALPHA 71",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t087",
  "producto": "SIRIUS SOFA 1/3 CPO (STD) - FLOW VAINILLA / TIZA",
  "tela": "FLOW VAINILLA / TIZA",
  "cantidad": 2,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t088",
  "producto": "SIRIUS SOFA 1/3 CPO (STD) - FLOYD 21/39/020 IVORY",
  "tela": "FLOYD 21/39/020 IVORY",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t089",
  "producto": "SIRIUS SOFA 1/3 CPO (STD) - FORM / GIVENCHY 13#",
  "tela": "FORM / GIVENCHY 13#",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t090",
  "producto": "SIRIUS SOFA 1/4 CPO (+33) - CUERO SILK / STIK #2",
  "tela": "CUERO SILK / STIK #2",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t091",
  "producto": "SIRIUS SOFA 1/4 CPO (+33) - CUERO SILK / STIK #6",
  "tela": "CUERO SILK / STIK #6",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t092",
  "producto": "SIRIUS SOFA 1/4 CPO (+33) - DENSE HERMES 10#",
  "tela": "DENSE HERMES 10#",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t093",
  "producto": "SOHO SOFA CAMA 1/3 - DENSE HERMES 18#",
  "tela": "DENSE HERMES 18#",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t094",
  "producto": "TOKIO JUEGO 2+1+1 - MILANO 10",
  "tela": "MILANO 10",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t095",
  "producto": "TOKIO JUEGO 2+1+1 - PANA RIFF ROJA",
  "tela": "PANA RIFF ROJA",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t096",
  "producto": "TOKIO JUEGO 3+1+1 - CUEROTEX BEIGE",
  "tela": "CUEROTEX BEIGE",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t097",
  "producto": "TOKIO JUEGO 3+1+1 - CUEROTEX SAND 21/20/031",
  "tela": "CUEROTEX SAND 21/20/031",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t098",
  "producto": "TULIO SOFA 1 CPO - CUEROTEX STONE 21/20/030",
  "tela": "CUEROTEX STONE",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t099",
  "producto": "TULIO SOFA 1 CPO - FLOYD 21/39/024 STEEL",
  "tela": "FLOYD 21/39/024 STEEL",
  "cantidad": 1,
  "estado": "ok",
  "nota": ""
 },
 {
  "id": "t100",
  "producto": "URBAN SOFA 1/2 CPO (-29) - DENSE HERMES 18#",
  "tela": "DENSE HERMES 18#",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 },
 {
  "id": "t101",
  "producto": "URBAN SOFA 1/3 CPO (STD) - SHOT PERLA",
  "tela": "SHOT PERLA",
  "cantidad": 1,
  "estado": "producto",
  "nota": "Producto no existe en Odoo (hay que crearlo)"
 }
];
